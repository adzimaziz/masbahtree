import { anakClosed, clearCookie, guestCookie, hasLinkKey, issuePin, linkKey, login, makeCookie, readSession } from './auth.js';
import { prepare } from './db.js';
import { branch, checkPerson, pinBranch, upperName } from './people.js';
import { announce, checkSubscription, subscribe, unsubscribe, vapid } from './push.js';
import { GUEST, PERSONAL, pinsReady } from './roles.js';
import { firstChildren, siblings } from '../public/tree.js';

const MAX_PHOTO = 1_000_000;
const MAX_JSON = 10_000;
const MAX_PEOPLE = 2000;
const MAX_ALBUM = 1000;
const MAX_NOTICES = 100;

// Kebenaran minimum bagi setiap laluan. Pemilikan disemak dalam laluan itu sendiri.
const NEEDS = {
  'POST people': 'add',
  'DELETE people/:id': 'add',
  'PUT people/:id': 'rename',
  'PUT people/:id/photo': 'portrait',
  'GET people/:id/link': 'rename',
  'POST people/:id/pin': 'rename',
  'PUT people/:id/subadmin': 'deleteAny',
  'PUT people/:id/developer': 'deleteAny',
  'PUT settings/:id': 'deleteAny',
  'POST notices': 'announce',
  'PUT notices/:id': 'announce',
  'POST notices/:id/send': 'announce',
  'DELETE notices/:id': 'announce',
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
    const input = await body(request);
    if (input?.guest === true) return json({ ok: true }, 200, { 'Set-Cookie': await guestCookie(secret) });
    const result = await login(request, env, secret, input?.pin ?? '');
    if (result.error === 'limit') return fail('Terlalu banyak cubaan. Tunggu 15 minit.', 429);
    if (result.error === 'closed') return fail('PIN anak-anak sudah ditutup. Guna PIN sendiri, atau minta daripada admin.', 401);
    if (result.error) return fail('PIN salah. Cuba lagi.', 401);
    return json({ ok: true }, 200, { 'Set-Cookie': result.cookie });
  }
  if (route === 'POST logout') return json({ ok: true }, 200, { 'Set-Cookie': clearCookie });

  const me = await readSession(request, env, secret);
  if (!me) return fail('Masukkan PIN dahulu.', 401);

  const needed = NEEDS[route];
  const linked = me.role !== GUEST && LINKED.has(route) && (await linkOpens(request, env, secret, id));
  if (needed && !me.can.includes(needed) && !linked) {
    return fail('PIN anda tidak dibenarkan buat perkara ini.', 403);
  }

  switch (route) {
    case 'GET state':
      return state(env, me);
    case 'POST people':
      return addPerson(request, env, me);
    case 'PUT people/:id':
      return editPerson(request, env, me, id, linked);
    case 'DELETE people/:id':
      return removePerson(env, me, id);
    case 'PUT people/:id/photo':
      return setPortrait(request, env, me, id, linked);
    case 'GET people/:id/link':
      // PIN peribadi menghantar PIN, bukan link berkunci.
      if (me.person) return fail(OUTSIDE, 403);
      return json({ key: await linkKey(secret, id) });
    case 'POST people/:id/pin':
      return givePin(request, env, me, secret, id);
    case 'PUT people/:id/subadmin':
      return setSubadmin(request, env, id);
    case 'PUT people/:id/developer':
      return setDeveloper(request, env, id);
    case 'PUT settings/:id':
      return saveSetting(request, env, id);
    case 'POST notices':
      return addNotice(request, env, url);
    case 'POST notices/:id/send':
      return sendNotice(env, url, id);
    case 'PUT notices/:id':
      return editNotice(request, env, id);
    case 'DELETE notices/:id':
      return removeNotice(env, id);
    case 'POST subs':
      return addSubscription(request, env, me);
    case 'DELETE subs':
      await unsubscribe(env, (await body(request))?.endpoint);
      return json({ ok: true });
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

const OUTSIDE = 'PIN anda hanya untuk halaman sendiri, pasangan dan keturunan anda.';

/** Link berkunci lama terpakai sehingga orang itu mendapat PIN sendiri. */
const linkOpens = async (request, env, secret, id) =>
  (await hasLinkKey(request, secret, id)) &&
  !(await env.DB.prepare('SELECT 1 AS n FROM pins WHERE person = ?').bind(id).first('n'));

/** Ahli yang boleh diurus oleh sesi ini; PIN kongsi tidak terhad kepada satu keluarga. */
const reach = (me, people) => (me.person ? branch(people, me.person) : new Set(people.map((p) => p.id)));

/**
 * Ahli yang PIN-nya boleh dilihat dan dihantar. Sub-admin boleh menghantar PIN
 * adik-beradiknya juga, tetapi bukan pasangan atau keturunan mereka. PIN kongsi anak-anak tidak boleh melihat PIN sesiapa.
 */
function pinReach(me, people) {
  if (me.person) return new Set([...pinBranch(people, me.person), ...siblings(people, me.person).map((p) => p.id)]);
  return new Set(me.role === 'admin' ? people.map((p) => p.id) : []);
}

/**
 * Dengan PIN peribadi, hubungan hanya boleh diubah di dalam keluarga sendiri. Perubahan juga tidak
 * boleh meluaskan akses, contohnya dengan menyambung diri kepada keluarga lain.
 */
function staysInBranch(me, people, saved, before) {
  if (!me.person) return true;
  const mine = branch(people, me.person);
  const anchor = saved.parent ?? saved.spouse;
  const oldAnchor = before && (before.parent ?? before.spouse);
  if (!before || anchor !== oldAnchor || saved.spouse !== before.spouse || saved.outside !== before.outside) {
    if (!mine.has(anchor) || (before && (before.id === me.person || !mine.has(oldAnchor)))) return false;
  }
  const others = people.filter((p) => p.id !== saved.id);
  const partners = others.filter((p) => saved.spouse && p.spouse === saved.spouse);
  const pinned = before?.spouse !== saved.spouse && partners.length === 1 ? partners[0].id : null;
  const after = others.map((p) => (pinned && p.parent === saved.spouse && !p.outside ? { ...p, parent: pinned } : p));
  const next = branch([...after, saved], me.person);
  return next.has(saved.id) && [...next].every((id) => id === saved.id || mine.has(id));
}

async function givePin(request, env, me, secret, id) {
  const people = await allPeople(env);
  const target = people.find((p) => p.id === id);
  if (!target) return fail('Ahli ini sudah dibuang.', 404);
  if (!pinReach(me, people).has(id)) return fail(OUTSIDE, 403);
  if (target.dead) return fail('Ahli ini sudah meninggal dunia.', 400);
  const replace = Boolean((await body(request))?.replace);
  // Menukar PIN menamatkan sesi orang itu, jadi sub-admin tidak boleh menukar PIN adik-beradiknya.
  if (replace && !reach(me, people).has(id)) return fail(OUTSIDE, 403);
  const pin = await issuePin(env, id, replace);
  // Phone yang masuk dengan PIN lama tidak lagi menerima pengumuman; phone pemilik mendaftar semula sendiri.
  if (replace) await env.DB.prepare('DELETE FROM subs WHERE person = ?').bind(id).run();
  // PIN lama menamatkan sesinya, jadi orang yang menukar PIN sendiri diberi sesi baru.
  const headers = me.person === id ? { 'Set-Cookie': await makeCookie(secret, id, PERSONAL, pin) } : {};
  return json({ pin }, 200, headers);
}

async function setSubadmin(request, env, id) {
  const { on } = (await body(request)) ?? {};
  if (typeof on !== 'boolean') return fail('Tetapan tidak sah.', 400);
  if (on && !firstChildren(await allPeople(env)).some((p) => p.id === id)) {
    return fail('Hanya anak generasi pertama boleh jadi sub-admin.', 400);
  }
  const { meta } = await env.DB.prepare('UPDATE people SET subadmin = ? WHERE id = ?').bind(on ? 1 : 0, id).run();
  return meta.changes ? json({ ok: true }) : fail('Ahli ini sudah dibuang.', 404);
}

async function setDeveloper(request, env, id) {
  const { on } = (await body(request)) ?? {};
  if (typeof on !== 'boolean') return fail('Tetapan tidak sah.', 400);
  const { meta } = await env.DB.prepare('UPDATE people SET developer = ? WHERE id = ?').bind(on ? 1 : 0, id).run();
  return meta.changes ? json({ ok: true }) : fail('Ahli ini sudah dibuang.', 404);
}

async function saveSetting(request, env, name) {
  if (name !== 'anak') return fail('Tidak dijumpai.', 404);
  const { closed } = (await body(request)) ?? {};
  if (typeof closed !== 'boolean') return fail('Tetapan tidak sah.', 400);
  await env.DB.prepare(
    `INSERT INTO settings VALUES ('anak_closed', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
  )
    .bind(closed ? '1' : '0')
    .run();
  return json({ ok: true });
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

/** Medan yang dihantar kepada tetamu. No telefon, alamat dan nota tidak pernah meninggalkan server. */
const guestView = ({ id, name, born, dead, died, parent, spouse, divorced, outside, developer, photo, created }) => ({
  ...{ id, name: upperName(name), born, dead, died, parent, spouse, divorced, outside, developer, photo, created },
  canEdit: false,
  canDelete: false,
});

async function state(env, me) {
  const [people, pins, closed, album, notices, { publicKey }] = await Promise.all([
    allPeople(env),
    env.DB.prepare('SELECT person, pin FROM pins').all(),
    anakClosed(env),
    env.DB.prepare(`SELECT id, owner, created FROM photos WHERE kind = 'album' ORDER BY created DESC, id`).all(),
    env.DB.prepare(`SELECT id, title, text, guests, created FROM notices ORDER BY created DESC, id`).all(),
    vapid(env.DB),
  ]);
  if (me.role === GUEST) {
    return json({
      role: GUEST,
      can: [],
      me: null,
      people: people.map(guestView),
      notices: notices.results.filter((n) => n.guests),
      pushKey: publicKey,
      album: album.results.map((p) => view(p, me, 'album')),
    });
  }
  const mine = reach(me, people);
  const visible = pinReach(me, people);
  const pinOf = new Map(pins.results.map(({ person, pin }) => [person, pin]));
  return json({
    role: me.role,
    can: me.can,
    me: me.person ?? null,
    ...(me.role === 'admin' && { anakClosed: closed }),
    people: people.map((p) => {
      const item = { ...view(p, me, 'add'), name: upperName(p.name) };
      item.canEdit = me.can.includes('edit') && mine.has(p.id);
      item.canDelete &&= mine.has(p.id) && p.id !== me.person;
      if (!visible.has(p.id)) delete item.subadmin;
      // `pin` hanya wujud untuk orang yang berhak melihatnya; null bermaksud belum dicipta.
      if (visible.has(p.id)) item.pin = pinOf.get(p.id) ?? null;
      // PIN kongsi anak-anak hanya diberitahu bahawa PIN sudah ada, kerana link berkunci tidak lagi terpakai.
      else if (me.role === 'anak') item.hasPin = pinOf.has(p.id);
      return item;
    }),
    notices: notices.results,
    pushKey: publicKey,
    album: album.results.map((p) => view(p, me, 'album')),
  });
}

async function addPerson(request, env, me) {
  const people = await allPeople(env);
  if (people.length >= MAX_PEOPLE) return fail('Pokok sudah penuh.', 409);
  const { value, error } = checkPerson(await body(request), people);
  if (error) return fail(error, 400);
  const id = crypto.randomUUID();
  if (!staysInBranch(me, people, { ...value, id })) return fail(OUTSIDE, 403);
  const insert = env.DB.prepare(
    `INSERT INTO people (id, name, born, parent, spouse, phone, address, note, dead, died, divorced, outside, former, owner, created)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      value.outside,
      value.former,
      me.id,
      Date.now(),
    );
  await env.DB.batch([insert, ...keepFirstMarriage(env, people, value.spouse)]);
  // Ahli sudah disimpan; jika PIN gagal dicipta, butang Cipta PIN masih ada di halamannya.
  if (!value.dead) await issuePin(env, id, false).catch(console.error);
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
    env.DB.prepare('UPDATE people SET parent = ?, version = version + 1 WHERE parent = ? AND outside = 0').bind(partners[0].id, hub),
  ];
}

async function editPerson(request, env, me, id, linked) {
  const input = await body(request);
  const people = await allPeople(env);
  const current = people.find((p) => p.id === id);
  if (!current) return fail('Ahli ini sudah dibuang.', 404);
  const full = me.can.includes('edit') && reach(me, people).has(id);
  if (!full && !linked) return fail(OUTSIDE, 403);
  // Medan yang tidak dihantar (contohnya oleh apps versi lama di phone) kekal seperti asal.
  const { phone = current.phone, address = current.address, note = current.note } = input ?? {};
  const { dead = current.dead, died = current.died, divorced = current.divorced } = input ?? {};
  // Jika versi lama memindahkan anak ini kepada orang lain, dia bukan lagi anak perkahwinan lama itu.
  const kept = (input?.parent ?? null) === current.parent;
  const { outside = kept ? current.outside : 0, former = current.former } = input ?? {};
  const details = { name: input?.name, phone, address, note };
  // Tanpa kebenaran `edit`, hubungan, tahun lahir dan status juga kekal seperti asal.
  const wanted = full
    ? { ...input, ...details, dead, died, divorced, outside, former }
    : { ...current, ...details };
  const { value, error } = checkPerson(wanted, people, id);
  if (error) return fail(error, 400);
  if (full && !staysInBranch(me, people, { ...current, ...value }, current)) return fail(OUTSIDE, 403);
  const saved = await env.DB.prepare(
    `UPDATE people SET name = ?, born = ?, parent = ?, spouse = ?, phone = ?, address = ?, note = ?,
       dead = ?, died = ?, divorced = ?, outside = ?, former = ?, version = version + 1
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
      value.outside,
      value.former,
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
  const people = await allPeople(env);
  const person = people.find((p) => p.id === id);
  if (!person) return json({ ok: true });
  if (!reach(me, people).has(id) || id === me.person) return fail(OUTSIDE, 403);
  if (!mayDelete(me, person.owner)) return fail('Hanya admin atau orang yang menambah boleh buang.', 403);
  const gone = await env.DB.prepare(
    `DELETE FROM people WHERE id = ?1
     AND NOT EXISTS (SELECT 1 FROM people WHERE parent = ?1 OR spouse = ?1)`,
  )
    .bind(id)
    .run();
  if (!gone.meta.changes) return fail('Ahli ini ada anak atau pasangan dalam pokok. Ubah mereka dahulu.', 409);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM pins WHERE person = ?').bind(id),
    env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(person.photo),
  ]);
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

async function setPortrait(request, env, me, personId, linked) {
  const data = await readPhoto(request);
  if (!data) return fail('Gambar tidak sah atau terlalu besar.', 400);
  const people = await allPeople(env);
  if (!people.some((p) => p.id === personId)) return fail('Ahli ini sudah dibuang.', 404);
  if (!linked && !reach(me, people).has(personId)) return fail(OUTSIDE, 403);
  const id = crypto.randomUUID();
  await env.DB.batch([
    insertPhoto(env, id, 'ahli', data, me),
    env.DB.prepare('DELETE FROM photos WHERE id = (SELECT photo FROM people WHERE id = ?)').bind(personId),
    env.DB.prepare('UPDATE people SET photo = ? WHERE id = ?').bind(id, personId),
  ]);
  return json({ id }, 201);
}

/** @returns {{title: string, text: string, guests: number} | null} */
function checkNotice(input) {
  const { title, text = '', guests = false } = input ?? {};
  if (typeof title !== 'string' || typeof text !== 'string' || typeof guests !== 'boolean') return null;
  const value = { title: title.trim(), text: text.trim(), guests: guests ? 1 : 0 };
  return value.title && value.title.length <= 80 && value.text.length <= 1000 ? value : null;
}

const BAD_NOTICE = 'Tulis tajuk dahulu. Tajuk maksimum 80 huruf dan mesej 1000 huruf.';
const LOST_NOTICE = 'Pengumuman ini sudah dibuang.';

async function addNotice(request, env, url) {
  const value = checkNotice(await body(request));
  if (!value) return fail(BAD_NOTICE, 400);
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM notices').first('n');
  if (count >= MAX_NOTICES) return fail('Pengumuman sudah penuh. Buang yang lama dahulu.', 409);
  const notice = { id: crypto.randomUUID(), ...value, created: Date.now() };
  await env.DB.prepare('INSERT INTO notices (id, title, text, guests, created) VALUES (?, ?, ?, ?, ?)')
    .bind(notice.id, notice.title, notice.text, notice.guests, notice.created)
    .run();
  // Pengumuman sudah disimpan, jadi masalah notifikasi tidak menggagalkannya.
  const push = await announce(env, notice, url.origin).catch((error) => {
    console.error(error);
    return { sent: 0, more: false };
  });
  return json({ id: notice.id, ...push }, 201);
}

/** Sambung penghantaran apabila phone lebih banyak daripada satu kumpulan. */
async function sendNotice(env, url, id) {
  const notice = await env.DB.prepare('SELECT * FROM notices WHERE id = ?').bind(id).first();
  return notice ? json(await announce(env, notice, url.origin)) : fail(LOST_NOTICE, 404);
}

async function addSubscription(request, env, me) {
  const subscription = checkSubscription(await body(request));
  if (!subscription) return fail('Notifikasi tidak disokong oleh pelayar ini.', 400);
  return (await subscribe(env, me, subscription)) ? json({ ok: true }, 201) : fail('Senarai notifikasi sudah penuh.', 409);
}

async function editNotice(request, env, id) {
  const value = checkNotice(await body(request));
  if (!value) return fail(BAD_NOTICE, 400);
  const { meta } = await env.DB.prepare('UPDATE notices SET title = ?, text = ?, guests = ? WHERE id = ?')
    .bind(value.title, value.text, value.guests, id)
    .run();
  return meta.changes ? json({ id }) : fail(LOST_NOTICE, 404);
}

async function removeNotice(env, id) {
  await env.DB.prepare('DELETE FROM notices WHERE id = ?').bind(id).run();
  return json({ ok: true });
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
