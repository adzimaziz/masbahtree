export const COLUMN = 120;
export const ROW = 170;
export const AVATAR = 64;
const PAD = 16;
export const CENTRE = PAD + AVATAR / 2;
const BAR = 156;
// Garisan anak setiap perkahwinan berada pada tahap sendiri di antara dua ketinggian ini.
const BAR_TOP = 144;
const BAR_STEP = 8;
const BAR_ROOM = 32;
const ARC = 6;
const ASIDE = 16;

/** Alihkan seseorang bersama laluan yang membawa kepadanya. */
const shift = (node, dx) => {
  const move = (points) => points?.map(([x, y]) => [x + dx, y]);
  return { ...node, x: node.x + dx, stem: move(node.stem), join: move(node.join), other: node.other === undefined ? undefined : node.other + dx };
};

/** Orang yang berkahwin dengan `person`, atau dengan pasangannya jika dia sendiri yang disambung. */
export function family(people, person) {
  const hub = people.find((p) => p.id === person.spouse) ?? person;
  return { hub, partners: people.filter((p) => p.spouse === hub.id && p.id !== hub.id) };
}

/** Semua yang disambung di bawah seseorang, termasuk dirinya dan pasangannya. */
export function below(people, id) {
  const found = new Set([id]);
  let size;
  do {
    size = found.size;
    for (const p of people) if (found.has(p.parent) || found.has(p.spouse)) found.add(p.id);
  } while (found.size > size);
  return found;
}

/**
 * Generasi pertama: pasangan di puncak pokok yang paling besar. `name` ialah nama keluarga,
 * dan ahli pasangan itu yang memakainya didahulukan. Ahli lain tanpa hubungan bukan generasi pertama.
 */
export function founders(people, name = '') {
  const roots = people.filter((p) => !p.parent && !p.spouse);
  const sizes = new Map(roots.map((p) => [p, below(people, p.id).size]));
  const top = roots.reduce((best, p) => (!best || sizes.get(p) > sizes.get(best) ? p : best), null);
  if (!top) return [];
  const couple = [top, ...family(people, top).partners];
  const isNamed = (p) => p.name?.toUpperCase().split(/\s+/)[0] === name.toUpperCase();
  return couple.sort((a, b) => isNamed(b) - isNamed(a));
}

/** Anak-anak generasi pertama. Hanya mereka boleh dijadikan sub-admin oleh admin. */
export function firstChildren(people) {
  const top = new Set(founders(people).map((p) => p.id));
  return people.filter((p) => top.has(p.parent) && !p.outside);
}

/** Adik-beradik yang boleh dihantar PIN oleh `id`; kosong jika dia bukan sub-admin. */
export function siblings(people, id) {
  const children = firstChildren(people);
  return children.some((p) => p.id === id && p.subadmin) ? children.filter((p) => p.id !== id) : [];
}

/** Ibu bapa yang diketahui. `parent` pasangan bermaksud anak daripada perkahwinan itu. */
export function parentsOf(people, person) {
  const parent = people.find((p) => p.id === person.parent);
  if (!parent) return [];
  if (person.outside) return [parent];
  const { hub, partners } = family(people, parent);
  if (parent !== hub) return [hub, parent];
  return partners.length === 1 ? [hub, partners[0]] : [hub];
}

/**
 * Susun kumpulan anak dari garisan paling atas ke paling bawah. Kumpulan yang anaknya berada di
 * bawah ibu bapa lain mesti lebih rendah, supaya garisan menegak kedua-duanya tidak bertindih.
 */
function stack(groups) {
  const covers = (a, b) => Math.min(a.x, ...a.anchors) <= b.x && Math.max(a.x, ...a.anchors) >= b.x;
  const left = [...groups];
  const order = [];
  while (left.length) {
    const next = left.findIndex((a) => !left.some((b) => b !== a && covers(a, b)));
    order.push(...left.splice(Math.max(next, 0), 1));
  }
  return order;
}

/**
 * Susun ahli dalam pokok. Pasangan pertama di sebelah, dan jika ada dua atau lebih, orang itu
 * duduk di tengah. Anak setiap perkahwinan berada di bawah pasangan masing-masing.
 * @returns {{width: number, height: number, nodes: {person: object, x: number, y: number}[], lines: number[][]}}
 *   x ialah tengah lajur. Setiap garisan ialah
 *   [x1, y1, x2, y2, nomborPerkahwinan, sudahBercerai, perkahwinanLama].
 *   Untuk `routeTo`, anak menyimpan `stem`, iaitu titik dari ibu atau bapa keturunannya sampai
 *   kepadanya, dan `other`, tempat pasangan yang garisannya bertemu di tengah. Menantu menyimpan `join`.
 */
export function layout(people) {
  const ids = new Set(people.map((p) => p.id));
  const placed = new Set();

  const place = (person, depth) => {
    placed.add(person.id);
    const partners = people.filter((p) => p.spouse === person.id && !placed.has(p.id));
    partners.forEach((p) => placed.add(p.id));
    const many = partners.length > 1;
    const top = depth * ROW;

    // Pasangan berselang kiri dan kanan apabila lebih daripada seorang.
    const left = many ? partners.filter((_, i) => i % 2 === 0).reverse() : [];
    const right = many ? partners.filter((_, i) => i % 2 === 1) : partners;
    const couple = [...left, person, ...right];
    const xOf = new Map(couple.map((p, i) => [p.id, COLUMN / 2 + i * COLUMN]));
    const hubX = xOf.get(person.id);
    const nodes = couple.map((p) => ({ person: p, x: xOf.get(p.id), y: top + PAD }));
    const nodeOf = new Map();
    const lines = [];
    const centre = top + CENTRE;
    const joins = new Map([[person.id, []]]);

    const marriages = partners.map((partner, tone) => {
      const x = xOf.get(partner.id);
      const ended = Boolean(partner.divorced);
      const near = Math.abs(x - hubX) === COLUMN;
      joins.set(partner.id, [[x, centre]]);
      if (near) {
        lines.push([hubX, top + CENTRE, x, top + CENTRE, tone, ended]);
      } else {
        // Garisan melepasi atas pasangan lain, bukan melaluinya.
        const start = hubX + Math.sign(x - hubX) * 18;
        lines.push([start, top + CENTRE, start, top + ARC, tone, ended]);
        lines.push([start, top + ARC, x, top + ARC, tone, ended]);
        lines.push([x, top + ARC, x, top + CENTRE, tone, ended]);
        joins.set(partner.id, [[start, centre], [start, top + ARC], [x, top + ARC], [x, centre]]);
      }
      const parents = many ? [partner.id] : [person.id, partner.id];
      const middle = (x + hubX) / 2;
      return near
        ? { parents, x: middle, from: centre, tone, path: [[middle, centre]], other: x }
        : { parents, x, from: centre, tone, path: joins.get(partner.id) };
    });
    // Anak yang pasangan ibu atau bapanya belum dipilih, atau tiada.
    if (partners.length !== 1) {
      marriages.push({ parents: [person.id], x: hubX, from: centre, tone: many ? partners.length : 0, path: [[hubX, centre]] });
    }
    // Anak perkahwinan lama turun dari ibu atau bapanya seorang, sedikit ke tepi supaya tidak
    // bertindih dengan garisan perkahwinan sekarang.
    couple.forEach((p, i) => {
      const x = xOf.get(p.id);
      const side = Math.sign(x - hubX) || -1;
      const path = [...joins.get(p.id), [x + side * ASIDE, centre]];
      marriages.push({ parents: [p.id], x: x + side * ASIDE, from: centre, tone: partners.length + 1 + i, outside: true, path });
    });

    const groups = marriages
      .sort((a, b) => a.x - b.x)
      .map((marriage) => {
        const branches = [];
        for (const child of people) {
          if (Boolean(child.outside) !== Boolean(marriage.outside) || placed.has(child.id)) continue;
          if (marriage.parents.includes(child.parent)) branches.push(place(child, depth + 1));
        }
        return { ...marriage, branches, width: branches.reduce((sum, b) => sum + b.width, 0) };
      })
      .filter((group) => group.branches.length);

    // Kumpulan anak disusun rapat, dan dialihkan supaya sedekat mungkin dengan ibu bapa mereka.
    let offset = 0;
    let drift = 0;
    for (const group of groups) {
      drift += group.x - (offset + group.width / 2);
      offset += group.width;
    }
    let cursor = groups.length ? drift / groups.length : 0;
    const start = Math.min(0, cursor);
    const width = Math.max(couple.length * COLUMN, cursor + offset) - start;

    for (const group of groups) {
      group.anchors = [];
      for (const branch of group.branches) {
        const moved = branch.nodes.map((n) => shift(n, cursor));
        nodes.push(...moved);
        nodeOf.set(branch, moved.find((n) => n.person === branch.person));
        lines.push(...branch.lines.map(([a, b, c, d, ...rest]) => [a + cursor, b, c + cursor, d, ...rest]));
        group.anchors.push(branch.anchor + cursor);
        cursor += branch.width;
      }
    }
    const levels = stack(groups);
    levels.forEach((group, i) => {
      const { anchors, outside = false } = group;
      const step = Math.min(BAR_STEP, BAR_ROOM / (levels.length - 1));
      const bar = top + (levels.length > 1 ? BAR_TOP + i * step : BAR);
      lines.push([group.x, group.from, group.x, bar, group.tone, false, outside]);
      lines.push([Math.min(group.x, ...anchors), bar, Math.max(group.x, ...anchors), bar, group.tone, false, outside]);
      for (const x of anchors) lines.push([x, bar, x, top + ROW + PAD, group.tone, false, outside]);
      for (const branch of group.branches) {
        const child = nodeOf.get(branch);
        child.stem = [...group.path, [group.x, bar], [child.x, bar], [child.x, top + ROW + CENTRE]];
        child.other = group.other;
      }
    });

    for (const n of nodes) if (joins.has(n.person.id) && n.person !== person) n.join = joins.get(n.person.id);

    return {
      person,
      width,
      anchor: hubX - start,
      nodes: nodes.map((n) => shift(n, -start)),
      lines: lines.map(([a, b, c, d, ...rest]) => [a - start, b, c - start, d, ...rest]),
    };
  };

  const result = { width: 0, height: 0, nodes: [], lines: [] };
  const append = (branch) => {
    result.nodes.push(...branch.nodes.map((n) => shift(n, result.width)));
    result.lines.push(...branch.lines.map(([a, b, c, d, ...rest]) => [a + result.width, b, c + result.width, d, ...rest]));
    result.width += branch.width;
  };
  for (const p of people) if (!ids.has(p.parent) && !ids.has(p.spouse)) append(place(p, 0));
  // Jaring keselamatan: tiada sesiapa hilang walaupun data berpusing.
  for (const p of people) if (!placed.has(p.id)) append(place(p, 0));
  result.height = Math.max(0, ...result.nodes.map((n) => n.y - PAD + ROW));
  return result;
}

/**
 * Laluan dalam `layout` dari puncak pokok sampai kepada seseorang, mengikut keturunan sahaja.
 * @returns {number[][][]} garisan utama, kemudian cabang pendek daripada pasangan di puncak jika ada
 */
export function routeTo(people, nodes, id) {
  const nodeOf = new Map(nodes.map((n) => [n.person.id, n]));
  const target = nodeOf.get(id);
  if (!target) return [];
  let hub = family(people, target.person).hub;
  let first = null;
  const seen = new Set();
  const main = target.join ? [...target.join] : [];
  while (nodeOf.get(hub.id)?.stem && !seen.has(hub.id)) {
    seen.add(hub.id);
    first = nodeOf.get(hub.id);
    main.unshift(...first.stem);
    hub = family(people, people.find((p) => p.id === hub.parent)).hub;
  }
  const top = nodeOf.get(hub.id);
  main.unshift([top.x, top.y - PAD + CENTRE]);
  if (main.length < 2) return [];
  return first?.other === undefined ? [main] : [main, [[first.other, main[1][1]], main[1]]];
}
