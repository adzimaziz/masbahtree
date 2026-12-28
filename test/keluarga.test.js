import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasFamily, pathTo, topOfTree, unions } from '../public/keluarga.js';

const p = (id, parent = null, spouse = null, more = {}) => ({ id, parent, spouse, ...more });
const people = [
  p('atuk'), p('nenek', null, 'atuk'),
  p('sulung', 'atuk'), p('bekas', null, 'sulung', { divorced: 1 }), p('kini', null, 'sulung'),
  p('b1', 'bekas'), p('k1', 'kini'), p('entah', 'sulung'), p('bawaan', 'kini', null, { outside: 1 }),
  p('bongsu', 'nenek'), p('menantu', null, 'bongsu'), p('cucu', 'menantu'), p('cicit', 'cucu'),
  p('asing'), p('asing2', 'asing'),
];
const get = (id) => people.find((x) => x.id === id);
const shape = (id) => unions(people, get(id)).map((u) => [u.parents.map((x) => x.id).join('+'), u.children.map((x) => x.id).join(), u.ended, u.outside]);

test('each marriage keeps its own children, and one marriage takes them all', () => {
  assert.equal(topOfTree(people).id, 'atuk');
  assert.deepEqual(shape('atuk'), [['atuk+nenek', 'sulung,bongsu', false, false]]);
  assert.deepEqual(shape('sulung'), [
    ['sulung+bekas', 'b1', true, false],
    ['sulung+kini', 'k1', false, false],
    ['sulung', 'entah', false, false],
    ['kini', 'bawaan', false, true],
  ]);
  assert.deepEqual(shape('bongsu'), [['bongsu+menantu', 'cucu', false, false]]);
  assert.deepEqual(shape('cucu'), [['cucu', 'cicit', false, false]]);
});

test('everyone can be reached by opening one family at a time', () => {
  const path = (id) => pathTo(people, get(id)).join('>');
  assert.deepEqual(['atuk', 'nenek', 'sulung', 'kini', 'bawaan', 'menantu', 'cucu', 'cicit', 'asing', 'asing2'].map(path),
    ['', '', 'sulung', 'sulung', 'sulung', 'bongsu', 'bongsu>cucu', 'bongsu>cucu', 'asing', 'asing']);
  for (const x of people) {
    const steps = pathTo(people, x);
    const seen = (steps.length ? unions(people, get(steps.at(-1))) : unions(people, topOfTree(people)))
      .flatMap((u) => [...u.parents, ...u.children]);
    assert.ok(seen.includes(x), x.id);
    for (const id of steps) assert.ok(hasFamily(people, id));
  }
});

test('looped records do not hang', () => {
  const loop = [p('a', 'b'), p('b', 'a')];
  assert.deepEqual(pathTo(loop, loop[0]), ['b', 'a']);
  assert.equal(topOfTree([]), undefined);
});
