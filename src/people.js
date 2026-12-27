/** Semak maklumat ahli. Pulangkan { value } yang bersih atau { error } untuk dipaparkan. */
export function checkPerson(input, people, id = null) {
  const name = typeof input?.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  if (!name || name.length > 60) return { error: 'Nama mesti antara 1 hingga 60 huruf.' };

  let born = null;
  if (input.born !== null && input.born !== undefined && input.born !== '') {
    born = Number(input.born);
    if (!Number.isInteger(born) || born < 1800 || born > new Date().getFullYear() + 1) {
      return { error: 'Tahun lahir tidak sah.' };
    }
  }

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
  return { value: { name, born, parent, spouse } };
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
