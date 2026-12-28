import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, webcrypto } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { createTestHarness } from 'wrangler';
import { announce, checkSubscription, encrypt, vapid } from '../src/push.js';

const secrets = { ADMIN_PIN: '135791', ANAK_PIN: '246810', AHLI_PIN: '864209' };
const server = createTestHarness({ workers: [{ configPath: './wrangler.jsonc', secrets }] });
const SITE = 'https://apps.test';
let origin;
let env;

before(async () => {
  origin = (await server.listen()).url.origin;
});
after(() => server.close());

async function client(login) {
  const send = (method, path, data, cookie = '') =>
    server.fetch(`/api/${path}`, { method, headers: { Origin: origin, Cookie: cookie }, body: data && JSON.stringify(data) });
  const res = await send('POST', 'login', login);
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return async (method, path, data) => {
    const reply = await send(method, path, data, cookie);
    return { status: reply.status, data: await reply.json() };
  };
}

beforeEach(async () => {
  await (await client({ guest: true }))('GET', 'state');
  env = await server.getWorker().getEnv();
  await env.DB.batch(['people', 'pins', 'notices', 'subs', 'attempts'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});

/** Sebuah phone dengan kunci sendiri, yang boleh membuka notifikasinya. */
function phone(name, host = 'fcm.googleapis.com') {
  const ecdh = createECDH('prime256v1');
  const theirs = ecdh.generateKeys();
  const auth = webcrypto.getRandomValues(new Uint8Array(16));
  const keys = { p256dh: theirs.toString('base64url'), auth: Buffer.from(auth).toString('base64url') };
  return {
    subscription: { endpoint: `https://${host}/fcm/send/${name}`, keys },
    open(body) {
      const [salt, size, rest] = [body.slice(0, 16), body[20], Buffer.from(body.slice(21))];
      const ours = rest.subarray(0, size);
      const info = Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]);
      const secret = hkdfSync('sha256', ecdh.computeSecret(ours), auth, info, 32);
      const part = (label, n) => Buffer.from(hkdfSync('sha256', secret, salt, `Content-Encoding: ${label}\0`, n));
      const decipher = createDecipheriv('aes-128-gcm', part('aes128gcm', 16), part('nonce', 12));
      const sealed = rest.subarray(size);
      decipher.setAuthTag(sealed.subarray(-16));
      const text = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
      assert.equal(text.at(-1), 2);
      return JSON.parse(text.subarray(0, -1));
    },
  };
}

const notice = (extra) => ({ id: 'n1', title: 'Kenduri', text: 'Sabtu 🎉', guests: 0, created: Date.now() + 1000, ...extra });
function postbox(status = 201) {
  const sent = [];
  return { sent, send: async (url, options) => (sent.push({ url, ...options }), new Response(null, { status })) };
}
const names = (sent) => sent.map(({ url }) => url.split('/').pop()).sort();

test('each phone can open its own notification, signed by the key the app was given', async () => {
  const [a, b] = [phone('a'), phone('b', 'web.push.apple.com')];
  const member = await client({ pin: secrets.AHLI_PIN });
  for (const { subscription } of [a, b]) assert.equal((await member('POST', 'subs', subscription)).status, 201);
  const { sent, send } = postbox();
  const news = notice();
  assert.deepEqual(await announce(env, news, SITE, send), { sent: 2, more: false });
  const { pushKey } = (await member('GET', 'state')).data;
  for (const p of [a, b]) {
    const { body, headers } = sent.find(({ url }) => url === p.subscription.endpoint);
    assert.deepEqual(p.open(body), { id: 'n1', title: 'Kenduri', body: 'Sabtu 🎉' });
    const [, head, claims, signature, key] = headers.Authorization.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
    assert.equal(key, pushKey);
    const { aud, exp, sub } = JSON.parse(Buffer.from(claims, 'base64url'));
    assert.deepEqual([aud, sub], [new URL(p.subscription.endpoint).origin, SITE]);
    assert.ok(exp * 1000 > Date.now() && exp * 1000 < Date.now() + 24 * 60 * 60 * 1000);
    const curve = { name: 'ECDSA', namedCurve: 'P-256' };
    const publicKey = await webcrypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), curve, false, ['verify']);
    const signed = Buffer.from(`${head}.${claims}`);
    const valid = await webcrypto.subtle.verify({ ...curve, hash: 'SHA-256' }, publicKey, Buffer.from(signature, 'base64url'), signed);
    assert.ok(valid);
  }
  assert.deepEqual(await announce(env, news, SITE, send), { sent: 0, more: false });
});

test('only people who may read the announcement are notified', async () => {
  const admin = await client({ pin: secrets.ADMIN_PIN });
  const { id } = (await admin('POST', 'people', { name: 'A' })).data;
  const { pin } = (await admin('POST', `people/${id}/pin`, {})).data;
  const visitors = { tamu: { guest: true }, anak: { pin: secrets.ANAK_PIN }, ahli: { pin: secrets.AHLI_PIN }, diri: { pin } };
  for (const [name, login] of Object.entries(visitors)) {
    assert.equal((await (await client(login))('POST', 'subs', phone(name).subscription)).status, 201);
  }
  const { sent, send } = postbox();
  const tell = async (extra) => {
    sent.length = 0;
    await announce(env, notice(extra), SITE, send);
    return names(sent);
  };
  const later = Date.now() + 5000;
  assert.deepEqual(await tell({ created: later }), ['ahli', 'anak', 'diri']);
  assert.deepEqual(await tell({ created: later + 1, guests: 1 }), ['ahli', 'anak', 'diri', 'tamu']);
  await admin('PUT', 'settings/anak', { closed: true });
  await admin('POST', `people/${id}/pin`, { replace: true });
  assert.deepEqual(await tell({ created: later + 2 }), ['ahli']);
  await admin('PUT', 'settings/anak', { closed: false });
});

test('large families are notified in batches, and dead subscriptions are dropped', async () => {
  const member = await client({ pin: secrets.AHLI_PIN });
  for (let i = 0; i < 25; i += 1) await member('POST', 'subs', phone(`p${i}`).subscription);
  const { sent, send } = postbox(410);
  const news = notice();
  assert.deepEqual(await announce(env, news, SITE, send), { sent: 0, more: true });
  assert.equal((await announce(env, news, SITE, send)).more, false);
  assert.equal(new Set(names(sent)).size, 25);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM subs').first('n'), 0);
});

test('only real push services are accepted, and turning it off removes the phone', async () => {
  const { subscription } = phone('x');
  const guest = await client({ guest: true });
  const bad = [
    'http://fcm.googleapis.com/a', 'https://jahat.test/a', 'https://fcm.googleapis.com.jahat.test/a',
    'https://fcm.googleapis.com:8443/a', 'https://jahatpush.apple.com/a',
  ];
  for (const endpoint of bad) assert.equal(checkSubscription({ ...subscription, endpoint }), null, endpoint);
  assert.equal((await guest('POST', 'subs', { ...subscription, keys: { p256dh: 'x', auth: 'y' } })).status, 400);
  assert.equal((await guest('POST', 'subs', subscription)).status, 201);
  assert.equal((await guest('POST', 'notices/n1/send')).status, 403);
  await guest('DELETE', 'subs', { endpoint: subscription.endpoint });
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM subs').first('n'), 0);
});

test('the private key never reaches the app', async () => {
  const { jwk } = await vapid(env.DB);
  const admin = await client({ pin: secrets.ADMIN_PIN });
  const seen = JSON.stringify((await admin('GET', 'state')).data);
  assert.ok(!seen.includes(jwk.d));
});

test('encryption matches the example in RFC 8291', async () => {
  const at = (x, y) => ({ kty: 'EC', crv: 'P-256', x, y });
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const pub = Buffer.from('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', 'base64url');
  const point = at(pub.subarray(1, 33).toString('base64url'), pub.subarray(33).toString('base64url'));
  const load = (jwk, uses) => webcrypto.subtle.importKey('jwk', jwk, curve, true, uses);
  const pair = {
    publicKey: await load(point, []),
    privateKey: await load({ ...point, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, ['deriveBits']),
  };
  const receiver = {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  };
  const salt = Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url');
  const body = await encrypt('When I grow up, I want to be a watermelon', receiver, { pair, salt });
  const expected = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';
  assert.equal(Buffer.from(body).toString('base64url'), expected);
});
