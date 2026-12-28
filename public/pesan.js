import { below } from './tree.js';

const join = (words) => words.join(', ').replace(/, ([^,]*)$/, ' dan $1');

/** Orang yang boleh diurus oleh penerima, dalam perkataan biasa. Peraturan sebenar ada di server. */
function relatives(people, me) {
  const hub = me.spouse ?? me.id;
  const partners = people.filter((p) => p.spouse === hub);
  const parents = me.spouse ? [me.id, ...(partners.length === 1 ? [hub] : [])] : [hub, ...partners.map((p) => p.id)];
  const married = me.spouse ? !me.divorced : partners.some((p) => !p.divorced);
  const children = people.filter((p) => parents.includes(p.parent));
  const inLaws = people.filter((p) => !p.divorced && children.some((c) => c.id === p.spouse));
  const family = new Set(children.flatMap((c) => [...below(people, c.id)]));
  const further = [...family].some((id) => people.find((p) => p.id === id)?.parent && !children.some((c) => c.id === id));
  return [married && 'pasangan', children.length && 'anak', inLaws.length && 'menantu', further && 'cucu'].filter(Boolean);
}

/** Mesej WhatsApp bersama PIN. Tanda * menjadikan huruf tebal di WhatsApp. */
export function pinMessage(people, me, pin) {
  const others = relatives(people, me);
  const isTop = !me.parent && !me.spouse;
  const add = me.spouse ? 'anak' : 'pasangan atau anak';
  const buttons = me.spouse ? '*+ Anak*' : '*+ Pasangan* atau *+ Anak*';
  return [
    `Assalamualaikum ${me.name},`,
    'Ini PIN anda untuk apps *Pokok Keluarga Masbah*.',
    '',
    `PIN anda: *${pin}*`,
    '',
    '*Cara masuk*',
    '1. Tekan link di bawah mesej ini.',
    '2. Masukkan PIN anda.',
    '',
    '*Apa yang anda boleh buat*',
    `✅ Ubah nama, gambar dan maklumat ${join(['diri sendiri', ...others])}.`,
    `✅ Tambah ${add} yang belum ada. Buka halaman anda, tekan ${buttons}.`,
    others.length && '✅ Beri PIN kepada mereka. Buka halaman orang itu dan tekan *Hantar*. Kalau belum ada PIN, tekan *Cipta PIN* dahulu.',
    !isTop && '👀 Keluarga orang lain, anda boleh tengok sahaja.',
    '',
    '🔒 PIN ini untuk anda seorang. Jangan kongsi dalam group.',
    '',
    'Link anda:',
  ]
    .filter((line) => typeof line === 'string')
    .join('\n');
}
