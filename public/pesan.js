import { below, siblings } from './tree.js';

/** Alamat pendek untuk semua link yang dikongsi. Ia membuka apps dan mengekalkan bahagian selepas #. */
export const APP_LINK = 'https://4dz.im/masbah';

/** Mesej pengenalan untuk group keluarga. Sesiapa boleh menghantarnya, jadi tiada nama penghantar. */
export const introMessage = `Assalamualaikum semua 🌳

Alhamdulillah, keluarga kita sekarang ada apps sendiri: *Pokok Keluarga Masbah*.

Dalam apps ni kita boleh:
👨‍👩‍👧‍👦 Tengok susur galur keluarga dari Masbah dan Asmaon sampai ke cucu cicit
📸 Tengok gambar ahli keluarga dan album
📝 Simpan nama, tahun lahir, no telefon dan alamat

*Macam mana nak guna?*
1. Setiap orang akan dapat link dan PIN sendiri melalui WhatsApp peribadi.
2. Tekan link dan masukkan PIN.
3. Semak maklumat anda, letak gambar yang cantik, dan tambah pasangan atau anak yang belum ada.

Anda boleh kemas kini keluarga sendiri sahaja. Keluarga lain boleh tengok.

🔒 PIN tu untuk anda seorang, jadi jangan kongsi dalam group ya.

Link apps: ${APP_LINK}

Jom sama-sama lengkapkan pokok keluarga kita, supaya anak cucu kenal saudara mara. Kalau ada nama yang salah atau tertinggal, beritahu admin apps ya ❤️`;

const join = (words) => words.join(', ').replace(/, ([^,]*)$/, ' dan $1');

/** Orang yang boleh diurus oleh penerima, dalam perkataan biasa. Peraturan sebenar ada di server. */
function relatives(people, me) {
  const hub = me.spouse ?? me.id;
  const partners = people.filter((p) => p.spouse === hub);
  const parents = me.spouse ? [me.id, ...(partners.length === 1 ? [hub] : [])] : [hub, ...partners.map((p) => p.id)];
  const married = me.spouse ? !me.divorced : partners.some((p) => !p.divorced);
  const gone = (id) => people.some((p) => p.id === id && p.id !== me.id && p.divorced);
  const children = people.filter((p) => parents.includes(p.parent) && !(p.outside && (gone(p.parent) || (me.spouse && p.parent !== me.id))));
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
    '2. Taip PIN anda.',
    '3. Tekan *Halaman saya* untuk isi nama, gambar dan no telefon anda.',
    'Jangan tekan *Masuk sebagai tetamu*, sebab tetamu hanya boleh tengok.',
    '',
    '*Apa yang anda boleh buat*',
    `✅ Ubah nama, gambar dan maklumat ${join(['diri sendiri', ...others])}.`,
    `✅ Tambah ${add} yang belum ada. Dalam *Halaman saya*, tekan ${buttons}.`,
    others.length && '✅ Beri PIN kepada mereka. Buka halaman orang itu dan tekan *Hantar*.',
    siblings(people, me.id).some((p) => !p.dead) &&
      '⭐ Anda sub-admin. Anda juga boleh hantar PIN kepada adik-beradik anda. Tekan *Ahli*, kemudian *Senarai PIN*.',
    !isTop && '👀 Keluarga orang lain, anda boleh tengok sahaja.',
    '',
    '🔒 PIN ini untuk anda seorang. Jangan kongsi dalam group.',
    '',
    'Link apps:',
  ]
    .filter((line) => typeof line === 'string')
    .join('\n');
}
