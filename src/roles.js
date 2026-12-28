/**
 * Tiga PIN kongsi. Untuk ubah siapa boleh buat apa, tukar senarai `can` sahaja.
 * Semua level boleh tengok; senarai kosong bermaksud tengok sahaja.
 * Link yang dihantar admin atau anak-anak membenarkan penerima ubah nama, gambar, no telefon,
 * alamat dan nota pada satu halaman itu sahaja, walaupun dengan PIN ahli.
 *
 * - add: tambah ahli, dan buang ahli yang dia sendiri tambah
 * - edit: ubah hubungan dan tahun lahir
 * - rename: ubah nama, no telefon, alamat dan nota
 * - portrait: tukar gambar ahli
 * - album: tambah gambar album; admin sahaja, supaya ruang simpanan tidak cepat penuh
 * - announce: tulis, ubah dan buang pengumuman
 * - deleteAny: buang mana-mana ahli atau gambar
 */
export const ROLES = {
  admin: { secret: 'ADMIN_PIN', can: ['add', 'edit', 'rename', 'portrait', 'album', 'announce', 'deleteAny'] },
  anak: { secret: 'ANAK_PIN', can: ['add', 'edit', 'rename', 'portrait'] },
  ahli: { secret: 'AHLI_PIN', can: [] },
};

/**
 * PIN peribadi seorang ahli. Kebenarannya hanya terpakai pada dirinya, pasangannya dan
 * keturunannya; had itu disemak dalam `branch` di people.js.
 */
export const PERSONAL = 'waris';
export const PERSONAL_CAN = ['add', 'edit', 'rename', 'portrait'];

/** Tetamu masuk tanpa PIN. Dia hanya tengok, dan server tidak menghantar maklumat hubungan kepadanya. */
export const GUEST = 'tetamu';

export const isRole = (role) => Object.hasOwn(ROLES, role);

/** Setiap PIN mesti 6 digit dan berlainan. */
export function pinsReady(env) {
  const pins = Object.values(ROLES).map(({ secret }) => env[secret]);
  return pins.every((pin) => /^\d{6}$/.test(pin ?? '')) && new Set(pins).size === pins.length;
}
