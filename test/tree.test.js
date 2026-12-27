import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layout } from '../public/tree.js';

const p = (id, parent = null, spouse = null) => ({ id, parent, spouse });

test('everyone is placed once, without overlap, with partners side by side', () => {
  const people = [
    p('atuk'), p('nenek', null, 'atuk'), p('a', 'atuk'), p('a2', null, 'a'), p('a3', null, 'a'),
    p('b', 'nenek'), p('c', 'a2'), p('d', 'b'), p('e', 'b'), p('f', 'b'), p('lain'),
  ];
  const { nodes, width } = layout(people);
  assert.deepEqual(nodes.map((n) => n.person.id).sort(), people.map((x) => x.id).sort());
  const at = Object.fromEntries(nodes.map((n) => [n.person.id, n]));
  assert.equal(at.nenek.x - at.atuk.x, 104);
  assert.equal(at.a.y - at.atuk.y, 150);
  for (const n of nodes) {
    assert.ok(n.x >= 52 && n.x <= width - 52);
    for (const m of nodes) if (m !== n && m.y === n.y) assert.ok(Math.abs(m.x - n.x) >= 104);
  }
});

test('looped or orphaned records still appear', () => {
  assert.equal(layout([p('a', 'b'), p('b', 'a'), p('c', 'tiada')]).nodes.length, 3);
  assert.equal(layout([]).height, 0);
});
