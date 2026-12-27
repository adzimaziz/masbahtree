/** Nama sentiasa huruf besar, termasuk nama yang disimpan sebelum peraturan ini. */
export const upperName = (name) => name.toUpperCase();

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** Semak maklumat ahli. Pulangkan { value } yang bersih atau { error } untuk dipaparkan. */
export function checkPerson(input, people, id = null) {
  const name = upperName(text(input?.name).replace(/\s+/g, ' '));
  if (!name || name.length > 60) return { error: 'Nama mesti antara 1 hingga 60 huruf.' };

  let born = null;
  if (input.born !== null && input.born !== undefined && input.born !== '') {
    born = Number(input.born);
    if (!Number.isInteger(born) || born < 1800 || born > new Date().getFullYear() + 1) {
      return { error: 'Tahun lahir tidak sah.' };
    }
  }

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
  return { value: { name, born, parent, spouse, phone, address, note } };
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
