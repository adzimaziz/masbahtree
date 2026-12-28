/** Nama sentiasa huruf besar, termasuk nama yang disimpan sebelum peraturan ini. */
export const upperName = (name) => name.toUpperCase();

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** Tahun yang dibaca daripada borang: null jika kosong, NaN jika tidak sah. */
function year(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 1800 && number <= new Date().getFullYear() + 1 ? number : NaN;
}

/** Semak maklumat ahli. Pulangkan { value } yang bersih atau { error } untuk dipaparkan. */
export function checkPerson(input, people, id = null) {
  const name = upperName(text(input?.name).replace(/\s+/g, ' '));
  if (!name || name.length > 60) return { error: 'Nama mesti antara 1 hingga 60 huruf.' };

  const born = year(input.born);
  if (Number.isNaN(born)) return { error: 'Tahun lahir tidak sah.' };
  const dead = input.dead ? 1 : 0;
  const died = dead ? year(input.died) : null;
  if (Number.isNaN(died)) return { error: 'Tahun meninggal tidak sah.' };
  if (born && died && died < born) return { error: 'Tahun meninggal lebih awal daripada tahun lahir.' };

  const phone = text(input.phone);
  if (phone.length > 40 || !/^[\d\s()+/-]*$/.test(phone)) return { error: 'No telefon tidak sah. Guna nombor sahaja.' };
  const address = text(input.address);
  if (address.length > 300) return { error: 'Alamat terlalu panjang. Had 300 huruf.' };
  const note = text(input.note);
  if (note.length > 1000) return { error: 'Nota terlalu panjang. Had 1000 huruf.' };

  const byId = new Map(people.map((p) => [p.id, p]));
  const parent = input.parent || null;
  let spouse = input.spouse || null;
  if (parent && spouse) return { error: 'Pilih satu hubungan sahaja.' };
  if ((parent && !byId.has(parent)) || (spouse && !byId.has(spouse))) {
    return { error: 'Ahli yang dipilih sudah tiada. Pilih semula.' };
  }
  // Pasangan sentiasa disambung pada ahli yang mempunyai tempat sendiri dalam pokok.
  if (spouse) spouse = byId.get(spouse).spouse ?? spouse;

  if (id) {
    if (descendants(people, id).has(parent ?? spouse)) {
      return { error: 'Hubungan ini akan berpusing balik kepada orang yang sama.' };
    }
    if (spouse && people.some((p) => p.spouse === id)) {
      return { error: 'Ahli ini sudah ada pasangan yang disambung padanya. Ubah pasangan itu dahulu.' };
    }
  }
  const divorced = spouse && input.divorced ? 1 : 0;
  const outside = parent && input.outside ? 1 : 0;
  const former = outside ? upperName(text(input.former).replace(/\s+/g, ' ')) : '';
  if (former.length > 60) return { error: 'Nama pasangan lama terlalu panjang. Had 60 huruf.' };
  return { value: { name, born, parent, spouse, phone, address, note, dead, died, divorced, outside, former } };
}

/** Ahli itu sendiri, serta semua yang disambung di bawahnya. */
export function descendants(people, id) {
  return walk(people, id, () => true);
}

/**
 * Seperti `descendants`, tetapi anak perkahwinan lama seorang menantu kekal dengan menantu itu
 * sahaja selepas dia bercerai dengan ahli keluarga ini.
 */
function household(people, id) {
  const left = new Set(people.filter((p) => p.spouse && p.divorced).map((p) => p.id));
  return walk(people, id, (p) => !(p.outside && left.has(p.parent)));
}

function walk(people, id, follows) {
  const found = new Set([id]);
  let size;
  do {
    size = found.size;
    for (const p of people) if ((found.has(p.parent) || found.has(p.spouse)) && follows(p)) found.add(p.id);
  } while (found.size > size);
  return found;
}

/**
 * Ahli yang boleh diurus dengan PIN peribadi `id`: dirinya, pasangannya dan keturunan mereka.
 * Menantu mendapat anak daripada perkahwinannya sahaja, bukan anak pasangannya dengan orang lain,
 * dan bekas pasangan tidak lagi mengurus halaman satu sama lain dari pihak menantu.
 */
export function branch(people, id) {
  const me = people.find((p) => p.id === id);
  if (!me) return new Set();
  if (!me.spouse) return household(people, id);
  const only = people.filter((p) => p.spouse === me.spouse).length === 1;
  const found = new Set(me.divorced ? [id] : [id, me.spouse]);
  for (const child of people) {
    if (child.parent !== id && !(only && child.parent === me.spouse && !child.outside)) continue;
    for (const below of household(people, child.id)) found.add(below);
  }
  return found;
}

/**
 * Ahli yang PIN-nya boleh dilihat atau dicipta oleh `id`. Membaca PIN seseorang tidak boleh memberi
 * akses yang lebih luas daripada akses sendiri, jadi menantu tidak melihat PIN pasangannya jika
 * pasangan itu ada keluarga lain. PIN bekas pasangan pula urusan admin.
 */
export function pinBranch(people, id) {
  const mine = branch(people, id);
  const { spouse } = people.find((p) => p.id === id) ?? {};
  if (spouse && ![...household(people, spouse)].every((q) => mine.has(q))) mine.delete(spouse);
  for (const p of people) if (p.id !== id && p.spouse && p.divorced) mine.delete(p.id);
  return mine;
}
