import { family, founders } from './tree.js';

/** Orang yang mempunyai pasangan atau anak ada keluarga sendiri untuk dibuka. */
export const hasFamily = (people, id) => people.some((p) => p.parent === id || p.spouse === id);

/** Orang yang mengetuai pokok: ahli generasi pertama yang tidak disambung kepada sesiapa. */
export function topOfTree(people) {
  const [first] = founders(people);
  return first && family(people, first).hub;
}

/**
 * Perkahwinan `hub`, setiap satu dengan anak-anaknya sendiri. Perkahwinan lama seorang menantu
 * dan anak yang ibu atau bapanya belum dipilih menjadi kumpulan berasingan. Anak perkahwinan lama
 * seorang menantu turun dari orang terakhir dalam `parents` sahaja.
 * @returns {{parents: object[], children: object[], tone: number, ended: boolean, outside: boolean}[]}
 */
export function unions(people, hub) {
  const { partners } = family(people, hub);
  const childrenOf = (ids, outside) =>
    people.filter((p) => ids.includes(p.parent) && Boolean(p.outside) === outside);
  const list = partners.map((partner, tone) => ({
    parents: [hub, partner],
    children: childrenOf(partners.length === 1 ? [hub.id, partner.id] : [partner.id], false),
    tone,
    ended: Boolean(partner.divorced),
    outside: false,
  }));
  const add = (parent, children, outside) => {
    const parents = parent === hub ? [hub] : [hub, parent];
    const tone = parent === hub ? partners.length : partners.indexOf(parent);
    if (children.length) list.push({ parents, children, tone, ended: Boolean(parent.divorced), outside });
  };
  if (partners.length !== 1) add(hub, childrenOf([hub.id], false), false);
  for (const parent of [hub, ...partners]) add(parent, childrenOf([parent.id], true), true);
  return list;
}

/**
 * Tahap di atas keluarga `hub`, dari puncak pokok. Setiap tahap ialah perkahwinan yang melahirkan
 * orang pada tahap seterusnya; `siblings` ialah bilangan adik-beradik orang itu.
 */
export function levelsAbove(people, hub) {
  const path = [topOfTree(people), ...pathTo(people, hub).map((id) => people.find((p) => p.id === id))];
  return path.slice(0, -1).flatMap((person, i) => {
    const list = unions(people, person);
    const union = list.find((u) => u.children.includes(path[i + 1]));
    // Orang yang belum disambung kepada generasi pertama bermula dengan keluarganya sendiri.
    return union ? [{ ...union, hub: person, siblings: list.reduce((sum, u) => sum + u.children.length, 0) - 1 }] : [];
  });
}

/** Ketua keluarga yang perlu dibuka satu demi satu dari puncak pokok untuk sampai kepada seseorang. */
export function pathTo(people, person) {
  const top = topOfTree(people);
  const above = (hub) => {
    const parent = people.find((p) => p.id === hub.parent);
    return parent && family(people, parent).hub;
  };
  let { hub } = family(people, person);
  if (!hasFamily(people, hub.id)) hub = above(hub);
  const path = [];
  while (hub && hub.id !== top?.id && !path.includes(hub.id)) {
    path.unshift(hub.id);
    hub = above(hub);
  }
  return path;
}
