import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { createTestHarness } from 'wrangler';
import { visitorKey } from '../src/auth.js';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const ADMIN = '135791';
const AHLI = '864209';
const options = (ANAK_PIN) => ({
  workers: [{ configPath: './wrangler.jsonc', secrets: { ANAK_PIN, ADMIN_PIN: ADMIN, AHLI_PIN: AHLI } }],
});
const server = createTestHarness(options('246810'));
let origin;

before(async () => {
  origin = (await server.listen()).url.origin;
});
after(() => server.close());

function client(ip = '203.0.113.1') {
  let cookie = '';
  const call = async (method, path, data, headers = {}) => {
    const raw = data instanceof Uint8Array;
    const res = await server.fetch(`/api/${path}`, {
      method,
      headers: { Origin: origin, Cookie: cookie, 'CF-Connecting-IP': ip, ...headers },
      body: data === undefined ? undefined : raw ? data : JSON.stringify(data),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const isJson = res.headers.get('content-type')?.includes('json');
    return { status: res.status, headers: res.headers, data: isJson ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
  };
  return call;
}
async function member(pin = '246810', ip) {
  const call = client(ip);
  assert.equal((await call('POST', 'login', { pin })).status, 200);
  return call;
}
const add = async (call, person) => {
  const res = await call('POST', 'people', person);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data.id;
};

beforeEach(async () => {
  await (await member())('GET', 'state');
  const { DB: db } = await server.getWorker().getEnv();
  await db.batch(['people', 'photos', 'attempts'].map((t) => db.prepare(`DELETE FROM ${t}`)));
});

test('nothing is readable without the PIN', async () => {
  const call = client();
  for (const path of ['state', 'photos/x']) assert.equal((await call('GET', path)).status, 401);
  assert.equal((await call('POST', 'people', { name: 'A' })).status, 401);
  assert.equal((await call('POST', 'login', { pin: '000000' })).status, 401);
  assert.equal((await call('GET', 'state', undefined, { Cookie: '__Host-sesi=a.admin.9999999999999.00' })).status, 401);
});

test('wrong PINs lock the visitor, even in parallel, and not others', async () => {
  const call = client('198.51.100.7');
  const tries = await Promise.all(Array.from({ length: 12 }, () => call('POST', 'login', { pin: '000000' })));
  assert.equal(tries.filter((r) => r.status === 401).length, 5);
  assert.equal((await call('POST', 'login', { pin: '246810' })).status, 429);
  await member('246810', '198.51.100.8');
});

test('requests from other sites are refused', async () => {
  const call = await member();
  assert.equal((await call('POST', 'people', { name: 'A' }, { Origin: 'https://lain.test' })).status, 403);
});

test('members add, edit and place relatives', async () => {
  const call = await member();
  const atuk = await add(call, { name: '  Atuk   Ali ', born: 1940 });
  const nenek = await add(call, { name: 'Nenek', spouse: atuk });
  const second = await add(call, { name: 'Isteri kedua', spouse: nenek });
  const anak = await add(call, { name: 'Anak', parent: nenek });
  const { people } = (await call('GET', 'state')).data;
  const by = (id) => people.find((p) => p.id === id);
  assert.equal(by(atuk).name, 'ATUK ALI');
  assert.equal(by(second).spouse, atuk);
  assert.equal('owner' in by(atuk), false);

  assert.equal((await call('PUT', `people/${atuk}`, { name: 'Atuk', parent: anak, version: 1 })).status, 400);
  assert.equal((await call('PUT', `people/${atuk}`, { name: 'Atuk', version: 1 })).status, 200);
  assert.equal((await call('PUT', `people/${atuk}`, { name: 'Lama', version: 1 })).status, 409);
  assert.equal((await call('POST', 'people', { name: '' })).status, 400);
  assert.equal((await call('POST', 'people', { name: 'A', parent: 'tiada' })).status, 400);
});

test('only the person who added someone, or an admin, can delete, and never a parent', async () => {
  const owner = await member();
  const other = await member();
  const admin = await member(ADMIN);
  const ayah = await add(owner, { name: 'Ayah' });
  const anak = await add(owner, { name: 'Anak', parent: ayah });
  assert.equal((await other('DELETE', `people/${anak}`)).status, 403);
  assert.equal((await owner('DELETE', `people/${ayah}`)).status, 409);
  assert.equal((await owner('DELETE', `people/${anak}`)).status, 200);
  assert.equal((await admin('DELETE', `people/${ayah}`)).status, 200);
});

test('portraits are replaced, and only the admin manages the album', async () => {
  const call = await member();
  const admin = await member(ADMIN);
  const id = await add(call, { name: 'Ayah' });
  const first = (await call('PUT', `people/${id}/photo`, JPEG)).data.id;
  const got = await call('GET', `photos/${first}`);
  assert.deepEqual(got.data, JPEG);
  assert.equal(got.headers.get('content-type'), 'image/jpeg');
  const second = (await call('PUT', `people/${id}/photo`, JPEG)).data.id;
  assert.equal((await call('GET', `photos/${first}`)).status, 404);
  assert.equal((await call('GET', 'state')).data.people[0].photo, second);

  assert.equal((await admin('POST', 'album', new Uint8Array([60, 115, 118, 103]))).status, 400);
  const pic = (await admin('POST', 'album', JPEG)).data.id;
  assert.equal((await call('POST', 'album', JPEG)).status, 403);
  assert.equal((await call('DELETE', `album/${pic}`)).status, 403);
  const { can, album } = (await call('GET', 'state')).data;
  assert.deepEqual([can.includes('album'), album[0].id, album[0].canDelete], [false, pic, false]);
  assert.equal((await admin('DELETE', `album/${pic}`)).status, 200);
});

test('the third level can look at everything and change nothing', async () => {
  const anak = await member();
  const ahli = await member(AHLI);
  const id = await add(anak, { name: 'Ayah', phone: '012' });
  const portrait = (await anak('PUT', `people/${id}/photo`, JPEG)).data.id;
  const pic = (await (await member(ADMIN))('POST', 'album', JPEG)).data.id;

  const attempts = [
    ['POST', 'people', { name: 'Baru' }],
    ['PUT', `people/${id}`, { name: 'Lain', phone: '', version: 1 }],
    ['PUT', `people/${id}/photo`, JPEG],
    ['DELETE', `people/${id}`],
    ['POST', 'album', JPEG],
    ['DELETE', `album/${pic}`],
  ];
  for (const [method, path, data] of attempts) {
    assert.equal((await ahli(method, path, data)).status, 403, `${method} ${path}`);
  }

  const { role, can, people, album } = (await ahli('GET', 'state')).data;
  assert.deepEqual([role, can], ['ahli', []]);
  assert.deepEqual([people[0].name, people[0].phone, people[0].photo], ['AYAH', '012', portrait]);
  assert.ok([...people, ...album].every((item) => !item.canDelete));
  assert.equal((await ahli('GET', `photos/${pic}`)).status, 200);
});

test('a sent link lets the third level edit that one page, and nothing else', async () => {
  const anak = await member();
  const ahli = await member(AHLI);
  const atuk = await add(anak, { name: 'Atuk' });
  const id = await add(anak, { name: 'Ayah', parent: atuk, born: 1970 });
  // Link berkunci hanya untuk ahli lama yang belum ada PIN sendiri.
  await (await server.getWorker().getEnv()).DB.prepare('DELETE FROM pins').run();
  assert.equal((await ahli('GET', `people/${id}/link`)).status, 403);
  const { key } = (await anak('GET', `people/${id}/link`)).data;
  const link = { 'X-Link-Key': key };

  const change = { name: 'Ayah Ali', phone: '012', parent: null, born: 1800, version: 1 };
  assert.equal((await ahli('PUT', `people/${id}`, change, link)).status, 200);
  assert.equal((await ahli('PUT', `people/${id}/photo`, JPEG, link)).status, 201);
  const { people } = (await ahli('GET', 'state')).data;
  const saved = people.find((p) => p.id === id);
  assert.deepEqual([saved.name, saved.phone, saved.parent, saved.born], ['AYAH ALI', '012', atuk, 1970]);
  assert.ok(!JSON.stringify(people).includes(key));

  const refused = [
    ['PUT', `people/${atuk}`, { name: 'Lain', version: 1 }, link],
    ['PUT', `people/${atuk}/photo`, JPEG, link],
    ['PUT', `people/${id}`, { name: 'Lain', version: 2 }, { 'X-Link-Key': '0'.repeat(32) }],
    ['DELETE', `people/${id}`, undefined, link],
    ['POST', 'people', { name: 'Baru' }, link],
    ['POST', 'album', JPEG, link],
  ];
  for (const [method, path, data, headers] of refused) {
    assert.equal((await ahli(method, path, data, headers)).status, 403, `${method} ${path}`);
  }
  assert.equal((await client()('PUT', `people/${id}`, { name: 'Lain', version: 2 }, link)).status, 401);
});

test('a second marriage keeps earlier children with the first spouse', async () => {
  const call = await member();
  const nasir = await add(call, { name: 'Nasir' });
  const liza = await add(call, { name: 'Liza', spouse: nasir });
  const child = await add(call, { name: 'Anak', parent: nasir });
  const other = await add(call, { name: 'Kedua', spouse: nasir });
  const unsure = await add(call, { name: 'Belum pasti', parent: nasir });
  const second = await add(call, { name: 'Anak kedua', parent: other });
  await add(call, { name: 'Ketiga', spouse: nasir });
  const { people } = (await call('GET', 'state')).data;
  const parent = (id) => people.find((p) => p.id === id).parent;
  assert.deepEqual([parent(child), parent(unsure), parent(second)], [liza, nasir, other]);
});

test('deaths and divorces are kept, and old apps cannot wipe them', async () => {
  const call = await member();
  const hub = await add(call, { name: 'Suami', born: 1930, dead: true, died: 2010 });
  const wife = await add(call, { name: 'Isteri', spouse: hub, divorced: true });
  const read = async (id) => (await call('GET', 'state')).data.people.find((p) => p.id === id);
  let p = await read(hub);
  assert.deepEqual([p.dead, p.died, p.divorced], [1, 2010, 0]);
  // Apps versi lama tidak menghantar medan baru.
  assert.equal((await call('PUT', `people/${hub}`, { name: 'Suami', born: 1930, version: p.version })).status, 200);
  assert.equal((await call('PUT', `people/${wife}`, { name: 'Isteri', spouse: hub, version: 1 })).status, 200);
  p = await read(hub);
  assert.deepEqual([p.dead, p.died, (await read(wife)).divorced], [1, 2010, 1]);
  // Hidup semula mengosongkan tahun; bukan lagi pasangan mengosongkan status cerai.
  await call('PUT', `people/${hub}`, { name: 'Suami', dead: false, died: 2010, version: p.version });
  await call('PUT', `people/${wife}`, { name: 'Isteri', divorced: true, version: 2 });
  p = await read(hub);
  assert.deepEqual([p.dead, p.died, (await read(wife)).divorced], [0, null, 0]);
  for (const bad of [{ born: 1950, died: 1940 }, { died: 'x' }, { died: 3000 }]) {
    assert.equal((await call('POST', 'people', { name: 'Salah', dead: true, ...bad })).status, 400);
  }
});

test('signing in again with a lower PIN drops the higher rights', async () => {
  const call = await member();
  const id = await add(call, { name: 'Ayah' });
  assert.equal((await call('POST', 'login', { pin: AHLI })).status, 200);
  assert.equal((await call('GET', 'state')).data.people[0].canDelete, false);
  assert.equal((await call('DELETE', `people/${id}`)).status, 403);
});

test('phone, address and note are optional and never wiped by older clients', async () => {
  const anak = await member();
  const id = await add(anak, { name: 'Ayah' });
  const person = async () => (await anak('GET', 'state')).data.people[0];
  assert.deepEqual([(await person()).phone, (await person()).address, (await person()).note], ['', '', '']);

  const details = { phone: '+60 12-000 0000', address: 'No 1\nJalan Contoh', note: 'Suka durian' };
  assert.equal((await anak('PUT', `people/${id}`, { name: 'ayah', ...details, version: 1 })).status, 200);
  assert.equal((await anak('PUT', `people/${id}`, { name: 'ayah', version: 2 })).status, 200);
  const { phone, address, note } = await person();
  assert.deepEqual({ phone, address, note }, details);
  assert.equal((await anak('PUT', `people/${id}`, { name: 'ayah', phone: '', version: 3 })).status, 200);
  assert.equal((await person()).phone, '');

  for (const bad of [{ phone: 'telefon' }, { address: 'a'.repeat(301) }, { note: 'a'.repeat(1001) }]) {
    assert.equal((await anak('PUT', `people/${id}`, { name: 'ayah', ...bad, version: 4 })).status, 400);
  }
});

test('changing one PIN ends only that level\'s sessions', async () => {
  const call = await member();
  const ahli = await member(AHLI);
  await server.update(options('112233'));
  assert.equal((await call('GET', 'state')).status, 401);
  assert.equal((await ahli('GET', 'state')).status, 200);
  await server.update(options(AHLI));
  assert.equal((await ahli('GET', 'state')).status, 503);
  await server.update(options('1234'));
  assert.equal((await call('GET', 'state')).status, 503);
  await server.update(options('246810'));
});

test('IPv6 visitors are counted per /64', () => {
  assert.equal(visitorKey('2001:db8:1:2:3:4:5:6'), visitorKey('2001:0db8:1:2::9'));
  assert.notEqual(visitorKey('2001:db8:1:2::1'), visitorKey('2001:db8:1:3::1'));
  assert.equal(visitorKey('203.0.113.1'), '203.0.113.1');
});

test('only the admin writes announcements, and chooses which ones guests read', async () => {
  const admin = await member(ADMIN);
  const guest = client();
  assert.equal((await guest('POST', 'login', { guest: true })).status, 200);
  const notice = { title: ' Kenduri ', text: 'Sabtu\n10 pagi' };
  for (const call of [await member(), await member(AHLI), guest]) {
    assert.equal((await call('POST', 'notices', notice)).status, 403);
  }
  for (const bad of [{}, { title: '  ' }, { title: 'A'.repeat(81) }, { title: 'A', text: 'b'.repeat(1001) }, { title: 'A', guests: 1 }]) {
    assert.equal((await admin('POST', 'notices', bad)).status, 400);
  }
  const { status, data } = await admin('POST', 'notices', notice);
  assert.equal(status, 201);
  const read = async (call) => (await call('GET', 'state')).data.notices.map(({ title, text }) => [title, text]);
  assert.deepEqual(await read(await member(AHLI)), [['Kenduri', 'Sabtu\n10 pagi']]);
  assert.deepEqual(await read(guest), []);

  const path = `notices/${data.id}`;
  for (const call of [await member(), guest]) {
    assert.equal((await call('PUT', path, notice)).status, 403);
    assert.equal((await call('DELETE', path)).status, 403);
  }
  assert.equal((await admin('PUT', path, { title: 'Raya', guests: true })).status, 200);
  assert.deepEqual(await read(guest), [['Raya', '']]);
  assert.equal((await admin('DELETE', path)).status, 200);
  assert.deepEqual(await read(guest), []);
  assert.equal((await admin('PUT', path, notice)).status, 404);
});
