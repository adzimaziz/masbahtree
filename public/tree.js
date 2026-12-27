export const COLUMN = 104;
export const ROW = 150;
export const AVATAR = 64;
const PAD = 16;
const CENTRE = PAD + AVATAR / 2;
const BAR = ROW - 12;

/**
 * Susun ahli dalam pokok. Pasangan duduk sebelah-menyebelah, dan anak di bawah
 * pertengahan ibu bapa.
 * @returns {{width: number, height: number, nodes: {person: object, x: number, y: number}[], lines: number[][]}}
 *   x ialah tengah lajur. Setiap garisan ialah [x1, y1, x2, y2].
 */
export function layout(people) {
  const ids = new Set(people.map((p) => p.id));
  const placed = new Set();

  const place = (person, depth) => {
    placed.add(person.id);
    const partners = people.filter((p) => p.spouse === person.id && !placed.has(p.id));
    partners.forEach((p) => placed.add(p.id));
    const couple = [person, ...partners];
    const coupleIds = new Set(couple.map((p) => p.id));

    const branches = [];
    for (const child of people) {
      if (coupleIds.has(child.parent) && !placed.has(child.id)) branches.push(place(child, depth + 1));
    }

    const coupleWidth = couple.length * COLUMN;
    const branchWidth = branches.reduce((sum, b) => sum + b.width, 0);
    const width = Math.max(coupleWidth, branchWidth);
    const middle = width / 2;
    const top = depth * ROW;
    const first = middle - coupleWidth / 2 + COLUMN / 2;
    const nodes = couple.map((p, i) => ({ person: p, x: first + i * COLUMN, y: top + PAD }));
    const lines = [];
    if (partners.length) lines.push([first, top + CENTRE, first + coupleWidth - COLUMN, top + CENTRE]);

    let left = (width - branchWidth) / 2;
    const anchors = [];
    for (const branch of branches) {
      nodes.push(...branch.nodes.map((n) => ({ ...n, x: n.x + left })));
      lines.push(...branch.lines.map(([a, b, c, d]) => [a + left, b, c + left, d]));
      anchors.push(branch.anchor + left);
      left += branch.width;
    }
    if (anchors.length) {
      const bar = top + BAR;
      lines.push([middle, top + (partners.length ? CENTRE : PAD + AVATAR), middle, bar]);
      lines.push([Math.min(middle, ...anchors), bar, Math.max(middle, ...anchors), bar]);
      for (const x of anchors) lines.push([x, bar, x, top + ROW + PAD]);
    }
    return { width, anchor: first, nodes, lines };
  };

  const result = { width: 0, height: 0, nodes: [], lines: [] };
  const append = (branch) => {
    result.nodes.push(...branch.nodes.map((n) => ({ ...n, x: n.x + result.width })));
    result.lines.push(...branch.lines.map(([a, b, c, d]) => [a + result.width, b, c + result.width, d]));
    result.width += branch.width;
  };
  for (const p of people) if (!ids.has(p.parent) && !ids.has(p.spouse)) append(place(p, 0));
  // Jaring keselamatan: tiada sesiapa hilang walaupun data berpusing.
  for (const p of people) if (!placed.has(p.id)) append(place(p, 0));
  result.height = Math.max(0, ...result.nodes.map((n) => n.y - PAD + ROW));
  return result;
}
