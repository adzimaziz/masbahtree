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

export function pinsReady(env) {
  const ok = (p) => /^\d{6}$/.test(p ?? '');
  return ok(env.FAMILY_PIN) && ok(env.ADMIN_PIN) && env.FAMILY_PIN !== env.ADMIN_PIN;
}

// PIN menjadi sebahagian kunci, jadi menukar PIN menamatkan sesi lama untuk peranan itu.
const signingKey = (env, secret, role) => `${secret}:${role === 'admin' ? env.ADMIN_PIN : env.FAMILY_PIN}`;

export async function readSession(request, env, secret) {
  const raw = (request.headers.get('Cookie') ?? '')
    .split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  const [id, role, expires, mac] = (raw ?? '').split('.');
  if (!mac || !['ahli', 'admin'].includes(role) || !(Number(expires) > Date.now())) return null;
  const expected = await hmac(signingKey(env, secret, role), `${id}.${role}.${expires}`);
  return same(mac, expected) ? { id, admin: role === 'admin' } : null;
}

async function makeCookie(env, secret, id, role) {
  const body = `${id}.${role}.${Date.now() + SESSION_MS}`;
  const mac = await hmac(signingKey(env, secret, role), body);
  return `${COOKIE}=${body}.${mac}; Path=/; Max-Age=${SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Lax`;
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

/** @returns {Promise<{cookie: string} | {error: 'pin' | 'limit'}>} */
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

  const [given, family, admin] = await Promise.all(
    [String(pin), env.FAMILY_PIN, env.ADMIN_PIN].map((p) => hmac(secret, `pin:${p}`)),
  );
  const role = same(given, admin) ? 'admin' : same(given, family) ? 'ahli' : null;
  if (!role) return { error: 'pin' };

  await forget();
  const current = await readSession(request, env, secret);
  return { cookie: await makeCookie(env, secret, current?.id ?? crypto.randomUUID(), role) };
}
