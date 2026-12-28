import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestHarness } from 'wrangler';

test('a database from the first release keeps its people and gains the new fields', async () => {
  const secrets = { ADMIN_PIN: '135791', ANAK_PIN: '246810', AHLI_PIN: '864209' };
  const server = createTestHarness({ workers: [{ configPath: './wrangler.jsonc', secrets }] });
  try {
    const { origin } = (await server.listen()).url;
    const { DB } = await server.getWorker().getEnv();
    await DB.prepare(
      `CREATE TABLE people (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, born INTEGER,
        parent TEXT, spouse TEXT, photo TEXT,
        owner TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL)`,
    ).run();
    await DB.prepare(
      `INSERT INTO people (id, name, born, photo, owner, created) VALUES ('a', 'Nama Lama', 1960, 'gambar', 'x', 1)`,
    ).run();

    const call = (method, path, body, cookie = '') =>
      server.fetch(`/api/${path}`, { method, headers: { Origin: origin, Cookie: cookie }, body: JSON.stringify(body) });
    const login = await call('POST', 'login', { pin: secrets.ANAK_PIN });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const { people } = await (await call('GET', 'state', undefined, cookie)).json();
    assert.equal(people.length, 1);
    const { name, born, photo, phone, address, note, dead, died, divorced } = people[0];
    assert.deepEqual([dead, died, divorced], [0, null, 0]);
    assert.deepEqual([people[0].outside, people[0].former, people[0].developer], [0, '', 0]);
    assert.deepEqual([name, born, photo, phone, address, note], ['NAMA LAMA', 1960, 'gambar', '', '', '']);

    const saved = await call('PUT', 'people/a', { name: 'Nama Lama', born: 1960, phone: '012', version: 1 }, cookie);
    assert.equal(saved.status, 200);
    const row = await DB.prepare('SELECT * FROM people').first();
    assert.deepEqual([row.name, row.phone, row.born, row.photo], ['NAMA LAMA', '012', 1960, 'gambar']);
  } finally {
    await server.close();
  }
});
