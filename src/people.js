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
  return { value: { name, born, parent, spouse, phone, address, note, dead, died, divorced } };
}

/** Ahli itu sendiri, serta semua yang disambung di bawahnya. */
export function descendants(people, id) {
  const found = new Set([id]);
  let size;
  do {
    size = found.size;
    for (const p of people) if (found.has(p.parent) || found.has(p.spouse)) found.add(p.id);
  } while (found.size > size);
  return found;
}
