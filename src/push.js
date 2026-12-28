import { GUEST, PERSONAL } from './roles.js';

/**
 * Notifikasi Web Push. Isi notifikasi disulitkan untuk setiap phone (RFC 8291), jadi Google dan
 * Apple tidak boleh membacanya. Kunci server (VAPID, RFC 8292) dicipta sendiri dan duduk dalam D1.
 */

// Pelan percuma Cloudflare membenarkan 50 permintaan keluar dan 10 ms CPU bagi setiap permintaan.
const BATCH = 20;
const MAX_SUBS = 2000;
const MAX_GUEST_SUBS = 300;
const KEEP_SECONDS = 3 * 24 * 60 * 60;
const EC = { name: 'ECDH', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' };
const enc = new TextEncoder();

// Server hanya menghantar kepada perkhidmatan push sebenar, bukan alamat yang direka oleh pelawat.
const SERVICES = [
  /^fcm\.googleapis\.com$/,
  /^jmt17\.google\.com$/,
  /\.push\.apple\.com$/,
  /\.push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/,
];

const toBase64 = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64 = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...parts) => {
  const all = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};

const vapidKeys = new WeakMap();

/** @returns {Promise<{publicKey: string, jwk: JsonWebKey}>} */
export function vapid(db) {
  if (!vapidKeys.has(db)) {
    const job = loadVapid(db).catch((error) => {
      vapidKeys.delete(db);
      throw error;
    });
    vapidKeys.set(db, job);
  }
  return vapidKeys.get(db);
}

async function loadVapid(db) {
  const read = () => db.prepare(`SELECT value FROM settings WHERE key = 'vapid'`).first('value');
  const saved = await read();
  if (saved) return JSON.parse(saved);
  const pair = await crypto.subtle.generateKey(SIGN, true, ['sign', 'verify']);
  const fresh = {
    publicKey: toBase64(await crypto.subtle.exportKey('raw', pair.publicKey)),
    jwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
  };
  // Dua permintaan serentak mesti berakhir dengan kunci yang sama.
  await db.prepare(`INSERT OR IGNORE INTO settings VALUES ('vapid', ?)`).bind(JSON.stringify(fresh)).run();
  return JSON.parse(await read());
}

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** Badan `aes128gcm`. `fixed` hanya untuk menyemak contoh dalam RFC 8291. */
export async function encrypt(text, { p256dh, auth }, fixed) {
  const theirs = fromBase64(p256dh);
  const pair = fixed?.pair ?? (await crypto.subtle.generateKey(EC, true, ['deriveBits']));
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const publicKey = await crypto.subtle.importKey('raw', theirs, EC, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, pair.privateKey, 256));
  const secret = await hkdf(fromBase64(auth), shared, join(enc.encode('WebPush: info\0'), theirs, ours), 32);
  const [key, iv] = await Promise.all([
    hkdf(salt, secret, enc.encode('Content-Encoding: aes128gcm\0'), 16),
    hkdf(salt, secret, enc.encode('Content-Encoding: nonce\0'), 12),
  ]);
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  // Bait 2 menandakan rekod terakhir.
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, join(enc.encode(text), [2]));
  return join(salt, [0, 0, 16, 0], [ours.length], ours, new Uint8Array(sealed));
}

/** Pengenalan server kepada satu perkhidmatan push, sah selama 12 jam. */
async function passport({ publicKey, jwk }, audience, site) {
  const part = (value) => toBase64(enc.encode(JSON.stringify(value)));
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp, sub: site })}`;
  const key = await crypto.subtle.importKey('jwk', jwk, SIGN, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned));
  return `vapid t=${unsigned}.${toBase64(signature)}, k=${publicKey}`;
}

/** @returns {{endpoint: string, p256dh: string, auth: string} | null} */
export function checkSubscription(input) {
  const { endpoint, keys } = input ?? {};
  const { p256dh, auth } = keys ?? {};
  if (![endpoint, p256dh, auth].every((value) => typeof value === 'string') || endpoint.length > 1000) return null;
  try {
    const { protocol, hostname, port } = new URL(endpoint);
    if (protocol !== 'https:' || port || !SERVICES.some((service) => service.test(hostname))) return null;
    if (fromBase64(p256dh).length !== 65 || fromBase64(auth).length !== 16) return null;
  } catch {
    return null;
  }
  return { endpoint, p256dh, auth };
}

/** Simpan phone ini. Langganan yang sama bertukar pemilik apabila orang lain masuk di phone itu. */
export async function subscribe(env, me, { endpoint, p256dh, auth }) {
  const { total, guests, known } = await env.DB.prepare(
    `SELECT COUNT(*) AS total, COALESCE(SUM(role = ?), 0) AS guests, COALESCE(SUM(endpoint = ?), 0) AS known FROM subs`,
  )
    .bind(GUEST, endpoint)
    .first();
  if (!known && (total >= MAX_SUBS || (me.role === GUEST && guests >= MAX_GUEST_SUBS))) return false;
  await env.DB.prepare(
    `INSERT INTO subs (endpoint, p256dh, auth, role, person, seen) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
       role = excluded.role, person = excluded.person`,
  )
    .bind(endpoint, p256dh, auth, me.role, me.person ?? null, Date.now())
    .run();
  return true;
}

export const unsubscribe = (env, endpoint) =>
  env.DB.prepare('DELETE FROM subs WHERE endpoint = ?').bind(String(endpoint)).run();

/** Phone yang belum menerima pengumuman ini, dan yang pemiliknya masih boleh membacanya. */
const WAITING = `seen < ?1 AND (role != '${GUEST}' OR ?2)
  AND (role != '${PERSONAL}' OR person IN (SELECT person FROM pins))
  AND (role != 'anak' OR NOT EXISTS (SELECT 1 FROM settings WHERE key = 'anak_closed' AND value = '1'))`;

/**
 * Hantar satu pengumuman kepada sekumpulan phone. Setiap phone ditanda sebelum dihantar supaya
 * permintaan serentak tidak menghantarnya dua kali. Panggil semula sehingga `more` palsu.
 */
export async function announce(env, notice, site, send = fetch) {
  const { results } = await env.DB.prepare(
    `UPDATE subs SET seen = ?1 WHERE endpoint IN (SELECT endpoint FROM subs WHERE ${WAITING} LIMIT ${BATCH})
     RETURNING endpoint, p256dh, auth`,
  )
    .bind(notice.created, notice.guests)
    .all();
  if (!results.length) return { sent: 0, more: false };
  const keys = await vapid(env.DB);
  const passports = new Map();
  const text = JSON.stringify({ id: notice.id, title: notice.title, body: notice.text.slice(0, 300) });
  const deliver = async (sub) => {
    const { origin } = new URL(sub.endpoint);
    if (!passports.has(origin)) passports.set(origin, passport(keys, origin, site));
    const { status } = await send(sub.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await passports.get(origin),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(KEEP_SECONDS),
        Urgency: 'high',
      },
      body: await encrypt(text, sub),
      signal: AbortSignal.timeout(10_000),
      redirect: 'manual',
    });
    if (status === 404 || status === 410) await unsubscribe(env, sub.endpoint);
    else if (status >= 300) console.error(`Push ${origin}: ${status}`);
    return status < 300;
  };
  const outcome = await Promise.allSettled(results.map(deliver));
  return { sent: outcome.filter((o) => o.value === true).length, more: results.length === BATCH };
}
