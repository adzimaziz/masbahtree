import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COLUMN, founders, layout, parentsOf, routeTo, ROW } from '../public/tree.js';

const p = (id, parent = null, spouse = null) => ({ id, parent, spouse });

test('everyone is placed once, without overlap, with partners side by side', () => {
  const people = [
    p('atuk'), p('nenek', null, 'atuk'), p('a', 'atuk'), p('a2', null, 'a'), p('a3', null, 'a'),
    p('b', 'nenek'), p('c', 'a2'), p('d', 'b'), p('e', 'b'), p('f', 'b'), p('lain'),
  ];
  const { nodes, width } = layout(people);
  assert.deepEqual(nodes.map((n) => n.person.id).sort(), people.map((x) => x.id).sort());
  const at = Object.fromEntries(nodes.map((n) => [n.person.id, n]));
  assert.equal(at.nenek.x - at.atuk.x, COLUMN);
  assert.equal(at.a.y - at.atuk.y, ROW);
  for (const n of nodes) {
    assert.ok(n.x >= COLUMN / 2 && n.x <= width - COLUMN / 2);
    for (const m of nodes) if (m !== n && m.y === n.y) assert.ok(Math.abs(m.x - n.x) >= COLUMN - 0.001);
  }
});

test('looped or orphaned records still appear', () => {
  assert.equal(layout([p('a', 'b'), p('b', 'a'), p('c', 'tiada')]).nodes.length, 3);
  assert.equal(layout([]).height, 0);
});

test('children hang below the marriage they belong to', () => {
  const people = [
    p('ayah'), p('ibu1', null, 'ayah'), p('ibu2', null, 'ayah'),
    p('l1', 'ibu1'), p('l2', 'ibu1'), p('k1', 'ibu2'), p('n1', 'ayah'),
  ];
  const { nodes, lines } = layout(people);
  const at = Object.fromEntries(nodes.map((n) => [n.person.id, n]));
  assert.ok(at.ibu1.x < at.ayah.x && at.ayah.x < at.ibu2.x);
  assert.ok(at.l1.x < at.n1.x && at.l2.x < at.n1.x && at.n1.x < at.k1.x);

  // Ikut garisan dari setiap anak ke atas: ia mesti sampai kepada pasangan yang betul sahaja.
  const tone = (id) => lines.find(([x, , x2, y2]) => x === at[id].x && x2 === x && y2 === at[id].y)[4];
  const marriage = (id) => lines.find(([x, y, x2, y2]) => y === y2 && x === at.ayah.x && x2 === at[id].x)[4];
  assert.equal(tone('l1'), marriage('ibu1'));
  assert.equal(tone('l2'), marriage('ibu1'));
  assert.equal(tone('k1'), marriage('ibu2'));
  assert.equal(new Set([tone('l1'), tone('k1'), tone('n1')]).size, 3);
  const bars = lines.filter(([, y, , y2]) => y === y2 && y > at.ayah.y + 64).map((l) => l[1]);
  assert.equal(new Set(bars).size, 3);

  const names = (id) => parentsOf(people, people.find((x) => x.id === id)).map((x) => x.id);
  assert.deepEqual([names('l1'), names('k1'), names('n1')], [['ayah', 'ibu1'], ['ayah', 'ibu2'], ['ayah']]);
});

test('four marriages stay in order without a line running through another spouse', () => {
  const people = [p('h'), ...['a', 'b', 'c', 'd'].map((x) => p(x, null, 'h')), ...['a', 'b', 'c', 'd'].map((x) => p(`${x}1`, x))];
  const { nodes, lines } = layout(people);
  assert.equal(nodes.length, 9);
  const at = Object.fromEntries(nodes.map((n) => [n.person.id, n]));
  const level = lines.filter(([, y, , y2]) => y === y2 && y === at.h.y + 32);
  assert.ok(level.every(([x, , x2]) => Math.abs(x - x2) === COLUMN));
});

/** Garisan anak daripada perkahwinan berlainan tidak boleh bertindih. */
function separate(people, label) {
  const below = layout(people).lines.filter(([, y1, , y2]) => y2 > 60 && (y1 !== y2 || y1 > 60));
  for (const a of below) {
    for (const b of below) {
      if (a[4] >= b[4]) continue;
      for (const [along, across] of [[0, 1], [1, 0]]) {
        if (a[across] !== a[across + 2] || b[across] !== b[across + 2]) continue;
        if (Math.abs(a[across] - b[across]) > 0.001) continue;
        const shared =
          Math.min(Math.max(a[along], a[along + 2]), Math.max(b[along], b[along + 2])) -
          Math.max(Math.min(a[along], a[along + 2]), Math.min(b[along], b[along + 2]));
        assert.ok(shared <= 0.001, `${label}: ${a} / ${b}`);
      }
    }
  }
}

test('lines of different marriages never run on top of each other', () => {
  for (let code = 0; code < 4 ** 5; code += 1) {
    // Bilangan anak bagi empat pasangan, dan anak yang belum pasti.
    const counts = [0, 1, 2, 3, 4].map((i) => Math.floor(code / 4 ** i) % 4);
    const people = [p('h'), ...['a', 'b', 'c', 'd'].map((x) => p(x, null, 'h'))];
    ['a', 'b', 'c', 'd', 'h'].forEach((x, i) => {
      for (let n = 0; n < counts[i]; n += 1) people.push(p(`${x}${n}`, x));
    });
    separate(people, `${counts}`);
  }
});

test('only the divorced marriage line is marked as ended', () => {
  const people = [p('h'), { ...p('a', null, 'h'), divorced: 1 }, p('b', null, 'h'), p('c', null, 'h'), p('a1', 'a'), p('top')];
  const ended = layout(people).lines.filter((line) => line[5]);
  assert.equal(ended.length, 1);
  assert.equal(ended[0][1], ended[0][3]);
});

test('the first generation is the top couple, whoever else is unattached', () => {
  const n = (id, name, parent, spouse) => ({ ...p(id, parent, spouse), name });
  const people = [
    n('x', 'SESAT'), n('b', 'BIN MASBAH'), n('a', 'ASMAON'), n('m', 'MASBAH ALI', null, 'a'), n('c', 'MASBAH KECIL', 'a'),
  ];
  assert.deepEqual(founders(people, 'Masbah').map((q) => q.id), ['m', 'a']);
  assert.deepEqual(founders([]), []);
  assert.deepEqual(founders([p('a', 'b'), p('b', 'a')]), []);
});

test('children of an earlier marriage hang from the in-law alone', () => {
  const old = (id, parent) => ({ ...p(id, parent), outside: 1 });
  const people = [
    p('suami'), { ...p('bekas', null, 'suami'), divorced: 1 }, p('kini', null, 'suami'),
    p('s1', 'bekas'), p('j1', 'kini'), old('lama1', 'kini'), old('lama2', 'kini'), p('menantu', null, 'lama1'), p('cucu', 'lama1'),
  ];
  const { nodes, lines } = layout(people);
  assert.equal(nodes.length, people.length);
  const at = Object.fromEntries(nodes.map((n) => [n.person.id, n]));
  const down = (id) => lines.find(([x, , x2, y2]) => x === at[id].x && x2 === x && y2 === at[id].y);
  assert.deepEqual([down('lama1')[6], down('lama2')[6], down('j1')[6], down('cucu')[6]], [true, true, false, false]);
  const [stem] = lines.filter(([x, y, x2, y2, , , outside]) => outside && x === x2 && y < y2 && y === at.kini.y + 32);
  assert.ok(Math.abs(stem[0] - at.kini.x) < 32 && stem[0] !== at.kini.x);
  separate(people, 'kini');
  const parents = (id) => parentsOf(people, people.find((q) => q.id === id)).map((q) => q.id);
  assert.deepEqual([parents('lama1'), parents('j1')], [['kini'], ['suami', 'kini']]);
});

test('earlier marriages never overlap the others, on either side', () => {
  for (let code = 0; code < 3 ** 6; code += 1) {
    const counts = [0, 1, 2, 3, 4, 5].map((i) => Math.floor(code / 3 ** i) % 3);
    for (const spouses of [['a'], ['a', 'b'], ['a', 'b', 'c']]) {
      const people = [p('h'), ...spouses.map((x) => p(x, null, 'h'))];
      spouses.forEach((x, i) => {
        for (let n = 0; n < counts[i]; n += 1) people.push(p(`${x}${n}`, x));
        for (let n = 0; n < counts[i + 3]; n += 1) people.push({ ...p(`${x}lama${n}`, x), outside: 1 });
      });
      separate(people, `${spouses} ${counts}`);
      assert.equal(layout(people).nodes.length, people.length);
    }
  }
});

test('the route from the top follows drawn lines, through descendants and never a parent in law', () => {
  const people = [
    p('atuk'), p('nenek', null, 'atuk'), p('a', 'atuk'), p('b', 'nenek'), p('c', 'atuk'),
    p('b1', null, 'b'), p('b2', null, 'b'), p('b3', null, 'b'), p('b4', null, 'b'),
    p('k1', 'b1'), p('k2', 'b2'), p('k3', 'b3'), p('k4', 'b4'), p('k', 'b'),
    { ...p('lama', 'b2'), outside: 1 }, p('w', null, 'k4'), p('x', 'w'), p('y', 'w'), p('z', 'x'), p('asing'),
  ];
  const { nodes, lines } = layout(people);
  const at = Object.fromEntries(nodes.map((n) => [n.person.id, [n.x, n.y + 32]]));
  const covered = ([x, y], [x2, y2]) => {
    // Setiap titik di sepanjang laluan mesti berada di atas garisan atau di belakang gambar.
    for (let t = 0; t <= 1; t += 0.02) {
      const [px, py] = [x + (x2 - x) * t, y + (y2 - y) * t];
      const on = lines.some(([a, b, c, d]) => px >= Math.min(a, c) - 0.01 && px <= Math.max(a, c) + 0.01 && py >= Math.min(b, d) - 0.01 && py <= Math.max(b, d) + 0.01);
      if (!on && !Object.values(at).some(([ax, ay]) => Math.hypot(ax - px, ay - py) <= 33)) return false;
    }
    return true;
  };
  for (const { person } of nodes) {
    const [main, branch] = routeTo(people, nodes, person.id);
    if (['atuk', 'asing'].includes(person.id)) {
      assert.equal(main, undefined);
      continue;
    }
    assert.deepEqual(main[0], at.atuk, person.id);
    assert.deepEqual(main.at(-1), at[person.id], person.id);
    for (let i = 1; i < main.length; i += 1) assert.ok(covered(main[i - 1], main[i]), `${person.id} ${i}`);
    if (person.id === 'nenek') assert.equal(branch, undefined);
    else assert.deepEqual([branch[0], branch[1]], [at.nenek, main[1]], person.id);
  }
});
