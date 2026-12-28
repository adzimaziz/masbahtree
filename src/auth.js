import { GUEST, ROLES, PERSONAL, PERSONAL_CAN, isRole } from './roles.js';

const enc = new TextEncoder();
const COOKIE = '__Host-sesi';
const SESSION_MS = 180 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_VISITOR = 5;
// Had keseluruhan melambatkan tekaan yang datang dari banyak alamat serentak.
const MAX_OVERALL = 60;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
}

/** Kedua-dua input ialah hex HMAC yang sama panjang. */
function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// PIN menjadi sebahagian kunci, jadi menukar PIN menamatkan sesi lama untuk peranan itu.
const signingKey = (secret, pin) => `${secret}:${pin}`;

/** PIN yang sah sekarang untuk sesi ini, atau null jika sudah ditutup. */
async function currentPin(env, id, role) {
  // Tiada PIN untuk tetamu; tandatangan pada sesi memastikan peranan itu tidak boleh ditukar.
  if (role === GUEST) return GUEST;
  if (role === PERSONAL) return env.DB.prepare('SELECT pin FROM pins WHERE person = ?').bind(id).first('pin');
  if (role === 'anak' && (await anakClosed(env))) return null;
  return env[ROLES[role].secret];
}

/** Admin boleh menutup PIN kongsi anak-anak selepas semua ada PIN sendiri. */
export const anakClosed = async (env) =>
  (await env.DB.prepare(`SELECT value FROM settings WHERE key = 'anak_closed'`).first('value')) === '1';

export async function readSession(request, env, secret) {
  const raw = (request.headers.get('Cookie') ?? '')
    .split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  const [id, role, expires, mac] = (raw ?? '').split('.');
  if (!mac || !(isRole(role) || role === PERSONAL || role === GUEST) || !(Number(expires) > Date.now())) return null;
  const pin = await currentPin(env, id, role);
  if (!pin) return null;
  const expected = await hmac(signingKey(secret, pin), `${id}.${role}.${expires}`);
  if (!same(mac, expected)) return null;
  if (role === GUEST) return { id, role, can: [] };
  return role === PERSONAL ? { id, role, person: id, can: PERSONAL_CAN } : { id, role, can: ROLES[role].can };
}

export async function makeCookie(secret, id, role, pin) {
  const body = `${id}.${role}.${Date.now() + SESSION_MS}`;
  const mac = await hmac(signingKey(secret, pin), body);
  return `${COOKIE}=${body}.${mac}; Path=/; Max-Age=${SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Lax`;
}

/**
 * Kunci dalam link yang dihantar oleh admin atau anak-anak. Ia ditandatangani untuk
 * seorang ahli sahaja, jadi tidak boleh direka atau dipakai untuk orang lain.
 */
export const linkKey = async (secret, personId) => (await hmac(secret, `link:${personId}`)).slice(0, 32);

export async function hasLinkKey(request, secret, personId) {
  const given = request.headers.get('X-Link-Key');
  return Boolean(given) && same(given, await linkKey(secret, personId));
}

export const clearCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/** Satu rumah IPv6 biasanya memegang seluruh /64, jadi kira ikut /64. */
export function visitorKey(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = ip.includes('::') ? Array(Math.max(0, 8 - left.length - right.length)).fill('0') : [];
  return [...left, ...zeros, ...right].slice(0, 4).map((part) => part.replace(/^0+(?=.)/, '')).join(':');
}

export const guestCookie = (secret) => makeCookie(secret, crypto.randomUUID(), GUEST, GUEST);

/** @returns {Promise<{cookie: string} | {error: 'pin' | 'limit' | 'closed'}>} */
export async function login(request, env, secret, pin) {
  const now = Date.now();
  const who = await hmac(secret, visitorKey(request.headers.get('CF-Connecting-IP') ?? 'tempatan'));
  // Rekod dahulu, semak kemudian, supaya permintaan serentak tidak melepasi had.
  const [, inserted, counts] = await env.DB.batch([
    env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(now - WINDOW_MS),
    env.DB.prepare('INSERT INTO attempts (who, at) VALUES (?, ?)').bind(who, now),
    env.DB.prepare('SELECT COUNT(*) AS overall, COALESCE(SUM(who = ?), 0) AS mine FROM attempts').bind(who),
  ]);
  const forget = () => env.DB.prepare('DELETE FROM attempts WHERE id = ?').bind(inserted.meta.last_row_id).run();
  const { overall, mine } = counts.results[0];
  if (mine > MAX_PER_VISITOR || overall > MAX_OVERALL) {
    await forget();
    return { error: 'limit' };
  }

  const given = await hmac(secret, `pin:${pin}`);
  let role = null;
  for (const [name, { secret: key }] of Object.entries(ROLES)) {
    if (same(given, await hmac(secret, `pin:${env[key]}`))) role = name;
  }
  if (role === 'anak' && (await anakClosed(env))) return { error: 'closed' };
  const person = role ? null : await env.DB.prepare('SELECT person FROM pins WHERE pin = ?').bind(String(pin)).first('person');
  if (!role && !person) return { error: 'pin' };

  await forget();
  if (person) return { cookie: await makeCookie(secret, person, PERSONAL, pin) };
  const current = await readSession(request, env, secret);
  const id = current && !current.person ? current.id : crypto.randomUUID();
  return { cookie: await makeCookie(secret, id, role, pin) };
}

/** PIN peribadi 8 digit, supaya satu PIN daripada ratusan ahli tetap sukar diteka. */
function randomPin() {
  const [n] = crypto.getRandomValues(new Uint32Array(1));
  // Buang baki di hujung julat supaya semua PIN sama kebarangkaliannya.
  return n < 4_200_000_000 ? String(n % 100_000_000).padStart(8, '0') : randomPin();
}

/** Cipta PIN untuk seseorang. PIN sedia ada dikekalkan melainkan `replace`. */
export async function issuePin(env, person, replace) {
  for (let tries = 0; ; tries += 1) {
    try {
      await env.DB.prepare(
        `INSERT INTO pins (person, pin, created) VALUES (?, ?, ?)
         ON CONFLICT (person) DO ${replace ? 'UPDATE SET pin = excluded.pin, created = excluded.created' : 'NOTHING'}`,
      )
        .bind(person, randomPin(), Date.now())
        .run();
      return await env.DB.prepare('SELECT pin FROM pins WHERE person = ?').bind(person).first('pin');
    } catch (error) {
      // PIN yang sama sudah dipakai orang lain; cuba nombor lain.
      if (tries > 4 || !/UNIQUE/i.test(error.message)) throw error;
    }
  }
}
