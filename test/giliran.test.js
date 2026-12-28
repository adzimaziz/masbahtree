import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rota } from '../public/giliran.js';

const ORDER = [0, 3, 1, 5, 2, 4];
const family = (n) => Array.from({ length: n }, (_, i) => `p${i}`);

test('everyone gets a turn before anyone comes back, and nobody shows twice at once', () => {
  for (const size of [7, 8, 13, 20, 50]) {
    const turns = rota(ORDER);
    const shown = turns.sync(family(size));
    const seen = [...shown];
    for (let i = 0; i < size * 3; i += 1) {
      const { spot, id } = turns.next();
      shown[spot] = id;
      seen.push(id);
      assert.equal(new Set(shown).size, 6);
    }
    for (let at = 0; at + size <= seen.length; at += size) {
      assert.equal(new Set(seen.slice(at, at + size)).size, size);
    }
  }
});

test('a refresh keeps the faces on show, adds newcomers and drops deleted people', () => {
  const turns = rota(ORDER);
  const people = family(10);
  const before = turns.sync(people);
  assert.deepEqual(turns.sync(people), before);
  assert.deepEqual(turns.sync([...people, 'baru']), before);
  assert.equal(turns.next().id, 'baru');
  const left = people.filter((id) => id !== before[2]);
  const after = turns.sync(left);
  assert.equal(after.length, 6);
  assert.ok(!after.includes(before[2]));
});

test('a small family just stays on show', () => {
  const turns = rota(ORDER);
  assert.equal(turns.sync(family(4)).length, 4);
  assert.equal(turns.next(), null);
  assert.deepEqual(turns.sync([]), []);
});
