import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { createTestHarness } from 'wrangler';
import { branch, pinBranch } from '../src/people.js';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const secrets = { ADMIN_PIN: '135791', ANAK_PIN: '246810', AHLI_PIN: '864209' };
const server = createTestHarness({ workers: [{ configPath: './wrangler.jsonc', secrets }] });
let origin;
let admin;
let id;

function client() {
  let cookie = '';
  return async (method, path, data, headers = {}) => {
    const raw = data instanceof Uint8Array;
    const res = await server.fetch(`/api/${path}`, {
      method,
      headers: { Origin: origin, Cookie: cookie, ...headers },
      body: data === undefined ? undefined : raw ? data : JSON.stringify(data),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}
async function login(pin) {
  const call = client();
  assert.equal((await call('POST', 'login', { pin })).status, 200);
  return call;
}
const state = async (call) => (await call('GET', 'state')).data;
const names = (people, test) => people.filter(test).map((p) => p.name).sort();
const pinFor = async (name, by = admin) => {
  const res = await by('POST', `people/${id[name]}/pin`, {});
  assert.equal(res.status, 200, name);
  return res.data.pin;
};
const enter = async (name) => login(await pinFor(name));
/** Hantar semula rekod sedia ada dengan sedikit perubahan, seperti yang dibuat oleh borang. */
async function edit(call, name, change) {
  const p = (await state(admin)).people.find((q) => q.id === id[name]);
  return (await call('PUT', `people/${p.id}`, { ...p, ...change })).status;
}

before(async () => {
  origin = (await server.listen()).url.origin;
});
after(() => server.close());

beforeEach(async () => {
  admin = await login(secrets.ADMIN_PIN);
  const { DB } = await server.getWorker().getEnv();
  await DB.batch(['people', 'photos', 'attempts', 'pins'].map((t) => DB.prepare(`DELETE FROM ${t}`)));
  await admin('PUT', 'settings/anak', { closed: false });
  id = {};
  const add = async (name, relation = {}) => {
    const res = await admin('POST', 'people', { name, ...relation });
    assert.equal(res.status, 201);
    id[name] = res.data.id;
  };
  await add('ATUK');
  await add('NENEK', { spouse: id.ATUK });
  await add('UMI', { parent: id.ATUK });
  await add('AYAH', { spouse: id.UMI });
  await add('ANAK', { parent: id.UMI });
  await add('MENANTU', { spouse: id.ANAK });
  await add('CUCU', { parent: id.ANAK });
  await add('PAKSU', { parent: id.ATUK });
  await add('SATU', { spouse: id.PAKSU });
  await add('DUA', { spouse: id.PAKSU });
  await add('ANAK SATU', { parent: id.SATU });
  await add('ANAK DUA', { parent: id.DUA });
  // Ahli lama, sebelum PIN dicipta secara automatik.
  await DB.prepare('DELETE FROM pins').run();
});

const UMI = ['ANAK', 'AYAH', 'CUCU', 'MENANTU', 'UMI'];

test('each PIN reaches the person, their spouse and their descendants only', async () => {
  const reach = {
    ATUK: Object.keys(id).sort(),
    NENEK: Object.keys(id).sort(),
    UMI,
    AYAH: UMI,
    ANAK: ['ANAK', 'CUCU', 'MENANTU'],
    MENANTU: ['ANAK', 'CUCU', 'MENANTU'],
    CUCU: ['CUCU'],
    SATU: ['ANAK SATU', 'PAKSU', 'SATU'],
  };
  for (const [name, expected] of Object.entries(reach)) {
    const { role, people, me } = await state(await enter(name));
    assert.deepEqual([role, me], ['waris', id[name]]);
    assert.equal(people.length, 12, 'everyone can still see the whole tree');
    assert.deepEqual(names(people, (p) => p.canEdit), expected, name);
  }
});

test('only the admin gives the developer mark, and it gives no rights', async () => {
  const mark = async (by, on) => (await by('PUT', `people/${id.CUCU}/developer`, { on })).status;
  const cucu = await enter('CUCU');
  const before = names((await state(cucu)).people, (p) => p.canEdit);
  for (const by of [cucu, await login(secrets.ANAK_PIN), await login(secrets.AHLI_PIN)]) assert.equal(await mark(by, true), 403);
  assert.equal(await mark(admin, 'ya'), 400);
  assert.equal(await mark(admin, true), 200);
  assert.equal(await edit(admin, 'CUCU', { note: 'x' }), 200, 'saving the page keeps the mark');
  const { people } = await state(cucu);
  assert.deepEqual(names(people, (p) => p.developer), ['CUCU']);
  assert.deepEqual(names(people, (p) => p.canEdit), before);
  assert.equal(await mark(admin, false), 200);
});

test('a sub-admin can send PINs to their siblings, and only that', async () => {
  const appoint = async (by, name, on) => (await by('PUT', `people/${id[name]}/subadmin`, { on })).status;
  const seenBy = async (name) => names((await state(await enter(name))).people, (p) => 'pin' in p && !p.canEdit);
  assert.deepEqual(await seenBy('UMI'), []);
  for (const pin of [await pinFor('UMI'), secrets.ANAK_PIN, secrets.AHLI_PIN]) {
    assert.equal(await appoint(await login(pin), 'UMI', true), 403);
  }
  for (const name of ['ATUK', 'AYAH', 'CUCU']) assert.equal(await appoint(admin, name, true), 400, name);
  assert.equal(await appoint(admin, 'UMI', true), 200);
  assert.equal(await edit(admin, 'UMI', { phone: '012' }), 200, 'saving the page keeps the role');
  const paksuPin = await pinFor('PAKSU');
  await pinFor('ANAK SATU');
  const umi = await enter('UMI');
  const { people } = await state(umi);
  assert.deepEqual(names(people, (p) => 'pin' in p), [...UMI, 'PAKSU'].sort());
  assert.deepEqual(names(people, (p) => p.canEdit), UMI);
  assert.equal(await pinFor('PAKSU', umi), paksuPin);
  assert.equal((await umi('POST', `people/${id.PAKSU}/pin`, { replace: true })).status, 403);
  await login(paksuPin);
  assert.equal(await edit(umi, 'PAKSU', { phone: '012' }), 403);
  for (const name of ['AYAH', 'ANAK', 'SATU', 'CUCU', 'PAKSU', 'ATUK']) assert.deepEqual(await seenBy(name), [], name);
  assert.equal('subadmin' in (await state(await enter('PAKSU'))).people.find((p) => p.name === 'UMI'), false);
  assert.equal((await umi('POST', `people/${id.ATUK}/pin`, {})).status, 403);
  assert.equal(await appoint(admin, 'UMI', false), 200);
  assert.deepEqual(await seenBy('UMI'), []);
  assert.equal((await umi('POST', `people/${id.PAKSU}/pin`, {})).status, 403);
});

test('PINs are shown only to the admin and up the same branch', async () => {
  for (const name of ['UMI', 'ANAK', 'PAKSU', 'SATU', 'ATUK']) await pinFor(name);
  const seen = async (call) => names((await state(call)).people, (p) => 'pin' in p);
  assert.equal((await seen(admin)).length, 12);
  assert.deepEqual(await seen(await login(secrets.ANAK_PIN)), []);
  assert.deepEqual(await seen(await login(secrets.AHLI_PIN)), []);
  assert.deepEqual(await seen(await enter('UMI')), UMI);
  assert.deepEqual(await seen(await enter('CUCU')), ['CUCU']);
  // PIN PAKSU membuka keluarga DUA juga, jadi SATU tidak boleh melihatnya.
  assert.deepEqual(await seen(await enter('SATU')), ['ANAK SATU', 'SATU']);
  const raw = JSON.stringify(await state(await enter('ANAK')));
  for (const p of (await state(admin)).people) {
    if (['ATUK', 'UMI', 'PAKSU', 'SATU'].includes(p.name)) assert.ok(!raw.includes(p.pin), p.name);
  }
});

test('nobody can create a PIN above or beside their own branch', async () => {
  const umi = await enter('UMI');
  assert.match(await pinFor('CUCU', umi), /^\d{8}$/);
  const cucu = await enter('CUCU');
  const satu = await enter('SATU');
  const anak = await login(secrets.ANAK_PIN);
  const ahli = await login(secrets.AHLI_PIN);
  const refused = [[umi, 'ATUK'], [umi, 'PAKSU'], [umi, 'SATU'], [cucu, 'ANAK'], [cucu, 'UMI'], [satu, 'PAKSU'], [satu, 'DUA'], [anak, 'UMI'], [ahli, 'UMI']];
  for (const [call, name] of refused) {
    for (const replace of [false, true]) {
      assert.equal((await call('POST', `people/${id[name]}/pin`, { replace })).status, 403, name);
    }
  }
});

test('changes outside the branch are refused on every route', async () => {
  const umi = await enter('UMI');
  for (const name of ['ATUK', 'PAKSU', 'ANAK SATU']) {
    assert.equal(await edit(umi, name, { phone: '012' }), 403, name);
    assert.equal((await umi('PUT', `people/${id[name]}/photo`, JPEG)).status, 403);
    assert.equal((await umi('DELETE', `people/${id[name]}`)).status, 403);
    assert.equal((await umi('POST', 'people', { name: 'X', parent: id[name] })).status, 403);
  }
  assert.equal((await umi('POST', 'people', { name: 'X' })).status, 403);
  assert.equal((await umi('POST', 'album', JPEG)).status, 403);
  assert.equal((await umi('PUT', 'settings/anak', { closed: true })).status, 403);
  assert.equal((await umi('GET', `people/${id.ATUK}/link`)).status, 403);

  assert.equal(await edit(umi, 'CUCU', { phone: '012', born: 2010 }), 200);
  assert.equal(await edit(umi, 'UMI', { address: 'Rumah' }), 200);
  assert.equal((await umi('PUT', `people/${id.MENANTU}/photo`, JPEG)).status, 201);
  const added = await umi('POST', 'people', { name: 'Cicit', parent: id.CUCU });
  assert.equal(added.status, 201);
  assert.equal((await umi('DELETE', `people/${added.data.id}`)).status, 200);
});

test('relationships cannot be used to reach another family', async () => {
  const umi = await enter('UMI');
  const cucu = await enter('CUCU');
  assert.equal(await edit(cucu, 'CUCU', { parent: null, spouse: id.PAKSU }), 403);
  assert.equal(await edit(cucu, 'CUCU', { parent: null }), 403);
  assert.equal(await edit(umi, 'UMI', { parent: id.PAKSU }), 403);
  assert.equal(await edit(umi, 'CUCU', { parent: id.PAKSU }), 403);
  assert.equal(await edit(umi, 'CUCU', { parent: null }), 403);
  assert.equal(await edit(umi, 'CUCU', { parent: id.UMI }), 200);

  const satu = await enter('SATU');
  assert.equal(await edit(satu, 'PAKSU', { note: 'ok' }), 200);
  assert.equal((await satu('POST', 'people', { name: 'X', parent: id.PAKSU })).status, 403);
  assert.equal((await satu('POST', 'people', { name: 'X', parent: id.DUA })).status, 403);
  assert.equal((await satu('POST', 'people', { name: 'X', spouse: id.PAKSU })).status, 403);
  assert.equal((await satu('POST', 'people', { name: 'X', parent: id.SATU })).status, 201);
});

test('a divorced in-law keeps their children but not the former spouse', async () => {
  assert.equal(await edit(admin, 'AYAH', { divorced: true }), 200);
  const ayah = await enter('AYAH');
  const reach = names((await state(ayah)).people, (p) => p.canEdit);
  assert.deepEqual(reach, ['ANAK', 'AYAH', 'CUCU', 'MENANTU']);
  assert.equal(await edit(ayah, 'AYAH', { divorced: false }), 403);
  const umi = await enter('UMI');
  const { people } = await state(umi);
  assert.deepEqual(names(people, (p) => p.canEdit), UMI);
  assert.equal('pin' in people.find((p) => p.name === 'AYAH'), false);
});

test('access follows a person who is moved to another branch', async () => {
  const umi = await enter('UMI');
  assert.equal(await edit(admin, 'ANAK', { parent: id.SATU }), 200);
  assert.deepEqual(names((await state(umi)).people, (p) => p.canEdit), ['AYAH', 'UMI']);
  assert.equal(await edit(umi, 'CUCU', { phone: '1' }), 403);
});

test('a replaced PIN ends the old session, but not for the person who replaced it', async () => {
  const first = await pinFor('ANAK');
  assert.equal(await pinFor('ANAK'), first, 'asking again keeps the PIN');
  const phone = await login(first);
  const other = await login(first);
  const { pin } = (await phone('POST', `people/${id.ANAK}/pin`, { replace: true })).data;
  assert.notEqual(pin, first);
  assert.equal((await phone('GET', 'state')).status, 200);
  assert.equal((await other('GET', 'state')).status, 401);
  assert.equal((await client()('POST', 'login', { pin: first })).status, 401);
});

test('deleting someone ends their PIN, and the dead get none', async () => {
  const cucu = await enter('CUCU');
  assert.equal((await cucu('DELETE', `people/${id.CUCU}`)).status, 403);
  assert.equal((await admin('DELETE', `people/${id.CUCU}`)).status, 200);
  assert.equal((await cucu('GET', 'state')).status, 401);
  assert.equal(await edit(admin, 'NENEK', { dead: true }), 200);
  assert.equal((await admin('POST', `people/${id.NENEK}/pin`, {})).status, 400);
});

test('only the admin can close the shared PIN, and it can be opened again', async () => {
  const anak = await login(secrets.ANAK_PIN);
  assert.equal((await anak('PUT', 'settings/anak', { closed: true })).status, 403);
  assert.equal((await admin('PUT', 'settings/anak', { closed: true })).status, 200);
  assert.equal((await state(admin)).anakClosed, true);
  assert.equal((await anak('GET', 'state')).status, 401);
  assert.equal((await client()('POST', 'login', { pin: secrets.ANAK_PIN })).status, 401);
  await login(secrets.AHLI_PIN);
  await admin('PUT', 'settings/anak', { closed: false });
  assert.equal((await anak('GET', 'state')).status, 200);
});

test('an old edit link stops once the person has their own PIN', async () => {
  const { key } = (await admin('GET', `people/${id.PAKSU}/link`)).data;
  const link = { 'X-Link-Key': key };
  const ahli = await login(secrets.AHLI_PIN);
  assert.equal((await ahli('PUT', `people/${id.PAKSU}`, { name: 'Paksu', version: 1 }, link)).status, 200);
  await pinFor('PAKSU');
  assert.equal((await ahli('PUT', `people/${id.PAKSU}`, { name: 'Paksu', version: 2 }, link)).status, 403);
});

test('a new member gets a working PIN at once, whoever adds them', async () => {
  const umi = await enter('UMI');
  const anak = await login(secrets.ANAK_PIN);
  for (const call of [admin, umi, anak]) {
    const added = (await call('POST', 'people', { name: 'Baru', parent: id.CUCU })).data;
    assert.deepEqual(Object.keys(added), ['id']);
    const { pin } = (await state(umi)).people.find((p) => p.id === added.id);
    assert.match(pin, /^\d{8}$/);
    assert.equal((await state(await login(pin))).me, added.id);
    const seen = (await state(anak)).people.find((p) => p.id === added.id);
    assert.deepEqual(['pin' in seen, seen.hasPin], [false, true]);
  }
  const late = (await admin('POST', 'people', { name: 'Arwah', parent: id.CUCU, dead: true })).data.id;
  assert.equal((await state(admin)).people.find((p) => p.id === late).pin, null);
});

test('a forged personal session is refused', async () => {
  const mac = '0'.repeat(64);
  for (const who of [id.UMI, id.ATUK, 'tiada']) {
    const res = await client()('GET', 'state', undefined, { Cookie: `__Host-sesi=${who}.waris.9999999999999.${mac}` });
    assert.equal(res.status, 401);
  }
});

test('reading a PIN never opens more than the reader already has', () => {
  // Pokok rawak: 60 orang, perkahwinan berganda dan perceraian.
  let seed = 7;
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 40; round += 1) {
    const people = [{ id: 'p0', parent: null, spouse: null }];
    for (let i = 1; i < 60; i += 1) {
      const other = people[next(people.length)];
      const spouse = next(3) === 0;
      people.push({
        id: `p${i}`,
        parent: spouse ? null : other.id,
        spouse: spouse ? (other.spouse ?? other.id) : null,
        divorced: spouse && next(4) === 0 ? 1 : 0,
      });
    }
    for (const { id: reader } of people) {
      const mine = branch(people, reader);
      for (const other of pinBranch(people, reader)) {
        assert.ok([...branch(people, other)].every((q) => mine.has(q)), `${reader} ${other}`);
      }
    }
  }
});

test('a guest sees the tree without contact details, and can change nothing', async () => {
  assert.equal(await edit(admin, 'PAKSU', { phone: '012 345', address: 'Rumah', note: 'Rahsia' }), 200);
  const { key } = (await admin('GET', `people/${id.PAKSU}/link`)).data;
  await pinFor('UMI');
  const guest = client();
  assert.equal((await guest('POST', 'login', { guest: true })).status, 200);
  const seen = await state(guest);
  assert.deepEqual([seen.role, seen.can, seen.me, seen.people.length], ['tetamu', [], null, 12]);
  const fields = ['born', 'canDelete', 'canEdit', 'created', 'dead', 'developer', 'died', 'divorced', 'id', 'name', 'outside', 'parent', 'photo', 'spouse'];
  for (const p of seen.people) assert.deepEqual(Object.keys(p).sort(), fields);
  assert.doesNotMatch(JSON.stringify(seen), /012 345|Rumah|Rahsia/);

  const link = { 'X-Link-Key': key };
  const page = `people/${id.PAKSU}`;
  const refused = [
    ['POST', 'people', { name: 'X', parent: id.ATUK }],
    ['PUT', page, { name: 'X', version: 2 }],
    ['DELETE', page],
    ['PUT', `${page}/photo`, JPEG],
    ['GET', `${page}/link`],
    ['POST', `${page}/pin`, {}],
    ['PUT', `${page}/subadmin`, { on: true }],
    ['PUT', `${page}/developer`, { on: true }],
    ['PUT', 'settings/anak', { closed: true }],
    ['POST', 'album', JPEG],
    ['DELETE', 'album/x'],
  ];
  for (const [method, path, data] of refused) {
    assert.equal((await guest(method, path, data, link)).status, 403, `${method} ${path}`);
  }
  assert.equal((await guest('POST', 'login', { pin: secrets.ADMIN_PIN })).status, 200);
  assert.equal((await state(guest)).role, 'admin');
});

test('a guest session cannot be changed into another role', async () => {
  const res = await server.fetch('/api/login', { method: 'POST', headers: { Origin: origin }, body: '{"guest":true}' });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  for (const role of ['admin', 'anak', 'ahli', 'waris']) {
    const forged = cookie.replace('.tetamu.', `.${role}.`);
    assert.notEqual(forged, cookie);
    assert.equal((await client()('GET', 'state', undefined, { Cookie: forged })).status, 401, role);
  }
});

test('children of an earlier marriage follow the in-law, also after a divorce', async () => {
  const add = async (call, name, relation) => {
    const res = await call('POST', 'people', { name, ...relation });
    if (res.status === 201) id[name] = res.data.id;
    return res.status;
  };
  const dua = await enter('DUA');
  assert.equal(await add(dua, 'LAMA', { parent: id.DUA, outside: true, former: ' bekas  dua ' }), 201);
  assert.equal(await add(dua, 'CUCU LAMA', { parent: id.LAMA }), 201);
  const { people } = await state(admin);
  const lama = people.find((p) => p.name === 'LAMA');
  assert.deepEqual([lama.outside, lama.former], [1, 'BEKAS DUA']);

  const sees = (list, who) => ['LAMA', 'CUCU LAMA'].every((name) => branch(list, id[who]).has(id[name]));
  for (const who of ['DUA', 'PAKSU', 'ATUK']) assert.ok(sees(people, who), who);
  for (const who of ['SATU', 'UMI']) assert.ok(!sees(people, who), who);
  const own = await enter('LAMA');
  assert.equal(await edit(own, 'LAMA', { outside: false }), 403);
  assert.equal(await edit(own, 'LAMA', { note: 'saya' }), 200);

  assert.equal(await edit(admin, 'DUA', { divorced: true }), 200);
  const after = (await state(admin)).people;
  assert.ok(sees(after, 'DUA'));
  for (const who of ['PAKSU', 'ATUK']) assert.ok(!sees(after, who), who);
  assert.ok(branch(after, id.PAKSU).has(id['ANAK DUA']));
});

test('an existing child can be moved to an earlier marriage, and older apps keep it there', async () => {
  const paksu = await enter('PAKSU');
  assert.equal(await edit(paksu, 'ANAK DUA', { outside: true, former: 'x' }), 200);
  const read = async () => (await state(admin)).people.find((p) => p.name === 'ANAK DUA');
  const { outside, former, ...old } = await read();
  assert.deepEqual([outside, former], [1, 'X']);
  assert.equal((await paksu('PUT', `people/${old.id}`, { ...old, note: 'lama' })).status, 200);
  assert.deepEqual([(await read()).outside, (await read()).former], [1, 'X']);
  assert.equal((await paksu('PUT', `people/${old.id}`, { ...old, version: old.version + 1, parent: id.SATU })).status, 200);
  assert.equal((await read()).outside, 0);
});
