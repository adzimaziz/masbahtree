import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { VERSION } from '../public/versi.js';

const sw = await readFile('public/sw.js', 'utf8');

test('the page and its service worker agree on the version', () => {
  assert.equal(sw.match(/const CACHE = '(.+)'/)[1], VERSION);
});

test('every script the app loads is kept for offline use', async () => {
  const scripts = (await readdir('public')).filter((file) => file.endsWith('.js') && file !== 'sw.js');
  for (const file of scripts) assert.ok(sw.includes(`'/${file}'`), file);
});
