import { clearCookie, hasLinkKey, linkKey, login, readSession } from './auth.js';
import { prepare } from './db.js';
import { checkPerson, upperName } from './people.js';
import { pinsReady } from './roles.js';

const MAX_PHOTO = 1_000_000;
const MAX_JSON = 10_000;
const MAX_PEOPLE = 2000;
const MAX_ALBUM = 1000;

// Kebenaran minimum bagi setiap laluan. Pemilikan disemak dalam laluan itu sendiri.
const NEEDS = {
  'POST people': 'add',
  'DELETE people/:id': 'add',
  'PUT people/:id': 'rename',
  'PUT people/:id/photo': 'portrait',
  'GET people/:id/link': 'rename',
  'POST album': 'album',
  'DELETE album/:id': 'album',
};

// Laluan yang juga terbuka kepada pemegang link untuk ahli itu.
const LINKED = new Set(['PUT people/:id', 'PUT people/:id/photo']);

const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const fail = (message, status) => json({ error: message }, status);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return new Response('Tidak dijumpai', { status: 404 });
    try {
      return await api(request, env, url);
    } catch (error) {
      console.error(error);
      return fail('Ada masalah di server. Cuba lagi sekejap.', 500);
    }
  },
};

async function api(request, env, url) {
  const { method } = request;
  if (method !== 'GET' && request.headers.get('Origin') !== url.origin) return fail('Permintaan ditolak.', 403);
  if (!pinsReady(env)) {
    return fail('PIN belum ditetapkan. ADMIN_PIN, ANAK_PIN dan AHLI_PIN mesti 6 digit dan berlainan.', 503);
  }
  const secret = await prepare(env.DB);
  const [resource, id, sub] = url.pathname.slice('/api/'.length).split('/');
  const route = `${method} ${resource}${id ? '/:id' : ''}${sub ? `/${sub}` : ''}`;

  if (route === 'POST login') {
    const result = await login(request, env, secret, (await body(request))?.pin ?? '');
    if (result.error === 'limit') return fail('Terlalu banyak cubaan. Tunggu 15 minit.', 429);
    if (result.error) return fail('PIN salah. Cuba lagi.', 401);
    return json({ ok: true }, 200, { 'Set-Cookie': result.cookie });
  }
  if (route === 'POST logout') return json({ ok: true }, 200, { 'Set-Cookie': clearCookie });

  const me = await readSession(request, env, secret);
  if (!me) return fail('Masukkan PIN dahulu.', 401);

  const needed = NEEDS[route];
  if (needed && !me.can.includes(needed) && !(LINKED.has(route) && (await hasLinkKey(request, secret, id)))) {
    return fail('PIN anda tidak dibenarkan buat perkara ini.', 403);
  }

  switch (route) {
    case 'GET state':
      return state(env, me);
    case 'POST people':
      return addPerson(request, env, me);
    case 'PUT people/:id':
      return editPerson(request, env, me, id);
    case 'DELETE people/:id':
      return removePerson(env, me, id);
    case 'PUT people/:id/photo':
      return setPortrait(request, env, me, id);
    case 'GET people/:id/link':
      return json({ key: await linkKey(secret, id) });
    case 'POST album':
      return addToAlbum(request, env, me);
    case 'DELETE album/:id':
      return removeFromAlbum(env, me, id);
    case 'GET photos/:id':
      return photo(env, id);
    default:
      return fail('Tidak dijumpai.', 404);
  }
}

const body = async (request) => {
  if (Number(request.headers.get('Content-Length')) > MAX_JSON) return null;
  return request.json().catch(() => null);
};

const allPeople = async (env) =>
  (await env.DB.prepare('SELECT * FROM people ORDER BY born IS NULL, born, created, id').all()).results;

const mayDelete = (me, owner) => me.can.includes('deleteAny') || owner === me.id;
const view = ({ owner, ...item }, me, needed) => ({
  ...item,
  canDelete: me.can.includes(needed) && mayDelete(me, owner),
});

async function state(env, me) {
  const [people, album] = await Promise.all([
    allPeople(env),
    env.DB.prepare(`SELECT id, owner, created FROM photos WHERE kind = 'album' ORDER BY created DESC, id`).all(),
  ]);
  return json({
    role: me.role,
    can: me.can,
    people: people.map((p) => ({ ...view(p, me, 'add'), name: upperName(p.name) })),
    album: album.results.map((p) => view(p, me, 'album')),
  });
}

async function addPerson(request, env, me) {
  const people = await allPeople(env);
  if (people.length >= MAX_PEOPLE) return fail('Pokok sudah penuh.', 409);
  const { value, error } = checkPerson(await body(request), people);
  if (error) return fail(error, 400);
  const id = crypto.randomUUID();
  const insert = env.DB.prepare(
    `INSERT INTO people (id, name, born, parent, spouse, phone, address, note, dead, died, divorced, owner, created)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      value.name,
      value.born,
      value.parent,
      value.spouse,
      value.phone,
      value.address,
      value.note,
      value.dead,
      value.died,
      value.divorced,
      me.id,
      Date.now(),
    );
  await env.DB.batch([insert, ...keepFirstMarriage(env, people, value.spouse)]);
  return json({ id }, 201);
}

/**
 * Apabila seseorang mendapat pasangan kedua, anak sedia ada kekal sebagai anak pasangan pertama,
 * seperti yang dilukis dalam pokok sebelum itu.
 */
function keepFirstMarriage(env, people, hub) {
  const partners = people.filter((p) => hub && p.spouse === hub);
  if (partners.length !== 1) return [];
  return [
    env.DB.prepare('UPDATE people SET parent = ?, version = version + 1 WHERE parent = ?').bind(partners[0].id, hub),
  ];
}

async function editPerson(request, env, me, id) {
  const input = await body(request);
  const people = await allPeople(env);
  const current = people.find((p) => p.id === id);
  if (!current) return fail('Ahli ini sudah dibuang.', 404);
  // Medan yang tidak dihantar (contohnya oleh apps versi lama di phone) kekal seperti asal.
  const { phone = current.phone, address = current.address, note = current.note } = input ?? {};
  const { dead = current.dead, died = current.died, divorced = current.divorced } = input ?? {};
  const details = { name: input?.name, phone, address, note };
  // Tanpa kebenaran `edit`, hubungan, tahun lahir dan status juga kekal seperti asal.
  const wanted = me.can.includes('edit')
    ? { ...input, ...details, dead, died, divorced }
    : { ...current, ...details };
  const { value, error } = checkPerson(wanted, people, id);
  if (error) return fail(error, 400);
  const saved = await env.DB.prepare(
    `UPDATE people SET name = ?, born = ?, parent = ?, spouse = ?, phone = ?, address = ?, note = ?,
       dead = ?, died = ?, divorced = ?, version = version + 1
     WHERE id = ? AND version = ?`,
  )
    .bind(
      value.name,
      value.born,
      value.parent,
      value.spouse,
      value.phone,
      value.address,
      value.note,
      value.dead,
      value.died,
      value.divorced,
      id,
      Number(input?.version) || 0,
    )
    .run();
  if (!saved.meta.changes) return fail('Orang lain baru ubah maklumat ini. Buka semula dan cuba lagi.', 409);
  if (value.spouse !== current.spouse) {
    const pinned = keepFirstMarriage(env, people, value.spouse);
    if (pinned.length) await env.DB.batch(pinned);
  }
  return json({ id });
}

async function removePerson(env, me, id) {
  const person = await env.DB.prepare('SELECT owner, photo FROM people WHERE id = ?').bind(id).first();
  if (!person) return json({ ok: true });
  if (!mayDelete(me, person.owner)) return fail('Hanya admin atau orang yang menambah boleh buang.', 403);
  const gone = await env.DB.prepare(
    `DELETE FROM people WHERE id = ?1
     AND NOT EXISTS (SELECT 1 FROM people WHERE parent = ?1 OR spouse = ?1)`,
  )
    .bind(id)
    .run();
  if (!gone.meta.changes) return fail('Ahli ini ada anak atau pasangan dalam pokok. Ubah mereka dahulu.', 409);
  if (person.photo) await env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(person.photo).run();
  return json({ ok: true });
}

/** Telefon mengecilkan gambar kepada JPEG dahulu, jadi JPEG sahaja diterima. */
async function readPhoto(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_PHOTO) return null;
  const data = new Uint8Array(await request.arrayBuffer());
  const jpeg = data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  return jpeg && data.length <= MAX_PHOTO ? data : null;
}

const insertPhoto = (env, id, kind, data, me) =>
  env.DB.prepare('INSERT INTO photos (id, kind, data, owner, created) VALUES (?, ?, ?, ?, ?)').bind(
    id,
    kind,
    data,
    me.id,
    Date.now(),
  );

async function setPortrait(request, env, me, personId) {
  const data = await readPhoto(request);
  if (!data) return fail('Gambar tidak sah atau terlalu besar.', 400);
  const person = await env.DB.prepare('SELECT id FROM people WHERE id = ?').bind(personId).first();
  if (!person) return fail('Ahli ini sudah dibuang.', 404);
  const id = crypto.randomUUID();
  await env.DB.batch([
    insertPhoto(env, id, 'ahli', data, me),
    env.DB.prepare('DELETE FROM photos WHERE id = (SELECT photo FROM people WHERE id = ?)').bind(personId),
    env.DB.prepare('UPDATE people SET photo = ? WHERE id = ?').bind(id, personId),
  ]);
  return json({ id }, 201);
}

async function addToAlbum(request, env, me) {
  const data = await readPhoto(request);
  if (!data) return fail('Gambar tidak sah atau terlalu besar.', 400);
  const count = await env.DB.prepare(`SELECT COUNT(*) AS n FROM photos WHERE kind = 'album'`).first('n');
  if (count >= MAX_ALBUM) return fail('Album sudah penuh. Buang gambar lama dahulu.', 409);
  const id = crypto.randomUUID();
  await insertPhoto(env, id, 'album', data, me).run();
  return json({ id }, 201);
}

async function removeFromAlbum(env, me, id) {
  const gone = await env.DB.prepare(`DELETE FROM photos WHERE id = ? AND kind = 'album' AND (? OR owner = ?)`)
    .bind(id, me.can.includes('deleteAny') ? 1 : 0, me.id)
    .run();
  return gone.meta.changes ? json({ ok: true }) : fail('Hanya admin atau orang yang muat naik boleh buang.', 403);
}

async function photo(env, id) {
  const row = await env.DB.prepare('SELECT data FROM photos WHERE id = ?').bind(id).first();
  if (!row) return fail('Tidak dijumpai.', 404);
  return new Response(new Uint8Array(row.data), {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
