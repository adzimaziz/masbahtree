import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_LINK, introMessage, pinMessage } from '../public/pesan.js';

const p = (name, relation = {}) => ({ id: name, name, parent: null, spouse: null, divorced: 0, ...relation });
const people = [
  p('ATUK'), p('NENEK', { spouse: 'ATUK' }), p('UMI', { parent: 'ATUK' }), p('AYAH', { spouse: 'UMI' }),
  p('ANAK', { parent: 'UMI' }), p('MENANTU', { spouse: 'ANAK' }), p('CUCU', { parent: 'ANAK' }),
  p('PAKSU', { parent: 'ATUK' }), p('BEKAS', { spouse: 'PAKSU', divorced: 1 }), p('DUA', { spouse: 'PAKSU' }),
  p('ANAK BEKAS', { parent: 'BEKAS' }),
];
const message = (name) => pinMessage(people, people.find((q) => q.name === name), '1234 5678');
const line = (name) => message(name).match(/maklumat (.*)\./)[1];

test('the message names only the relatives that person can manage', () => {
  assert.equal(line('UMI'), 'diri sendiri, pasangan, anak, menantu dan cucu');
  assert.equal(line('AYAH'), 'diri sendiri, pasangan, anak, menantu dan cucu');
  assert.equal(line('MENANTU'), 'diri sendiri, pasangan dan anak');
  assert.equal(line('CUCU'), 'diri sendiri');
  assert.equal(line('BEKAS'), 'diri sendiri dan anak');
  assert.equal(line('DUA'), 'diri sendiri dan pasangan');
});

test('the message fits what the recipient sees in the app', () => {
  assert.match(message('UMI'), /\+ Pasangan/);
  assert.doesNotMatch(message('AYAH'), /\+ Pasangan/);
  for (const { name } of people) assert.match(message(name), /Tekan \*Halaman saya\*/);
  assert.match(message('UMI'), /Beri PIN/);
  assert.doesNotMatch(message('CUCU'), /Beri PIN/);
  for (const { name } of people) assert.doesNotMatch(message(name), /Cipta PIN/);
  assert.doesNotMatch(message('ATUK'), /Keluarga orang lain/);
  for (const { name } of people) assert.match(message(name), /PIN anda: \*1234 5678\*/);
});

test('the family introduction carries the short link and no PIN or sender name', () => {
  assert.equal(introMessage.split(APP_LINK).length, 2);
  assert.doesNotMatch(introMessage, /workers\.dev|\d{6}|Adzim/);
});

test('only a sub-admin is told about sending PINs to siblings', () => {
  for (const { name } of people) assert.doesNotMatch(message(name), /sub-admin/);
  const chosen = people.map((q) => (q.name === 'UMI' ? { ...q, subadmin: 1 } : q));
  const told = chosen.filter((q) => /sub-admin/.test(pinMessage(chosen, q, '1234 5678'))).map((q) => q.name);
  assert.deepEqual(told, ['UMI']);
});
