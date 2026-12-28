/*
 * Giliran gambar pada pokok di Utama. Setiap orang mendapat giliran sebelum ada yang berulang,
 * dan susunannya diacak setiap kali apps dibuka supaya bukan orang yang sama didahulukan.
 */
function shuffle(items, random) {
  const mixed = [...items];
  for (let i = mixed.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  return mixed;
}

/** `order` ialah urutan tempat yang bertukar; panjangnya ialah bilangan tempat. */
export function rota(order, random = Math.random) {
  let shown = [];
  let waiting = [];
  let turn = 0;
  return {
    size: () => shown.length,
    /** Kemas kini senarai tanpa mengganggu yang sedang dipaparkan. Orang baru didahulukan. */
    sync(ids) {
      const known = new Set([...shown, ...waiting]);
      const kept = new Set(ids);
      shown = shown.filter((id) => kept.has(id));
      waiting = [...shuffle(ids.filter((id) => !known.has(id)), random), ...waiting.filter((id) => kept.has(id))];
      shown.push(...waiting.splice(0, order.length - shown.length));
      return [...shown];
    },
    /** Tukar orang yang paling lama dipaparkan dengan orang yang paling lama menunggu. */
    next() {
      if (!waiting.length) return null;
      const spot = order[turn % order.length];
      turn += 1;
      waiting.push(shown[spot]);
      shown[spot] = waiting.shift();
      return { spot, id: shown[spot] };
    },
  };
}
