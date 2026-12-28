import { esc, hero, icon, initials, nextFace, photoUrl } from './art.js';
import { glaze } from './glass.js';
import { forget, register, status, turnOff, turnOn } from './notifikasi.js';
import { APP_LINK, introMessage, pinMessage } from './pesan.js';
import { cropper, shrink } from './photo.js';
import { hasFamily, levelsAbove, pathTo, topOfTree, unions } from './keluarga.js';
import { below, CENTRE, family, firstChildren, founders, layout, parentsOf, routeTo, ROW } from './tree.js';
import { watchVersion } from './versi.js';

// PIN kongsi 6 digit, PIN peribadi 8 digit.
const SHARED_PIN = 6;
const PIN_LENGTH = 8;
const EMPTY = { role: null, can: [], me: null, people: [], album: [], notices: [], pushKey: null };
const LEVELS = { admin: 'Admin', anak: 'Anak-anak', ahli: 'Ahli keluarga (tengok sahaja)', tetamu: 'Tetamu (tengok sahaja)' };
const $ = (selector) => document.querySelector(selector);
const view = $('#view');
const nav = $('#nav');
const sheet = $('#sheet');
const photoBox = $('#photo');

const app = {
  open: false,
  tab: 'utama',
  data: EMPTY,
  // null bermaksud muat skrin.
  zoom: null,
  query: '',
  pin: '',
  message: '',
  busy: false,
  // Butang tetamu ditekan sejak apps dibuka.
  guest: false,
  form: null,
  // Lukis semula helaian yang menunjukkan PIN selepas PIN dicipta atau ditukar.
  redraw: null,
  installPrompt: null,
  // Keluarga yang sedang dibuka, dari tahap paling atas. Kosong bermaksud keluarga generasi pertama.
  path: [],
  // Orang yang garisannya dari puncak pokok sedang ditunjukkan.
  pick: null,
  // Seluruh pokok dipaparkan, bukan satu keluarga.
  whole: false,
  // Orang yang laluannya menyala dalam pokok penuh.
  lit: null,
  // Pokok sedang memenuhi skrin.
  full: false,
  // Tawaran memasang keluar sekali sahaja setiap kali apps dibuka.
  offered: false,
  // Phone ini didaftarkan untuk notifikasi sekali sahaja bagi setiap sesi.
  registered: false,
  // Kunci link yang pernah dibuka di phone ini: { idAhli: kunci }.
  keys: loadKeys(),
};

function loadKeys() {
  try {
    return JSON.parse(localStorage.getItem('kunci-link')) ?? {};
  } catch {
    return {};
  }
}

function saveKeys(keys) {
  app.keys = keys;
  try {
    localStorage.setItem('kunci-link', JSON.stringify(keys));
  } catch {
    // Tanpa storan, link perlu dibuka semula pada lawatan seterusnya.
  }
}

/* ---------- Server ---------- */

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function api(method, path, body, key) {
  const isBlob = body instanceof Blob;
  const headers = {};
  if (body && !isBlob) headers['Content-Type'] = 'application/json';
  if (key) headers['X-Link-Key'] = key;
  let response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers,
      body: body && !isBlob ? JSON.stringify(body) : body,
    });
  } catch {
    throw new ApiError('Tiada sambungan internet. Cuba lagi.', 0);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error ?? 'Ada masalah. Cuba lagi.', response.status);
  return data;
}

async function refresh() {
  try {
    app.data = { ...EMPTY, ...(await api('GET', 'state')) };
    app.open = true;
    // Setiap kali apps dibuka, tetamu melihat skrin PIN semula. Ahli yang tertekan butang tetamu
    // tidak terperangkap apabila dia membuka link bersama PIN sendiri.
    if (isGuest() && (!app.guest || linked())) {
      app.open = false;
      lock();
    }
    app.message = '';
  } catch (error) {
    if (error.status === 401) lock();
    else if (app.open) toast(error.message);
    else app.message = error.message;
  }
  render();
  followLink();
  if (app.open && !app.registered && status() === 'hidup') {
    app.registered = true;
    register(api, app.data.pushKey).catch(console.error);
  }
}

function lock() {
  leaveFull();
  leaveTree();
  app.registered = false;
  if (app.open) app.message = 'Masukkan PIN semula.';
  app.open = false;
  app.pin = '';
  app.data = EMPTY;
  linkKeys.clear();
  photoBox.close();
  closeSheet();
}

/** Tunjuk ralat; jika sesi tamat, kembali ke skrin PIN. */
function report(error) {
  if (error.status === 401) {
    lock();
    render();
  } else {
    if (!(error instanceof ApiError)) console.error(error);
    toast(error instanceof ApiError ? error.message : 'Ada masalah. Cuba lagi.');
  }
}

/* ---------- Paparan ---------- */

const isGuest = () => app.data.role === 'tetamu';
const can = (permission) => app.data.can.includes(permission);
const person = (id) => app.data.people.find((p) => p.id === id);
const avatar = (src, name) =>
  src
    ? `<img class="avatar" src="${esc(src)}" alt="">`
    : `<span class="avatar" aria-hidden="true">${esc(initials(name) || '?')}</span>`;
const face = (p) => `<span class="face${p.dead ? ' late' : ''}${p.developer ? ' dev' : ''}">${avatar(p.photo && photoUrl(p.photo), p.name)}</span>`;

/** Contoh: "1930 hingga 2010", "Lahir 1960", "Meninggal 2010". */
function years(p) {
  if (p.born && p.died) return `${p.born} hingga ${p.died}`;
  return [p.born && `Lahir ${p.born}`, p.dead && `Meninggal${p.died ? ` ${p.died}` : ''}`].filter(Boolean).join(', ');
}
const summary = (p) => [relation(p), years(p)].filter(Boolean).join('. ');

const devMark = (p) => (p?.developer ? '<i class="dev-tanda">Developer</i>' : '');

/** Lencana kecil bawah gambar dalam pokok. */
const badges = (p) =>
  [p.dead && 'Arwah', p.spouse && p.divorced && 'Bercerai'].filter(Boolean).map((text) => `<i>${text}</i>`).join('') + devMark(p);

const isFounder = (p) => founders(app.data.people).some((q) => q.id === p.id);

function relation(p) {
  if (person(p.spouse)) return `${p.divorced ? 'Bekas pasangan' : 'Pasangan'} ${person(p.spouse).name}`;
  const parents = parentsOf(app.data.people, p);
  if (p.outside && parents.length) return `Anak ${parents[0].name} (perkahwinan lama)`;
  if (parents.length) return `Anak ${parents.map((q) => q.name).join(' dan ')}`;
  return isFounder(p) ? 'Generasi pertama' : 'Belum disambung dalam pokok';
}

const row = (p) => `<button class="row" data-person="${esc(p.id)}">${face(p)}<span><b>${esc(p.name)}</b> ${devMark(p)}<br>
<span class="soft">${esc(summary(p))}</span></span></button>`;

const matches = () => {
  const found = app.data.people.filter((p) => p.name.toLowerCase().includes(app.query.toLowerCase()));
  return found.map(row).join('') || '<p>Tiada nama yang sepadan.</p>';
};

/**
 * Setiap perkahwinan mempunyai warna garisan sendiri, dan garisan putus-putus jika bercerai.
 * Garisan dikumpulkan mengikut generasi supaya pokok boleh tumbuh dari atas ke bawah.
 */
function drawLines(lines) {
  const groups = new Map();
  for (const [a, b, c, d, tone, ended, outside] of lines) {
    const level = Math.floor(Math.min(b, d) / ROW);
    const couple = Math.max(b, d) <= level * ROW + CENTRE;
    const key = `${couple ? 'ikat' : 'turun'} ${outside ? 'lama' : `tone-${tone % 5}`}${ended ? ' ended' : ''}" style="--tahap:${level}`;
    groups.set(key, `${groups.get(key) ?? ''}M${a} ${b}L${c} ${d}`);
  }
  return [...groups].map(([key, d]) => `<path class="${key}" d="${d}"/>`).join('');
}

/** Kecilkan huruf jika satu perkataan terlalu panjang untuk sebaris. */
function labelSize(name, size = 13) {
  const longest = Math.max(...name.split(' ').map((word) => word.length));
  return longest > 10 ? ` style="font-size:${Math.max(8, (size * 10) / longest).toFixed(1)}px"` : '';
}

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// iPad memperkenalkan dirinya sebagai Mac, jadi kenal pasti melalui skrin sentuhnya.
const onApple = () =>
  /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const APPLE_STEPS = 'Tekan butang Kongsi (Share) di pelayar, kemudian “Add to Home Screen”. Jika butang itu tak nampak, tekan ⋯ dahulu.';

function installCard() {
  if (standalone()) return '';
  if (app.installPrompt) {
    return `<div class="card"><h3>Letak di skrin phone</h3>
<button class="btn wide" data-do="install" style="margin-top:12px">Pasang apps</button></div>`;
  }
  if (onApple()) {
    return `<div class="card"><h3>Letak di skrin phone</h3>
<p class="soft" style="margin-top:6px">${APPLE_STEPS} Di iPhone, notifikasi pengumuman hanya ada dalam apps yang sudah dipasang.</p></div>`;
  }
  return '';
}

const SNOOZE = 'pasang-nanti';
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

function snoozed() {
  try {
    return Date.now() - Number(localStorage.getItem(SNOOZE)) < SNOOZE_MS;
  } catch {
    return false;
  }
}

function snooze() {
  try {
    localStorage.setItem(SNOOZE, Date.now());
  } catch {
    // Tanpa storan, tawaran keluar semula pada lawatan seterusnya.
  }
}

let offerTimer;

/** Tawarkan pemasangan di Utama, selepas animasi skrin selesai dan tiada helaian lain terbuka. */
function offerInstall() {
  clearTimeout(offerTimer);
  offerTimer = setTimeout(() => {
    if (app.offered || !onHome() || photoBox.open || !$('#baru').hidden) return;
    if (standalone() || snoozed() || !(app.installPrompt || onApple())) return;
    app.offered = true;
    snooze();
    openSheet(`<div class="portrait"><img class="logo" src="/icons/icon-192.png" alt=""><h2 id="sheet-title">Pasang apps ini</h2></div>
<p style="margin-top:14px">Buka terus dari skrin phone, tak perlu cari link lagi.</p>
${app.installPrompt ? '' : `<p style="margin-top:10px">${APPLE_STEPS}</p>`}
<p class="soft" style="margin-top:10px">Kalau apps minta PIN selepas dipasang, masukkan PIN yang sama.</p>
<div class="actions"><button class="btn light" data-do="close">${app.installPrompt ? 'Nanti' : 'Tutup'}</button>${app.installPrompt ? '<button class="btn" data-do="install">Pasang</button>' : ''}</div>`);
  }, 2000);
}

/* ---------- Pengumuman ---------- */

const NOTICES_HOME = 2;
const dateOf = (time) => new Date(time).toLocaleDateString('ms-MY', { day: 'numeric', month: 'long', year: 'numeric' });

/** Alamat web dalam mesej boleh ditekan, contohnya lokasi kenduri. Teks sudah selamat sebelum link dicari. */
const withLinks = (text) =>
  esc(text).replace(/https?:\/\/(?:(?!&#(?:34|39|60|62);)\S)*[^\s.,;:!?)]/g, (url) => `<a href="${url}" target="_blank" rel="noopener">${url}</a>`);

const noticeItem = (n) => `<article class="notice"><b>${esc(n.title)}</b>
${n.text ? `<p>${withLinks(n.text)}</p>` : ''}
<div class="row"><span class="soft">${dateOf(n.created)}${can('announce') && n.guests ? ', tetamu boleh baca' : ''}</span>
${can('announce') ? `<button class="btn light" data-do="edit-notice" data-id="${esc(n.id)}">Ubah</button>` : ''}</div></article>`;

function noticeCard() {
  const { notices } = app.data;
  if (!notices.length && !can('announce')) return '';
  return `<div class="card" id="pengumuman"><h3>Pengumuman</h3>
${notices.slice(0, NOTICES_HOME).map(noticeItem).join('') || '<p class="soft" style="margin-top:6px">Tulis berita keluarga di sini, contohnya kenduri atau raya.</p>'}
${notices.length > NOTICES_HOME ? `<button class="btn light wide" data-do="all-notices" style="margin-top:12px">Semua pengumuman (${notices.length})</button>` : ''}
${can('announce') ? '<button class="btn wide" data-do="edit-notice" style="margin-top:12px">Tulis pengumuman</button>' : ''}</div>`;
}

/** Di Utama, butang ini hanya keluar sehingga orang itu menjawab. Selepas itu ia ada di Ahli. */
const askCard = () =>
  status() === 'tanya'
    ? `<div class="card"><h3>Notifikasi pengumuman</h3>
<p class="soft" style="margin-top:6px">Dapat tahu berita keluarga walaupun apps ditutup.</p>
<button class="btn wide" data-do="notify-on" style="margin-top:12px">Benarkan notifikasi</button></div>`
    : '';

function notifyCard() {
  const now = status();
  if (now === 'tiada') return '';
  const text = {
    tanya: 'Dapat tahu berita keluarga walaupun apps ditutup.',
    mati: 'Dimatikan di phone ini.',
    hidup: 'Hidup di phone ini.',
    disekat:
      'Disekat di phone ini. Tekan lama ikon apps, pilih Maklumat apps (App info), Notifikasi, kemudian benarkan. Dalam pelayar, tekan ikon di sebelah alamat web, kemudian Kebenaran.',
  }[now];
  const button = { tanya: ['on', 'Benarkan notifikasi'], mati: ['on', 'Hidupkan notifikasi'], hidup: ['off', 'Matikan notifikasi'] }[now];
  return `<div class="card"><h3>Notifikasi pengumuman</h3><p class="soft" style="margin-top:6px">${text}</p>
${button ? `<button class="btn ${button[0] === 'on' ? '' : 'light'} wide" data-do="notify-${button[0]}" style="margin-top:12px">${button[1]}</button>` : ''}</div>`;
}

async function notify(button, on) {
  button.disabled = true;
  try {
    if (!on) await turnOff(api);
    else if (!(await turnOn(api, app.data.pushKey))) {
      toast(status() === 'disekat' ? 'Notifikasi disekat. Cara membukanya ada di halaman Ahli.' : 'Notifikasi belum dibenarkan.');
      return render();
    }
    app.registered = on;
    render();
    toast(on ? 'Notifikasi sudah hidup' : 'Notifikasi dimatikan');
  } catch (error) {
    render();
    if (error instanceof ApiError) report(error);
    else {
      console.error(error);
      toast('Notifikasi tak dapat dihidupkan di phone ini. Cuba lagi nanti.');
    }
  }
}

function openNotices() {
  openSheet(`<h2 id="sheet-title">Pengumuman</h2>${app.data.notices.map(noticeItem).join('')}
<div class="actions"><button class="btn light" data-do="close">Tutup</button></div>`);
}

function openNoticeForm({ dataset }) {
  const n = app.data.notices.find((item) => item.id === dataset.id);
  openSheet(`<form id="notice-form" data-id="${esc(n?.id)}"><h2 id="sheet-title">${n ? 'Ubah pengumuman' : 'Tulis pengumuman'}</h2>
<label for="notice-title">Tajuk<input id="notice-title" required maxlength="80" autocomplete="off" value="${esc(n?.title)}"></label>
<label for="notice-text">Mesej (tak wajib)<textarea id="notice-text" rows="5" maxlength="1000">${esc(n?.text)}</textarea></label>
<label for="notice-guests">Siapa boleh baca<select id="notice-guests">${option('', 'Ahli yang ada PIN sahaja', !n?.guests)}${option('1', 'Semua, termasuk tetamu', n?.guests)}</select></label>
<div class="actions"><button type="button" class="btn light" data-do="close">Batal</button><button class="btn">${n ? 'Simpan' : 'Umumkan'}</button></div>
${n ? `<button type="button" class="quiet" data-do="delete-notice" data-id="${esc(n.id)}">Buang pengumuman ini</button>` : ''}</form>`);
  sheet.scrollTop = 0;
}

async function saveNotice(form) {
  const { id } = form.dataset;
  const save = form.querySelector('.actions .btn:last-child');
  save.disabled = true;
  try {
    const result = await api(id ? 'PUT' : 'POST', id ? `notices/${id}` : 'notices', {
      title: $('#notice-title').value,
      text: $('#notice-text').value,
      guests: Boolean($('#notice-guests').value),
    });
    let { sent = 0, more } = result;
    while (more) {
      const next = await api('POST', `notices/${result.id}/send`);
      sent += next.sent;
      more = next.more;
    }
    closeSheet();
    await refresh();
    toast(id ? 'Pengumuman disimpan' : `Pengumuman sudah keluar di Utama${sent ? `, dan notifikasi dihantar ke ${sent} phone` : ''}`);
  } catch (error) {
    save.disabled = false;
    report(error);
  }
}

/** Bentuk sebenar pokok keluarga dalam saiz kecil; setiap generasi muncul dan berkelip berturut-turut. */
function treeCard() {
  const { width, nodes, lines } = layout(app.data.people);
  const levelOf = (y) => Math.floor(y / ROW);
  const levels = Math.max(...nodes.map((n) => levelOf(n.y))) + 1;
  const dots = Array.from({ length: levels }, (_, level) => {
    const row = nodes.filter((n) => levelOf(n.y) === level);
    return `<g class="titik" style="--tahap:${level}">${row.map((n) => `<circle cx="${n.x}" cy="${n.y + CENTRE}" r="36"/>`).join('')}</g>`;
  });
  return `<button class="jemput" data-tab="pokok"><svg viewBox="0 0 ${width} ${(levels - 1) * ROW + CENTRE * 2 + 12}" aria-hidden="true">${drawLines(lines)}${dots.join('')}</svg>
<span class="kira"><b>${app.data.people.length}</b> ahli <b>${levels}</b> generasi</span>
<span class="buka">Tengok pokok keluarga <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span></button>`;
}

function myCard() {
  const me = person(app.data.me);
  return me
    ? `<div class="card list"><button class="row" data-person="${esc(me.id)}">${face(me)}<span><b>Halaman saya</b><br>
<span class="soft">Tengok dan kemas kini maklumat anda</span></span></button></div>`
    : '';
}

/* ---------- Pokok ikut keluarga ---------- */

// Tiga sebaris supaya gambar dan nama kekal besar walaupun adik-beradik ramai.
const PER_ROW = 3;

/** Orang di hujung garisan jingga: yang ditekan, atau orang yang keluarganya sedang dibuka. */
const litPerson = () => app.pick ?? app.path.at(-1);

/**
 * Seorang dalam paparan keluarga. `action` ialah nama data pada butang: `family` membuka keluarga
 * `target`, `pick` menunjukkan garisan sampai kepada orang itu, dan `person` membuka halamannya.
 */
const someone = (p, { level, action, target = p.id, hub = false, tag = '' }) =>
  `<button class="orang${litPerson() === p.id ? ' pilih' : ''}" data-id="${esc(p.id)}" data-${action}="${esc(target)}"${hub ? ' data-hub' : ''} style="--tahap:${level}">${face(p)}<span class="badges">${badges(p)}</span>
<b${labelSize(p.name, 14)}>${esc(p.name)}</b>${tag}</button>`;

function child(p, level, alone) {
  const { people } = app.data;
  if (!hasFamily(people, p.id)) return someone(p, { level, action: alone ? 'person' : 'pick' });
  return someone(p, { level, action: 'family', tag: `<span class="ramai">${below(people, p.id).size} orang</span>` });
}

const couple = (parents, hub, how) =>
  `<div class="ibubapa">${parents.map((p) => someone(p, { level: 0, ...how, hub: p === hub })).join('')}</div>`;

/** Ciri garisan sesuatu perkahwinan, dibaca oleh drawFamily. */
const stage = ({ tone, ended, outside }, name) =>
  `class="tahap ${name}" data-tone="${tone % 5}"${ended ? ' data-ended' : ''}${outside ? ' data-lama' : ''}`;

/** Pasangan di atas keluarga yang dibuka. Adik-beradik orang seterusnya dilipat menjadi satu tanda. */
const levelAbove = (level) => `<div ${stage(level, 'kecil')}>${couple(level.parents, level.hub, { action: 'family', target: level.hub.id })}
<div class="sambung">${level.siblings ? `<button class="lipat" data-family="${esc(level.hub.id)}">+${level.siblings} adik-beradik</button>` : ''}</div></div>`;

/** Satu perkahwinan: ibu bapa di atas, dan anak-anak di bawah satu garisan yang sama. */
function unionCard(union, hub, above) {
  const { parents, children, tone, outside } = union;
  const rows = [];
  for (let i = 0; i < children.length; i += PER_ROW) rows.push(children.slice(i, i + PER_ROW));
  const title = outside
    ? `Anak ${parents.at(-1).name} dari perkahwinan lama`
    : parents.length === 1 && tone > 0 ? 'Ibu atau bapa belum pasti' : '';
  return `<section class="card keluarga"><svg class="garis" aria-hidden="true"></svg>${above.map(levelAbove).join('')}
<div ${stage(union, 'terbuka')}>${couple(parents, hub, { action: app.path.length ? 'pick' : 'person' })}
${title ? `<p class="soft">${esc(title)}</p>` : ''}${rows.length ? `<div class="anak${rows.length > 1 ? ' banyak' : ''}">${rows.map((row, i) => `<div class="baris">${row.map((p) => child(p, 1 + i * 0.4)).join('')}</div>`).join('')}</div>` : ''}</div></section>`;
}

/** Orang yang keluarganya sedang dibuka, atau ketua pokok pada paparan pertama. */
const openedHub = () => person(app.path.at(-1)) ?? topOfTree(app.data.people);

/** Bar orang yang laluannya menyala, dengan butang ke halamannya. */
const pickedBar = (p) => `<div class="card" id="pilihan">${face(p)}<span><b>${esc(p.name)}</b><br><span class="soft">${esc(relation(p))}</span></span><button class="btn" data-person="${esc(p.id)}">Maklumat</button></div>`;

function familyView() {
  const { people, me } = app.data;
  const hub = openedHub();
  const top = topOfTree(people);
  const atTop = hub === top;
  const picked = person(litPerson());
  const list = unions(people, hub);
  if (!list.length) list.push({ parents: [hub], children: [], tone: 0 });
  const first = founders(people);
  const above = levelsAbove(people, hub);
  for (const { parents } of [...above, ...list]) if (parents[0] === top) parents.sort((a, b) => first.indexOf(a) - first.indexOf(b));
  // Perkahwinan orang yang dipilih diletakkan paling atas supaya garisannya bersambung dari puncak.
  const isChild = list.some((u) => u.children.includes(picked));
  const has = (u) => u.children.includes(picked) || u.parents.includes(picked);
  list.sort((a, b) => has(b) - has(a));
  const loose = atTop ? people.filter((p) => p !== hub && !person(p.parent) && !person(p.spouse)) : [];
  return `<div class="kepala"><h2>${atTop ? 'Pokok keluarga' : `Keluarga ${esc(hub.name)}`}</h2></div>
${atTop ? `<p class="soft">${people.length} orang. Tekan gambar untuk buka keluarganya.</p>` : ''}
<div class="zoom">${atTop && !picked ? '' : '<button class="btn" data-do="back"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Kembali</button>'}
${me ? '<button class="btn light" data-do="find-me">Cari saya</button>' : ''}
<button class="btn light" data-do="whole">Pokok penuh</button></div>
<div id="keluarga" class="${picked ? 'ada-bar' : ''}${isChild ? ' ada-pilihan' : ''}"${atTop ? ' data-puncak' : ''}>${list.map((union, i) => unionCard(union, hub, i ? [] : above)).join('')}
${loose.length ? `<section class="card keluarga"><p class="soft">Belum disambung dalam pokok</p><div class="lepas">${loose.map((p) => child(p, 1, true)).join('')}</div></section>` : ''}</div>
${picked ? pickedBar(picked) : ''}`;
}

/** Tempat gambar seseorang dalam kadnya. Animasi tidak mengubah kedudukan offset. */
function spotOf(node, card) {
  const avatar = node.querySelector('.avatar');
  let [x, y] = [avatar.offsetWidth / 2, avatar.offsetHeight / 2];
  for (let e = avatar; e && e !== card; e = e.offsetParent) [x, y] = [x + e.offsetLeft, y + e.offsetTop];
  return { x, y, r: avatar.offsetHeight / 2 };
}

const RAIL = 9;
const GAP = 13;

/**
 * Lukis garisan setiap kad mengikut kedudukan sebenar gambar, dan garisan jingga dari puncak pokok
 * sampai kepada orang yang dipilih. Ia bermula daripada kedua-dua generasi pertama, kemudian
 * mengikut keturunan mereka sahaja dan bukan menantu. `still`: lukisan semula, jadi animasinya tidak diulang.
 */
function drawFamily(still = false) {
  // Generasi pertama berada di atas sekali dalam kad yang ada tahap di bawahnya, atau pada skrin pertama.
  const atTop = 'puncak' in ($('#keluarga')?.dataset ?? {});
  for (const card of document.querySelectorAll('#keluarga .keluarga')) {
    const svg = card.querySelector('.garis');
    if (!svg) continue;
    svg.classList.toggle('tenang', still);
    const paths = [];
    const route = [];
    let partner = '';
    const stages = [...card.querySelectorAll('.tahap')];
    const heightOf = (e) => {
      let y = 0;
      for (let at = e; at && at !== card; at = at.offsetParent) y += at.offsetTop;
      return y;
    };
    stages.forEach((element, i) => {
      const { tone, ended, lama } = element.dataset;
      const parents = [...element.querySelectorAll('.ibubapa .orang')];
      const spots = parents.map((node) => spotOf(node, card));
      const hub = spots[parents.findIndex((node) => 'hub' in node.dataset)];
      const [a, b] = spots;
      const next = stages[i + 1];
      const children = next ? [next.querySelector('[data-hub]')] : [...element.querySelectorAll('.anak .orang')];
      if (b) paths.push([`M${a.x} ${a.y}H${b.x}`, `tone-${tone}${ended === undefined ? '' : ' ended'}`]);
      const chosen = next ? children[0] : element.querySelector('.orang.pilih');
      if (chosen && parents.includes(chosen)) route.push(hub, spotOf(chosen, card));
      if (!children.length) return;

      // Titik mula: tengah pasangan, bawah nama ibu atau bapa tunggal, atau sisi menantu untuk perkahwinan lama.
      const box = element.querySelector('.ibubapa');
      const side = b && lama !== undefined ? b.x + parents[1].offsetWidth / 2 + 3 : null;
      const x = side ?? (b ? (a.x + b.x) / 2 : a.x);
      const start = side ? [b, { x, y: b.y }] : b ? [{ x, y: a.y }] : [{ x, y: heightOf(box) + box.offsetHeight }];
      const kids = children.map((node) => ({ node, ...spotOf(node, card) }));
      const levelOf = (k) => k.y - k.r - GAP;
      const rows = [...new Set(kids.map(levelOf))];
      const many = rows.length > 1;
      const fold = element.querySelector('.lipat');
      const style = lama === undefined ? `tone-${tone}` : 'lama';
      const draw = (points) => points.map((p, j) => `${j ? 'L' : 'M'}${p.x} ${p.y}`).join('');
      let d = draw([...start, { x, y: rows[0] }]);
      for (const y of rows) {
        const xs = kids.filter((k) => levelOf(k) === y).map((k) => k.x);
        const ends = [...xs, ...(y === rows[0] ? [x] : []), ...(many ? [RAIL] : []), ...(fold ? [fold.offsetLeft + fold.offsetParent.offsetLeft] : [])];
        d += `M${Math.min(...ends)} ${y}H${Math.max(...ends)}`;
      }
      if (many) d += `M${RAIL} ${rows[0]}V${rows.at(-1)}`;
      for (const k of kids) d += `M${k.x} ${levelOf(k)}V${k.y - k.r}`;
      paths.push([d, style]);

      const goal = kids.find((k) => k.node === chosen);
      if (!goal) return;
      if (i === 0 && (next || atTop) && b && !side) partner = `M${hub === a ? b.x : a.x} ${a.y}H${x}`;
      const down = levelOf(goal);
      const turn = down === rows[0] ? [] : [{ x: RAIL, y: rows[0] }, { x: RAIL, y: down }];
      // Ibu atau bapa tunggal: garisan bersambung semula di bawah namanya, bukan melintasi nama itu.
      const from = b ? [hub, ...start] : [{ ...start[0], jump: true }];
      route.push(...from, { x, y: rows[0] }, ...turn, { x: goal.x, y: down }, { x: goal.x, y: goal.y });
    });
    const line = route.map((p, i) => `${i && !p.jump ? 'L' : 'M'}${p.x} ${p.y}`).join('');
    const shown = card.querySelector('.orang.pilih') && line;
    svg.innerHTML = paths.map(([d, style]) => `<path class="${style}" d="${d}"/>`).join('') + (shown ? `${partner && `<path class="laluan punca" pathLength="1" d="${partner}"/>`}<path class="laluan" pathLength="1" d="${line}"/>` : '');
  }
}

/** Laluan jingga dalam pokok penuh. */
const wholeRoute = (nodes, fresh = '') =>
  routeTo(app.data.people, nodes, app.lit)
    .map((points, i) => `<path class="laluan${i ? ' punca' : ''}${fresh}" pathLength="1" d="M${points.map((p) => p.join(' ')).join('L')}"/>`)
    .join('');

/** Nyalakan laluan sampai kepada seseorang dalam pokok penuh. */
function lightWhole(id) {
  app.lit = id;
  for (const old of document.querySelectorAll('#tree .laluan')) old.remove();
  $('#tree svg').insertAdjacentHTML('beforeend', wholeRoute(layout(app.data.people).nodes, ' baru'));
  for (const node of document.querySelectorAll('#tree .node')) node.classList.toggle('pilih', node.dataset.id === id);
  $('#pilihan')?.remove();
  $('#tree').insertAdjacentHTML('afterend', pickedBar(person(id)));
  sizeTree();
  glaze();
}

function findInWhole(id) {
  lightWhole(id);
  zoomTo(id);
}

/** Seluruh pokok dalam satu gambar, dengan zum dan skrin penuh. */
function wholeTree() {
  const { people } = app.data;
  const { width, height, nodes, lines } = layout(people);
  return `<div class="kepala"><h2>Pokok keluarga</h2><button class="btn light" data-do="full"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>Skrin penuh</button></div><p class="soft">Cubit untuk zum, leret untuk bergerak. Tekan gambar untuk nampak laluannya.</p>
<div id="pentas"><div class="zoom"><button class="btn light" data-do="back">Ikut keluarga</button>
<button class="btn light" data-zoom="0.8" aria-label="Kecilkan">−</button>
<button class="btn light" data-zoom="1.25" aria-label="Besarkan">+</button>
<button class="btn light" data-zoom="fit">Muat skrin</button>
${app.data.me ? '<button class="btn light" data-do="find-me">Cari saya</button>' : ''}
<button class="btn" data-do="leave-full">Keluar</button></div>
<div class="card tree" id="tree" data-width="${width}" data-height="${height}"><div>
<div class="canvas" style="width:${width}px;height:${height}px">
<svg width="${width}" height="${height}" aria-hidden="true">${drawLines(lines)}${wholeRoute(nodes)}</svg>
${nodes.map((n) => `<button class="node${app.lit === n.person.id ? ' pilih' : ''}" data-id="${esc(n.person.id)}" data-pick="${esc(n.person.id)}" style="left:${n.x}px;top:${n.y}px;--tahap:${Math.floor(n.y / ROW)}">${face(n.person)}<span class="badges">${badges(n.person)}</span><span class="label"${labelSize(n.person.name)}>${esc(n.person.name)}</span></button>`).join('')}
</div></div></div>${person(app.lit) ? pickedBar(person(app.lit)) : ''}</div>`;
}

const screens = {
  utama() {
    const { people, notices } = app.data;
    const withPhoto = people.filter((p) => p.photo).length;
    const newest = [...people].sort((a, b) => b.created - a.created).slice(0, 3);
    const share = `<div class="card"><div class="row"><span class="accent">${icon('ahli')}</span>
<p>Sesiapa yang ada link boleh tengok sebagai tetamu. ${isGuest() ? 'Untuk ubah maklumat, masuk dengan PIN anda.' : app.data.me ? 'Hantar PIN kepada pasangan dan keturunan anda dari halaman mereka.' : can('rename') ? 'PIN ahli hanya boleh tengok.' : 'PIN anda untuk tengok, dan ubah halaman yang dihantar kepada anda sahaja.'}</p></div>
<button class="btn light wide" data-do="share" style="margin-top:12px">Kongsi apps</button>${isGuest() ? '<button class="btn wide" data-do="logout" style="margin-top:10px">Masuk dengan PIN</button>' : ''}</div>`;
    if (!people.length && !can('add')) {
      return `${hero()}<div class="card"><h3>Pokok masih kosong</h3>
<p class="soft" style="margin-top:6px">Ahli keluarga akan keluar di sini selepas admin atau anak-anak tambah.</p></div>${share}${installCard()}`;
    }
    if (!people.length) {
      return `${hero()}<div class="card"><h3>Mula dari generasi pertama</h3>
<p class="soft" style="margin:6px 0 14px">Tambah datuk atau nenek dahulu, kemudian sambung anak-anak mereka.</p>
<button class="btn wide" data-do="add">Tambah ahli pertama</button></div>${share}${installCard()}`;
    }
    return `${hero(people)}
${notices.length ? noticeCard() : ''}${treeCard()}${myCard()}${notices.length ? '' : noticeCard()}${askCard()}
<div class="card"><div class="row" style="justify-content:space-between"><b class="accent">Gambar ahli</b>
<span class="soft">${withPhoto} daripada ${people.length} ada gambar</span></div>
<div class="segments" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i class="${i < Math.floor((withPhoto / people.length) * 10) ? 'on' : ''}"></i>`).join('')}</div></div>${share}${installCard()}
<div class="card"><h3>Baru masuk</h3><div class="list" style="margin-top:8px">${newest.map(row).join('')}</div></div>`;
  },

  pokok() {
    if (!app.data.people.length) return screens.utama();
    return app.whole ? wholeTree() : familyView();
  },

  album() {
    const { album } = app.data;
    const photos = album.length
      ? `<div class="album">${album.map((a, i) => `<button data-photo="${esc(a.id)}"><img src="${esc(photoUrl(a.id))}" alt="Gambar keluarga ${i + 1}" loading="lazy"></button>`).join('')}</div>`
      : `<div class="card"><h3>Belum ada gambar kenduri atau raya</h3>
${can('album') ? '<p class="soft" style="margin-top:6px">Tambah gambar ramai-ramai di sini.</p>' : ''}</div>`;
    if (!can('album')) return `<h2 style="margin-bottom:14px">Album</h2>${photos}`;
    return `<h2 style="margin-bottom:14px">Album</h2>${photos}
<label class="btn">${app.busy ? 'Sedang muat naik' : 'Tambah gambar'}<input id="album-file" type="file" accept="image/*" multiple ${app.busy ? 'disabled' : ''}></label>`;
  },

  ahli() {
    return `<h2>Ahli keluarga</h2>
<label for="search" style="margin-bottom:14px">Cari nama<input id="search" type="search" value="${esc(app.query)}"></label>
<div class="card list" id="results">${matches()}</div>
${pinCard()}${notifyCard()}<div class="card"><p style="text-align:center">Masuk sebagai <b>${esc(person(app.data.me)?.name ?? LEVELS[app.data.role] ?? '')}</b></p>
${app.data.me ? '<p class="soft" style="text-align:center;margin-top:4px">Anda boleh ubah halaman sendiri, pasangan dan keturunan anda. Halaman lain untuk tengok sahaja.</p>' : ''}
<button class="btn light wide" data-do="logout" style="margin-top:12px">${isGuest() ? 'Masuk dengan PIN' : 'Log keluar'}</button></div>`;
  },
};

const pinDots = () => `<div class="dots ${app.message && !app.pin ? 'salah' : ''}" role="img" aria-label="${app.pin.length} daripada ${PIN_LENGTH} digit">${Array.from({ length: PIN_LENGTH }, (_, i) => `<i class="${i < app.pin.length ? 'on' : ''} ${i === app.pin.length - 1 ? 'baru' : ''}"></i>`).join('')}</div>`;

const pinScreen = () => `${hero()}<div class="card pin"><h2>Masukkan PIN</h2>
<p class="soft" style="margin-top:6px">PIN 6 nombor? Tekan Masuk selepas taip.</p>
${pinDots()}
<p role="alert" class="accent">${esc(app.message)}</p>
<div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => `<button data-key="${n}">${n}</button>`).join('')}<button data-key="padam">Padam</button><button data-key="masuk" ${app.pin.length < SHARED_PIN ? 'disabled' : ''}>Masuk</button></div>
${linked() ? '' : '<button class="btn light guest" data-do="guest">Masuk sebagai tetamu</button>'}</div>`;

/**
 * Kemas kini titik, mesej dan butang Masuk sahaja. Melukis semula seluruh skrin akan mengulang
 * animasi masuk, dan menggantikan kekunci yang mungkin sedang ditekan.
 */
function drawPin() {
  $('.dots').outerHTML = pinDots();
  $('[data-key=masuk]').disabled = app.pin.length < SHARED_PIN;
  const message = $('.pin [role=alert]');
  if (message.textContent === app.message) return;
  message.textContent = app.message;
  glaze();
}

const TABS = [
  ['utama', 'Utama'],
  ['pokok', 'Pokok'],
  ['tambah', 'Tambah'],
  ['album', 'Album'],
  ['ahli', 'Ahli'],
];

let shown = null;
let settled;

/** Animasi masuk hanya apabila skrin bertukar, bukan setiap kali skrin dilukis semula. */
function animateScreen() {
  const order = app.open ? TABS.findIndex(([id]) => id === app.tab) : -1;
  if (order !== shown) {
    view.style.setProperty('--arah', order < (shown ?? -1) ? -1 : 1);
    document.documentElement.style.setProperty('--tab', Math.max(order, 0));
    view.classList.add('masuk');
    clearTimeout(settled);
    settled = setTimeout(() => view.classList.remove('masuk'), 1700);
    shown = order;
    if (app.tab === 'pokok') growTree();
  } else {
    view.classList.remove('masuk');
  }
}

let grown;

/** Pokok tumbuh dari pasangan paling atas, satu generasi demi satu. */
function growTree() {
  view.classList.add('tumbuh');
  clearTimeout(grown);
  const levels = Math.max(0, ...layout(app.data.people).nodes.map((n) => Math.floor(n.y / ROW)));
  grown = setTimeout(() => view.classList.remove('tumbuh'), 1600 + levels * 700);
}

function render() {
  animateScreen();
  const old = $('#tree');
  const scroll = old && [old.scrollLeft, old.scrollTop];
  nav.hidden = !app.open;
  const credit = !app.open || app.tab === 'utama' ? '<p class="credit">Developed by Adzim</p>' : '';
  view.innerHTML = (app.open ? screens[app.tab]() : pinScreen()) + credit;
  nav.innerHTML = TABS.map(([id, label]) =>
    id === 'tambah'
      ? can('add')
        ? `<button class="add" data-do="add"><b>${icon('tambah')}</b>Tambah</button>`
        : `<button class="add" data-do="find"><b>${icon('cari')}</b>Cari</button>`
      : `<button data-tab="${id}" ${app.tab === id ? 'aria-current="page"' : ''}>${icon(id)}${label}</button>`,
  ).join('');
  if (onHome()) offerInstall();
  drawFamily();
  sizeTree();
  if (scroll && $('#tree')) [$('#tree').scrollLeft, $('#tree').scrollTop] = scroll;
  glaze();
}

const onHome = () => app.open && app.tab === 'utama' && !sheet.open && !document.hidden;

// Gambar pada pokok di Utama bertukar satu demi satu, supaya semua orang dapat giliran.
setInterval(() => {
  if (onHome() && !view.classList.contains('masuk') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    nextFace(app.data.people, onHome).catch(console.error);
  }
}, 2500);

let toastTimer;
function toast(message) {
  const box = $('#toast');
  // Dialog berada di lapisan paling atas, jadi mesej mesti duduk di dalamnya.
  [photoBox, sheet].find((dialog) => dialog.open)?.append(box) ?? document.body.append(box);
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), 5000);
}

/** Mesej yang sudah mengandungi link dihantar tanpa `url`. */
async function shareLink(title, text, url, copied = 'Link disalin') {
  const message = url ? `${text}\n${url}` : text;
  try {
    if (navigator.share) await navigator.share(url ? { title, text, url } : { title, text });
    else {
      await navigator.clipboard.writeText(message);
      toast(copied);
    }
  } catch (error) {
    if (error.name !== 'AbortError') toast(`Salin link ini: ${url ?? APP_LINK}`);
  }
}

/* ---------- Link terus ke halaman seseorang ---------- */

const LINK = '#ahli-';
const linkTo = (id, key) => `${APP_LINK}/${LINK}${id}${key ? `.${key}` : ''}`;
const linked = () => (location.hash.startsWith(LINK) ? location.hash.slice(LINK.length).split('.') : null);

/** Admin dan anak-anak menghantar link berkunci; ahli hanya boleh kongsi link untuk tengok. */
const linkKeys = new Map();
function fetchKey(id) {
  if (app.data.me || !can('rename') || person(id)?.pin || person(id)?.hasPin) return Promise.resolve(null);
  if (!linkKeys.has(id)) {
    const job = api('GET', `people/${id}/link`).then(({ key }) => key);
    job.catch(() => linkKeys.delete(id));
    linkKeys.set(id, job);
  }
  return linkKeys.get(id);
}

async function sharePerson(id) {
  try {
    const key = await fetchKey(id);
    const text = key ? 'Kemas kini nama dan gambar di sini' : 'Halaman dalam pokok keluarga kita';
    await shareLink('Keluarga Masbah', text, linkTo(id, key));
  } catch (error) {
    report(error);
  }
}

/** Buka halaman orang dalam link, selepas PIN diterima. */
function followLink() {
  if (!linked() || !app.open) return;
  const [id, key] = linked();
  history.replaceState(null, '', location.pathname);
  // PIN peribadi sentiasa mula di Utama, walaupun dimasukkan melalui link lama.
  if (app.busy && app.data.me) return;
  const target = person(id);
  if (target && key) saveKeys({ ...app.keys, [id]: key });
  if (target) openPerson(target);
  else toast('Ahli dalam link ini sudah tiada dalam pokok.');
}

/* ---------- Borang ahli ---------- */

function openSheet(html) {
  document.body.append($('#toast'));
  sheet.innerHTML = `<button type="button" class="x" data-do="close" aria-label="Tutup"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>${html}`;
  if (!sheet.open) sheet.showModal();
}

function closeSheet() {
  if (sheet.open) sheet.close();
}

/** Link halaman hanya untuk keluarga sendiri. PIN kongsi menghantarnya selagi orang itu belum ada PIN. */
const canSendLink = (p) => p?.canEdit && p.pin === undefined && (app.data.me || !p.hasPin);

// Kunci link lama terpakai untuk halaman yang tidak dibuka oleh PIN itu sendiri.
const openPerson = (p) => (p.canEdit || (app.keys[p.id] && !isGuest()) ? openForm(p) : openCard(p));

/* ---------- PIN peribadi ---------- */

const spaced = (pin) => pin.replace(/^(\d{4})/, '$1 ');

/** `pin` hanya dihantar oleh server untuk orang yang berhak melihatnya. */
function pinButtons(p) {
  const id = esc(p.id);
  if (p.pin) {
    return `<b class="pin-code">${spaced(p.pin)}</b><button type="button" class="btn light" data-do="send-pin" data-id="${id}">Hantar</button>`;
  }
  if (p.dead) return '<span class="soft">Arwah</span>';
  return `<button type="button" class="btn light" data-do="create-pin" data-id="${id}">Cipta PIN</button>`;
}

function pinField(p) {
  if (p?.pin === undefined || (p.dead && !p.pin)) return '';
  return `<div class="pin-row"><span>${p.id === app.data.me ? 'PIN anda' : 'PIN dia'}</span>${pinButtons(p)}</div>`;
}

/** PIN di luar keluarga sendiri hanya sampai kepada sub-admin, untuk adik-beradiknya. */
const isSubAdmin = () => app.data.people.some((p) => p.pin !== undefined && !p.canEdit);

/** Suis di halaman anak generasi pertama, untuk admin sahaja. */
function subAdminField(p) {
  if (app.data.role !== 'admin' || !firstChildren(app.data.people).some((q) => q.id === p?.id)) return '';
  if (p.dead && !p.subadmin) return '';
  return `<div class="pin-row"><span>Sub-admin: <b>${p.subadmin ? 'Ya' : 'Tidak'}</b></span>
<button type="button" class="btn light" data-do="toggle-subadmin" data-id="${esc(p.id)}">${p.subadmin ? 'Buang' : 'Jadikan'}</button></div>
<p class="soft" style="margin-top:6px">Sub-admin boleh hantar PIN kepada adik-beradiknya, tapi tak boleh ubah halaman mereka.</p>`;
}

/** Suis tanda Developer, untuk admin sahaja. */
function developerField(p) {
  if (app.data.role !== 'admin' || !p) return '';
  return `<div class="pin-row"><span>Tanda Developer: <b>${p.developer ? 'Ya' : 'Tidak'}</b></span>
<button type="button" class="btn light" data-do="toggle-developer" data-id="${esc(p.id)}">${p.developer ? 'Buang' : 'Letak'}</button></div>`;
}

async function toggleDeveloper(button) {
  const p = person(button.dataset.id);
  button.disabled = true;
  try {
    await api('PUT', `people/${p.id}/developer`, { on: !p.developer });
    p.developer = p.developer ? 0 : 1;
    app.redraw?.();
    render();
    toast(p.developer ? `${p.name} ada tanda Developer` : `Tanda Developer ${p.name} dibuang`);
  } catch (error) {
    button.disabled = false;
    report(error);
  }
}

async function toggleSubadmin(button) {
  const p = person(button.dataset.id);
  button.disabled = true;
  try {
    await api('PUT', `people/${p.id}/subadmin`, { on: !p.subadmin });
    p.subadmin = p.subadmin ? 0 : 1;
    if (sheet.open) app.redraw?.();
    toast(p.subadmin ? `${p.name} jadi sub-admin` : `${p.name} bukan lagi sub-admin`);
  } catch (error) {
    button.disabled = false;
    report(error);
  }
}

function pinCard() {
  if (!app.data.people.some((p) => p.pin !== undefined)) return '';
  const closed = app.data.anakClosed;
  const shared =
    closed === undefined
      ? ''
      : `<p style="margin-top:16px">PIN kongsi anak-anak: <b>${closed ? 'Ditutup' : 'Masih aktif'}</b></p>
<p class="soft" style="margin-top:4px">${closed ? 'Semua orang guna PIN sendiri.' : 'PIN ini boleh ubah semua keluarga. Tutup selepas semua anak ada PIN sendiri.'}</p>
<button class="btn light wide" data-do="toggle-anak" style="margin-top:10px">${closed ? 'Buka semula' : 'Tutup PIN kongsi'}</button>`;
  return `<div class="card"><h3>PIN keluarga</h3>
<p class="soft" style="margin-top:4px">Setiap orang ada PIN sendiri, untuk urus halaman dia, pasangan dan keturunannya sahaja.${isSubAdmin() ? ' Anda juga boleh hantar PIN adik-beradik anda.' : ''}</p>
<button class="btn wide" data-do="pin-list" style="margin-top:12px">Senarai PIN</button>${shared}</div>`;
}

function openPins() {
  app.redraw = openPins;
  const { scrollTop } = sheet;
  const people = app.data.people.filter((p) => p.pin !== undefined && !(p.dead && !p.pin));
  const others = people.filter((p) => !p.canEdit);
  const groups = [
    [others.length ? 'Keluarga anda' : '', people.filter((p) => p.canEdit)],
    ['Adik-beradik anda', others],
  ];
  openSheet(`<h2 id="sheet-title">Senarai PIN</h2>
<p class="soft" style="margin-top:4px">Hantar kepada orangnya sahaja. Sesiapa yang ada PIN ini boleh mengubah halamannya.</p>
${groups.map(([title, list]) => (list.length ? `${title && `<h3 style="margin-top:18px">${title}</h3>`}<div class="pin-list">${list.map((p) => `<div class="pin-row"><span>${esc(p.name)}</span>${pinButtons(p)}</div>`).join('')}</div>` : '')).join('')}`);
  sheet.scrollTop = scrollTop;
}

async function savePin(button, replace) {
  const { id } = button.dataset;
  button.disabled = true;
  try {
    const { pin } = await api('POST', `people/${id}/pin`, { replace });
    const target = person(id);
    if (target) target.pin = pin;
    if (app.form?.id === id) app.form.pin = pin;
    if (sheet.open) app.redraw?.();
    toast(replace ? 'PIN ditukar. PIN lama tak boleh dipakai lagi.' : 'PIN dicipta. Tekan Hantar untuk beri kepada orangnya.');
  } catch (error) {
    button.disabled = false;
    report(error);
  }
}

function sendPin({ dataset }) {
  const p = person(dataset.id);
  shareLink(
    'Keluarga Masbah',
    pinMessage(app.data.people, p, spaced(p.pin)),
    APP_LINK,
    'Link dan PIN disalin',
  );
}

async function toggleAnak(button) {
  const closed = !app.data.anakClosed;
  if (closed && !sure(button, 'Tekan sekali lagi untuk tutup')) return;
  button.disabled = true;
  try {
    await api('PUT', 'settings/anak', { closed });
    await refresh();
    toast(closed ? 'PIN kongsi anak-anak ditutup' : 'PIN kongsi anak-anak dibuka semula');
  } catch (error) {
    button.disabled = false;
    report(error);
  }
}

/** Senarai pasangan seseorang, bersama status bercerai atau meninggal. */
function marriages(p) {
  if (p.spouse) return '';
  const describe = (q) => {
    const status = [q.divorced && 'bercerai', q.dead && 'meninggal'].filter(Boolean).join(', ');
    return esc(q.name + (status ? ` (${status})` : ''));
  };
  return family(app.data.people, p).partners.map(describe).join('<br>');
}

/** Halaman tengok sahaja. */
function openCard(p) {
  app.redraw = () => openCard(person(p.id));
  const phone = p.phone && `<a href="tel:${esc(p.phone.replace(/[^\d+]/g, ''))}">${esc(p.phone)}</a>`;
  const facts = [
    ['Tahun lahir', esc(p.born)],
    ['Meninggal dunia', p.dead && esc(p.died ?? 'Ya')],
    ['Perkahwinan', marriages(p)],
    [`Pasangan lama ${esc(person(p.parent)?.name)}`, esc(p.former)],
    ['No telefon', phone],
    ['Alamat', esc(p.address)],
    ['Nota', esc(p.note)],
  ].filter(([, value]) => value);
  openSheet(`<div class="portrait">${ring(bigFace(p.photo && photoUrl(p.photo), p.name), p)}<div><h2 id="sheet-title">${esc(p.name)}</h2>
<p class="soft" style="margin-top:4px">${esc(relation(p))}</p>${devMark(p)}</div></div>
${facts.length ? `<dl>${facts.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('')}</dl>` : ''}
${pinField(p)}<div class="actions"><button class="btn light" data-do="show-in-tree" data-id="${esc(p.id)}">Lihat dalam pokok</button><button class="btn" data-do="close">Tutup</button></div>`);
}

function openForm(p, relation = {}) {
  app.redraw = drawForm;
  const first = !app.data.people.length;
  app.form = p
    ? { ...p, kind: p.spouse ? 'pasangan' : p.parent ? 'anak' : 'akar', who: p.spouse ?? p.parent ?? '' }
    : { id: null, with: '', name: '', born: '', phone: '', address: '', note: '', photo: null, former: '', dead: 0, died: '', divorced: 0, kind: first ? 'akar' : 'anak', who: '', ...relation };
  if (p?.parent && person(p.parent)) {
    const { hub, partners } = family(app.data.people, person(p.parent));
    // Dengan dua pasangan atau lebih, borang bertanya ibu dan bapa secara berasingan.
    if (p.outside) app.form.with = OLD + p.parent;
    else if (partners.length > 1) Object.assign(app.form, { who: hub.id, with: p.parent === hub.id ? UNSURE : p.parent });
  }
  drawForm();
  // Ambil awal supaya menu kongsi phone terus terbuka bila butang ditekan.
  if (p) fetchKey(p.id).catch(() => {});
}

const UNSURE = 'belum-pasti';
// Diikuti id menantu: anak menantu itu dengan pasangan lamanya, yang tiada dalam pokok.
const OLD = 'lama:';
const isOld = (f) => f.kind === 'anak' && Boolean(f.with?.startsWith(OLD));
const option = (value, label, selected) =>
  `<option value="${esc(value)}" ${selected ? 'selected' : ''}>${esc(label)}</option>`;

/** Bahagian borang yang memastikan anak atau pasangan disambung kepada orang yang betul. */
function partnerField(f) {
  const chosen = f.kind !== 'akar' && person(f.who);
  if (!chosen) return '';
  const { hub, partners } = family(app.data.people, chosen);
  const say = (text) => `<p class="soft" style="margin-top:8px">${esc(text)}</p>`;
  if (f.kind === 'pasangan') {
    return chosen === hub ? '' : say(`${chosen.name} disambung melalui ${hub.name}, jadi ahli ini akan jadi pasangan ${hub.name}.`);
  }
  const old = (p) => option(OLD + p.id, `Perkahwinan lama ${p.name}`, f.with === OLD + p.id);
  const former = isOld(f)
    ? `<label for="former">Nama pasangan lama (tak wajib)<input id="former" maxlength="60" autocomplete="off" autocapitalize="characters" value="${esc(f.former)}"></label>${say(`Dia akan disambung kepada ${person(f.with.slice(OLD.length))?.name} sahaja.`)}`
    : '';
  if (chosen !== hub) {
    return `<label for="with">Anak ${esc(chosen.name)} dengan siapa<select id="with">${option('', hub.name, !f.with)}${old(chosen)}</select></label>${former}`;
  }
  if (partners.length < 2 && !former) {
    if (!partners.length) return '';
    const [{ name }] = partners;
    return say(`Ibu bapa: ${hub.name} dan ${name}. Kalau dia anak perkahwinan lama ${name}, pilih ${name} di atas.`);
  }
  return `<label for="with">Dengan pasangan mana<select id="with" required>${option('', 'Pilih pasangan', !f.with)}${partners.map((p) => option(p.id, p.name, f.with === p.id)).join('')}${partners.map(old).join('')}${option(UNSURE, 'Belum pasti', f.with === UNSURE)}</select></label>${former}`;
}

const marriageField = (f) =>
  f.kind === 'pasangan'
    ? `<label for="divorced">Status perkahwinan<select id="divorced">${option('', 'Tidak bercerai', !f.divorced)}${option('1', 'Bercerai', f.divorced)}</select></label>`
    : '';

/** Anak disambung kepada pasangan yang dipilih; itu yang menentukan perkahwinannya. */
const parentId = (f) => (isOld(f) ? f.with.slice(OLD.length) : f.with && f.with !== UNSURE ? f.with : f.who);

const currentPhoto = (f) => f.preview ?? (f.photo && photoUrl(f.photo));

/** Gambar yang boleh ditekan untuk tengok besar. Tanpa gambar, tiada apa untuk dibuka. */
const bigFace = (src, name) =>
  src ? `<button type="button" class="look" data-do="view-photo" aria-label="Tengok gambar besar">${avatar(src, name)}</button>` : avatar(src, name);

/** Gambar besar dengan gelang Developer jika orang itu ada tandanya. */
const ring = (html, p) => `<span class="face${person(p.id)?.developer ? ' dev' : ''}">${html}</span>`;

function portraitField(f) {
  const src = currentPhoto(f);
  if (!src) {
    return `<label class="portrait">${ring(avatar(null, f.name), f)}
<span>Pilih gambar<br><span class="soft">Dari galeri atau kamera phone</span></span>
<input id="portrait-file" type="file" accept="image/*"></label>`;
  }
  return `<div class="portrait">${ring(bigFace(src, f.name), f)}
<div><button type="button" class="btn light" data-do="edit-photo">Edit gambar</button>
<p class="soft" style="margin-top:6px">Tekan gambar untuk tengok</p></div></div>`;
}

/** PIN peribadi tidak boleh mengubah kedudukan pemiliknya, atau orang yang disambung di luar keluarganya. */
const isFixed = (f) => app.data.me && f.id && (f.id === app.data.me || !person(f.spouse ?? f.parent)?.canEdit);

/** Pasangan baru disambung kepada ahli keluarga, jadi halaman menantu cuma ada "+ Anak". */
const addButtons = (f) => `<div class="actions"><button type="button" class="btn light" data-do="add-relative" data-kind="anak">+ Anak</button>
${f.spouse || person(app.data.me)?.spouse === f.id ? '' : '<button type="button" class="btn light" data-do="add-relative" data-kind="pasangan">+ Pasangan</button>'}</div>`;

function addRelative(button) {
  const { id, changed } = app.form;
  if (changed) return toast('Tekan Simpan dulu supaya perubahan di halaman ini tak hilang.');
  openForm(null, { kind: button.dataset.kind, who: id });
  sheet.scrollTop = 0;
}

function drawForm() {
  const f = app.form;
  const hidden = f.id ? below(app.data.people, f.id) : new Set();
  const anchor = f.spouse ?? f.parent;
  const choices = app.data.people.filter((p) => !hidden.has(p.id) && (p.canEdit || p.id === anchor));
  const linked = hidden.size > 1;
  const full = f.id ? f.canEdit : can('add');
  const kinds = [
    ['anak', 'Anak kepada'],
    ['pasangan', 'Pasangan kepada'],
  ];
  // Ahli lama yang belum ada hubungan boleh disimpan begitu sehingga ada orang menyambungnya.
  if (f.id && !f.parent && !f.spouse) kinds.push(['akar', 'Belum disambung']);
  const top = f.id ? !f.parent && !f.spouse && isFounder(f) : !app.data.people.length;
  const details = full
    ? `${top || isFixed(f) ? `<p class="soft" style="margin-top:14px">${esc(top ? 'Generasi pertama' : relation(f))}</p>` : `<label for="kind">Hubungan<select id="kind">${kinds.map(([v, t]) => option(v, t, f.kind === v)).join('')}</select></label>
<label for="who" ${f.kind === 'akar' ? 'hidden' : ''}>Siapa<select id="who" ${f.kind === 'akar' ? '' : 'required'}>${option('', 'Pilih nama', !f.who)}${choices.map((p) => option(p.id, p.name, f.who === p.id)).join('')}</select></label>
<div id="partner">${partnerField(f)}${marriageField(f)}</div>`}
${f.id && marriages(f) ? `<p class="soft" style="margin-top:14px">Perkahwinan: ${marriages(f).replaceAll('<br>', ', ')}. Untuk tukar status bercerai, buka halaman pasangan itu.</p>` : ''}
<label for="born">Tahun lahir (tak wajib)<input id="born" type="number" inputmode="numeric" min="1800" max="${new Date().getFullYear()}" value="${esc(f.born)}"></label>
<label for="dead">Status<select id="dead">${option('', 'Masih hidup', !f.dead)}${option('1', 'Meninggal dunia', f.dead)}</select></label>
<label for="died" ${f.dead ? '' : 'hidden'}>Tahun meninggal (tak wajib)<input id="died" type="number" inputmode="numeric" min="1800" max="${new Date().getFullYear()}" value="${esc(f.died)}"></label>`
    : `<p class="soft" style="margin-top:14px">${esc(summary(f))}</p>`;
  openSheet(`<form id="person-form"><h2 id="sheet-title">${f.id ? 'Maklumat ahli' : 'Tambah ahli'}</h2>
${portraitField(f)}
${f.id && f.canEdit && can('add') ? addButtons(f) : ''}
${pinField(person(f.id))}
${subAdminField(person(f.id))}
${developerField(person(f.id))}
<label for="name">Nama<input id="name" required maxlength="60" autocomplete="off" autocapitalize="characters" value="${esc(f.name)}"></label>
${details}
<label for="phone">No telefon (tak wajib)<input id="phone" type="tel" maxlength="40" autocomplete="off" value="${esc(f.phone)}"></label>
<label for="address">Alamat (tak wajib)<textarea id="address" rows="2" maxlength="300" autocomplete="off">${esc(f.address)}</textarea></label>
<label for="note">Nota (tak wajib)<textarea id="note" rows="3" maxlength="1000">${esc(f.note)}</textarea></label>
<div class="actions"><button type="button" class="btn light" data-do="close">Batal</button><button class="btn" id="save">Simpan</button></div>
${f.id ? `<button type="button" class="quiet" data-do="show-in-tree" data-id="${esc(f.id)}">Lihat dalam pokok</button>` : ''}
${canSendLink(person(f.id)) ? '<button type="button" class="quiet" data-do="share-person">Hantar link halaman ini</button>' : ''}
${f.pin && f.canEdit ? `<button type="button" class="quiet" data-do="replace-pin" data-id="${esc(f.id)}">Tukar PIN</button>` : ''}
${f.id && f.canDelete && !linked ? '<button type="button" class="quiet" data-do="delete-person">Buang ahli ini</button>' : ''}</form>`);
}

/* ---------- Tengok dan crop gambar ahli ---------- */

function openPhotoBox(html) {
  // Mesej mesti dikeluarkan dahulu supaya tidak hilang bersama isi lama.
  document.body.append($('#toast'));
  photoBox.innerHTML = html;
  if (!photoBox.open) photoBox.showModal();
}

function viewPhoto(button) {
  const src = button.querySelector('img').src;
  const name = app.form?.name || $('#sheet-title').textContent;
  openPhotoBox(`<h2 id="photo-title">${esc(app.form && !app.form.name ? 'Gambar ahli' : name)}</h2>
<img class="full" src="${esc(src)}" alt="Gambar ${esc(name)}">
<div class="actions"><button class="btn" data-do="close-photo">Tutup</button></div>`);
}

let crop = null;

/** `source` ialah fail yang dipilih, atau alamat gambar yang sudah disimpan. */
async function openCrop(source, at) {
  const url = source instanceof Blob ? URL.createObjectURL(source) : source;
  const drop = () => source instanceof Blob && URL.revokeObjectURL(url);
  openPhotoBox(`<h2 id="photo-title">Edit gambar</h2>
<p class="soft" style="margin-top:4px">Seret untuk gerak. Cubit atau guna slider untuk zum.</p>
<div class="crop" tabindex="0" role="group" aria-label="Kedudukan gambar, guna anak panah untuk gerak"></div>
<label for="crop-zoom">Zum<input id="crop-zoom" type="range" min="1" max="5" step="0.01" value="1"></label>
<label class="btn light wide">Pilih gambar lain<input id="portrait-file" type="file" accept="image/*"></label>
<div class="actions"><button class="btn light" data-do="close-photo">Batal</button><button class="btn" data-do="use-photo" disabled>Guna gambar</button></div>`);
  const stage = photoBox.querySelector('.crop');
  crop = null;
  try {
    const tool = await cropper(stage, $('#crop-zoom'), url, at);
    if (!stage.isConnected || !photoBox.open) return drop();
    crop = { ...tool, source, drop };
    photoBox.querySelector('[data-do=use-photo]').disabled = false;
  } catch {
    drop();
    if (!stage.isConnected || !photoBox.open) return;
    photoBox.close();
    toast('Gambar itu tak boleh dibuka. Cuba JPG atau PNG.');
  }
}

async function usePhoto(button) {
  const form = app.form;
  const { result, source, spot } = crop;
  button.disabled = true;
  try {
    const blob = await result();
    if (app.form !== form || !photoBox.open) return;
    if (form.preview) URL.revokeObjectURL(form.preview);
    // Gambar asal disimpan sementara supaya crop boleh dibetulkan sebelum tekan Simpan.
    Object.assign(form, { changed: true, blob, source, spot, preview: URL.createObjectURL(blob) });
    drawForm();
    photoBox.close();
  } catch {
    button.disabled = false;
    toast('Gambar itu tak boleh diproses. Cuba gambar lain.');
  }
}

async function savePerson() {
  const f = app.form;
  const save = $('#save');
  save.disabled = true;
  try {
    const { id } = await api(f.id ? 'PUT' : 'POST', f.id ? `people/${f.id}` : 'people', {
      name: f.name,
      born: f.born || null,
      phone: f.phone,
      address: f.address,
      note: f.note,
      dead: Boolean(f.dead),
      died: f.dead ? f.died || null : null,
      divorced: Boolean(f.divorced),
      parent: f.kind === 'anak' ? parentId(f) : null,
      spouse: f.kind === 'pasangan' ? f.who : null,
      outside: isOld(f),
      former: isOld(f) ? f.former : '',
      version: f.version,
    }, app.keys[f.id]);
    let message = `${f.name.trim().toUpperCase()} disimpan`;
    if (f.blob) {
      try {
        await api('PUT', `people/${id}/photo`, f.blob, app.keys[id]);
      } catch (error) {
        if (error.status === 401) throw error;
        message = 'Nama disimpan, tapi gambar gagal dimuat naik. Buka semula dan cuba lagi.';
      }
    }
    closeSheet();
    await refresh();
    if (!f.id && person(id)) await showInTree(id);
    toast(message);
    if (!f.id && person(id) && !f.dead) openAdded(person(id));
  } catch (error) {
    save.disabled = false;
    report(error);
  }
}

function openAdded({ id }) {
  const p = person(id);
  app.redraw = () => openAdded(p);
  if (p.pin !== undefined) {
    openSheet(`<h2 id="sheet-title">${esc(p.name)} ditambah</h2>
<p class="soft" style="margin-top:8px">${p.pin ? 'PIN dia sudah siap. Tekan Hantar untuk beri kepadanya.' : 'PIN belum siap. Tekan Cipta PIN.'} Dengan PIN itu, dia boleh urus halaman sendiri, pasangan dan keturunannya sahaja.</p>
${pinField(p)}<div class="actions"><button class="btn light" data-do="close">Siap</button></div>`);
    return;
  }
  if (p.hasPin) {
    openSheet(`<h2 id="sheet-title">${esc(p.name)} ditambah</h2>
<p class="soft" style="margin-top:8px">PIN dia sudah siap. Admin, atau ibu bapanya yang ada PIN sendiri, boleh hantar dari Senarai PIN.</p>
<div class="actions"><button class="btn light" data-do="close">Siap</button></div>`);
    return;
  }
  fetchKey(p.id).catch(() => {});
  openSheet(`<h2 id="sheet-title">${esc(p.name)} ditambah</h2>
<p class="soft" style="margin-top:8px">Hantar link ini kepada orangnya. Lepas masukkan PIN, dia boleh ubah nama, gambar, no telefon, alamat dan nota di halaman ini sahaja. PIN ahli sudah cukup.</p>
<div class="actions"><button class="btn light" data-do="close">Siap</button>
<button class="btn" data-do="share-person" data-id="${esc(p.id)}">Hantar link</button></div>`);
}

async function uploadAlbum(files) {
  app.busy = true;
  render();
  let done = 0;
  let problem = null;
  for (const file of files) {
    try {
      const blob = await shrink(file).catch(() => {
        throw new ApiError('Ada gambar yang tak boleh dibuka. Cuba JPG atau PNG.', 400);
      });
      await api('POST', 'album', blob);
      done++;
    } catch (error) {
      problem = error;
      if (error.status !== 400) break;
    }
  }
  app.busy = false;
  await refresh();
  if (problem) report(problem);
  else toast(`${done} gambar ditambah`);
}

/* ---------- Versi baru ---------- */

const RESUME = 'selepas-kemas-kini';

/** Buka semula apps di skrin yang sama. Borang yang terbuka menutup bar ini, jadi isinya tidak hilang. */
function updateApp() {
  if (app.busy) return toast('Tunggu sekejap, kerja tadi belum siap.');
  try {
    sessionStorage.setItem(RESUME, JSON.stringify({ tab: app.tab, guest: app.guest }));
  } catch {
    // Tanpa storan, apps dibuka semula di Utama.
  }
  location.reload();
}

function resume() {
  try {
    const { tab, guest } = JSON.parse(sessionStorage.getItem(RESUME)) ?? {};
    sessionStorage.removeItem(RESUME);
    if (Object.hasOwn(screens, tab ?? '')) app.tab = tab;
    app.guest = guest === true;
  } catch {
    // Mula seperti biasa.
  }
}

/* ---------- Tindakan ---------- */

async function pressKey(key) {
  if (app.busy) return;
  if (key === 'masuk' && app.pin.length < SHARED_PIN) return;
  app.message = '';
  if (key !== 'masuk') app.pin = key === 'padam' ? app.pin.slice(0, -1) : (app.pin + key).slice(0, PIN_LENGTH);
  drawPin();
  if (key !== 'masuk' && app.pin.length < PIN_LENGTH) return;
  app.busy = true;
  try {
    await api('POST', 'login', { pin: app.pin });
    app.tab = 'utama';
    await refresh();
    scrollTo(0, 0);
  } catch (error) {
    app.message = error.message;
  }
  app.busy = false;
  app.pin = '';
  if (!app.open) drawPin();
}

/** Tekan sekali lagi untuk sahkan, kerana data yang dibuang tidak boleh dikembalikan. */
function sure(button, question) {
  if (button.dataset.sure) return true;
  button.dataset.sure = '1';
  button.classList.add('accent');
  button.textContent = question;
  return false;
}

async function confirmDelete(button, path, message) {
  if (!sure(button, 'Tekan sekali lagi untuk buang terus')) return;
  button.disabled = true;
  try {
    await api('DELETE', path);
    closeSheet();
    await refresh();
    toast(message);
  } catch (error) {
    button.disabled = false;
    report(error);
  }
}

const actions = {
  add: () => openForm(null),
  'add-relative': addRelative,
  find() {
    leaveTree();
    app.tab = 'ahli';
    render();
    scrollTo(0, 0);
    $('#search').focus();
  },
  full: goFull,
  'leave-full': leaveFull,
  'find-me': () => (app.whole ? findInWhole(app.data.me) : showInTree(app.data.me)),
  'show-in-tree': (button) => showInTree(button.dataset.id),
  whole: openWhole,
  back: () => history.back(),
  close: closeSheet,
  'pin-list': openPins,
  'create-pin': (button) => savePin(button, false),
  'replace-pin': (button) => sure(button, 'Tekan sekali lagi. PIN lama tak boleh dipakai lagi') && savePin(button, true),
  'send-pin': sendPin,
  'toggle-anak': toggleAnak,
  'toggle-subadmin': toggleSubadmin,
  'toggle-developer': toggleDeveloper,
  'view-photo': viewPhoto,
  'edit-photo': () => openCrop(app.form.source ?? currentPhoto(app.form), app.form.spot),
  'use-photo': usePhoto,
  'close-photo': () => photoBox.close(),
  'delete-person': (button) => confirmDelete(button, `people/${app.form.id}`, `${app.form.name} dibuang`),
  'delete-photo': (button) => confirmDelete(button, `album/${button.dataset.id}`, 'Gambar dibuang'),
  'delete-notice': (button) => confirmDelete(button, `notices/${button.dataset.id}`, 'Pengumuman dibuang'),
  'edit-notice': openNoticeForm,
  'all-notices': openNotices,
  update: updateApp,
  'notify-on': (button) => notify(button, true),
  'notify-off': (button) => notify(button, false),
  share: () => shareLink('Keluarga Masbah', introMessage, undefined, 'Mesej dan link disalin'),
  'share-person': (button) => sharePerson(button.dataset.id ?? app.form.id),
  async install() {
    const prompt = app.installPrompt;
    app.installPrompt = null;
    closeSheet();
    await prompt?.prompt();
    render();
  },
  async guest() {
    if (app.busy) return;
    app.busy = true;
    try {
      await api('POST', 'login', { guest: true });
      app.tab = 'utama';
      app.guest = true;
      app.pin = '';
      await refresh();
      scrollTo(0, 0);
    } catch (error) {
      app.message = error.message;
      drawPin();
    }
    app.busy = false;
  },
  async logout() {
    try {
      await forget(api).catch(console.error);
      await api('POST', 'logout');
      if (!isGuest()) saveKeys({});
      lock();
      app.message = '';
      render();
      scrollTo(0, 0);
    } catch (error) {
      report(error);
    }
  },
};

function openPhoto(id) {
  const item = app.data.album.find((a) => a.id === id);
  if (!item) return;
  openSheet(`<h2 id="sheet-title">Gambar keluarga</h2><img class="full" src="${esc(photoUrl(id))}" alt="Gambar keluarga">
<div class="actions"><button class="btn light" data-do="close">Tutup</button></div>
${item.canDelete ? `<button class="quiet" data-do="delete-photo" data-id="${esc(id)}">Buang gambar ini</button>` : ''}`);
}

/* ---------- Bergerak antara keluarga ---------- */

/*
 * Setiap tahap yang dibuka, dan orang yang dipilih, mendapat satu rekod sejarah supaya butang back
 * pada phone naik satu tahap. `depth` ialah bilangan rekod itu di atas halaman asal apps.
 */
function stepInto(path, { whole = false, pick = null, replace = false } = {}) {
  Object.assign(app, { path, whole, pick });
  const depth = (history.state?.depth ?? 0) + (replace ? 0 : 1);
  history[replace ? 'replaceState' : 'pushState']({ path, whole, pick, depth }, '');
}

let unwound = null;

/** Buang rekod sejarah pokok, supaya butang back di skrin lain tidak tersangkut pada pokok. */
function leaveTree() {
  Object.assign(app, { path: [], whole: false, pick: null, lit: null });
  const depth = history.state?.depth;
  if (!depth) return Promise.resolve();
  return new Promise((done) => {
    unwound = done;
    history.go(-depth);
  });
}

const GROW_MS = 560;
// Pada zum ini gambar dalam pokok penuh hanya kira-kira 6 piksel.
const TINY = 0.1;

/** Gambar setiap orang dalam paparan keluarga. Ketua yang diulang pada kad lain dikira sekali. */
function facesNow() {
  const faces = new Map();
  for (const node of document.querySelectorAll('#keluarga .orang')) {
    if (!faces.has(node.dataset.id)) faces.set(node.dataset.id, node.querySelector('.avatar'));
  }
  return faces;
}

/** Skrol supaya keluarga yang dibuka, atau orang yang dipilih, nampak di atas bar bawah. */
function showOpened() {
  scrollTo(0, 0);
  const opened = $('#keluarga .terbuka');
  const picked = app.pick && $('#keluarga .orang.pilih');
  if (!opened || (!picked && !$('#keluarga .kecil'))) return;
  const floor = ($('#pilihan') ?? nav).getBoundingClientRect().top - ($('#pilihan') ? 12 : 40);
  const over = (picked ?? opened).getBoundingClientRect().bottom - floor;
  if (over > 0) scrollTo(0, picked ? over : Math.min(over, opened.getBoundingClientRect().top - 12));
}

/** Lukis semula paparan keluarga. Orang yang masih ada bergerak ke tempat baru, dan yang lain tumbuh. */
function redrawFamily() {
  const before = new Map([...facesNow()].map(([id, avatar]) => [id, avatar.getBoundingClientRect()]));
  view.classList.remove('tumbuh');
  render();
  showOpened();
  if (!$('#keluarga') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  $('#keluarga').classList.add('mekar');
  for (const [id, avatar] of facesNow()) {
    const from = before.get(id);
    if (!from) continue;
    avatar.closest('.orang').classList.add('terbang');
    const to = avatar.getBoundingClientRect();
    const move = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`;
    avatar.animate([{ transform: move, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], {
      duration: GROW_MS,
      easing: 'cubic-bezier(0.3, 0.9, 0.3, 1)',
    });
  }
}

function openFamily(id) {
  const path = pathTo(app.data.people, person(id));
  const up = app.path.length - path.length;
  // Tahap di atas sudah ada dalam sejarah, jadi kembali kepadanya dan bukan menambah rekod baru.
  if (up >= 0 && path.every((step, i) => step === app.path[i])) {
    const steps = up + (app.pick ? 1 : 0);
    if (steps) history.go(-steps);
    return;
  }
  stepInto(path, { replace: Boolean(app.pick) });
  redrawFamily();
}

/** Tunjuk garisan dari puncak pokok sampai kepada seseorang. Tekan sekali lagi untuk halamannya. */
function pickPerson(id) {
  if (app.whole) return app.lit === id ? openPerson(person(id)) : lightWhole(id);
  if (litPerson() === id) return openPerson(person(id));
  // Orang yang keluarganya dibuka sudah ada garisan sebelum orang lain dipilih.
  if (app.path.at(-1) === id) return history.back();
  stepInto(app.path, { pick: id, replace: Boolean(app.pick) });
  redrawFamily();
}

/** Buka keluarga seseorang dalam pokok, dengan garisan sampai kepadanya. */
async function showInTree(id) {
  closeSheet();
  await leaveTree();
  app.tab = 'pokok';
  const path = pathTo(app.data.people, person(id));
  path.forEach((_, i) => stepInto(path.slice(0, i + 1)));
  if (path.at(-1) !== id) stepInto(path, { pick: id });
  redrawFamily();
}

function openWhole() {
  stepInto(app.path, { whole: true });
  app.zoom = null;
  app.lit = null;
  render();
  scrollTo(0, 0);
  growTree();
  // Pokok yang terlalu lebar hanya nampak seperti garisan, jadi mula dekat dengan generasi pertama.
  const top = topOfTree(app.data.people);
  if (app.fit < TINY) zoomTo(top.id, 0.4);
}

/** Butang back pada phone, atau Kembali dalam apps. */
function goBack({ state }) {
  if (unwound) {
    unwound();
    unwound = null;
    return;
  }
  if (app.full) return leaveFull();
  const { path = [], whole = false, pick = null } = state ?? {};
  if (!app.open || app.tab !== 'pokok' || (whole === app.whole && pick === app.pick && path.join() === app.path.join())) return;
  Object.assign(app, { path, whole, pick });
  redrawFamily();
}

/* ---------- Zum pokok ---------- */

const MAX_ZOOM = 2.5;

/** Jarak dari atas halaman. Animasi masuk menjadikan elemen luar sebagai rujukan `offsetTop` buat sementara. */
const topOf = (element) => (element ? element.offsetTop + topOf(element.offsetParent) : 0);

/** Kotak pokok boleh membesar sehingga ke atas bar menu, dan zum asal memuatkan seluruh pokok di dalamnya. */
function sizeTree() {
  const tree = $('#tree');
  if (!tree) return;
  const room = app.full ? tree.clientHeight : Math.max(240, nav.offsetTop - 56 - topOf(tree) - ($('#pilihan') ? $('#pilihan').offsetHeight + 12 : 0));
  tree.style.maxHeight = app.full ? '' : `${room}px`;
  app.fit = Math.min(1.2, tree.clientWidth / tree.dataset.width, room / tree.dataset.height);
  scaleTree(app.zoom ?? app.fit);
}

function scaleTree(zoom) {
  const tree = $('#tree');
  const { width, height } = tree.dataset;
  const size = tree.firstElementChild;
  tree.dataset.zoomed = zoom;
  size.style.width = `${width * zoom}px`;
  size.style.height = `${height * zoom}px`;
  size.firstElementChild.style.transform = `scale(${zoom})`;
  // Laluan jingga kekal sekurang-kurangnya 3 piksel tebal walaupun pokok dikecilkan.
  tree.style.setProperty('--tebal', Math.min(40, Math.max(6, 3 / zoom)));
}

const root = document.documentElement;

/** Pokok dilukis mengiring, untuk phone yang tidak membenarkan apps memusing skrin. */
const turned = () => app.full && root.classList.contains('pusing') && matchMedia('(orientation: portrait)').matches;

/** Titik dan kotak pada skrin, mengikut arah pokok dilukis. Skrol dan zum dikira dalam arah itu. */
const pointOf = (x, y) => (turned() ? { x: y, y: root.clientWidth - x } : { x, y });
function boxOf(element) {
  const { left, top, right, width, height } = element.getBoundingClientRect();
  return turned() ? { left: top, top: root.clientWidth - right, width: height, height: width } : { left, top, width, height };
}

/** Titik pokok yang berada di (x, y). */
function treePoint(x, y) {
  const box = boxOf($('#tree').firstElementChild);
  const zoom = Number($('#tree').dataset.zoomed);
  return { x: (x - box.left) / zoom, y: (y - box.top) / zoom };
}

/** Zum dan kekalkan `point` di bawah (x, y), supaya pokok membesar dari tempat yang disentuh. */
function zoomTree(value, point, x, y) {
  const tree = $('#tree');
  const zoom = Math.min(MAX_ZOOM, Math.max(app.fit, value));
  app.zoom = zoom > app.fit * 1.01 ? zoom : null;
  scaleTree(zoom);
  const box = boxOf(tree.firstElementChild);
  tree.scrollLeft += box.left + point.x * zoom - x;
  tree.scrollTop += box.top + point.y * zoom - y;
}

const GLIDE_MS = 900;
const STEP_MS = 350;
let glide = 0;
let gliding = false;
let goal = 0;

const middle = (box) => [box.left + box.width / 2, box.top + box.height / 2];

/** Pokok bergerak dan membesar atau mengecil sehingga `point` berada di tengah kotak. Kotak turut berubah saiz. */
function glideTo(to, point, time, done) {
  const tree = $('#tree');
  stopGrowing();
  const run = (glide += 1);
  const from = Number(tree.dataset.zoomed);
  goal = to;
  const box = boxOf(tree.firstElementChild);
  const [startX, startY] = [box.left + point.x * from, box.top + point.y * from];
  const place = (part) => {
    const zoom = from * (to / from) ** part;
    scaleTree(zoom);
    const [x, y] = middle(boxOf(tree));
    const mix = (a, b) => a + (b - a) * part;
    zoomTree(zoom, point, mix(startX, x), mix(startY, y));
  };
  const finish = () => {
    gliding = false;
    place(1);
    glaze();
    done?.();
  };
  if (Math.abs(to / from - 1) < 0.001 && !done) return finish();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();
  tree.style.removeProperty('--lens');
  gliding = true;
  let began;
  const step = (now) => {
    if (run !== glide || !tree.isConnected) return;
    began ??= now;
    const t = Math.min(1, (now - began) / time);
    if (t === 1) finish();
    else {
      place(t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
      requestAnimationFrame(step);
    }
  };
  requestAnimationFrame(step);
}

/** Zum kepada seseorang, kemudian gambarnya berdenyut. */
function zoomTo(id, zoom = 1) {
  const node = $('#tree')?.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (!node) return;
  scrollTo(0, 0);
  const point = { x: node.offsetLeft + node.offsetWidth / 2, y: node.offsetTop + node.offsetHeight / 2 };
  glideTo(Math.max(zoom, app.fit), point, GLIDE_MS, () => {
    node.classList.add('saya');
    setTimeout(() => node.classList.remove('saya'), 2600);
  });
}

const stopGrowing = () => view.classList.remove('masuk', 'tumbuh');

function setZoom(value) {
  const tree = $('#tree');
  const { width, height, zoomed } = tree.dataset;
  if (value === 'fit') return glideTo(app.fit, { x: width / 2, y: height / 2 }, GLIDE_MS);
  // Tekanan berturut-turut dikira dari zum yang dituju, bukan dari tengah-tengah gerakan.
  const next = (gliding ? goal : Number(zoomed)) * value;
  glideTo(Math.min(MAX_ZOOM, Math.max(app.fit, next)), treePoint(...middle(boxOf(tree))), STEP_MS);
}

/* ---------- Skrin penuh ---------- */

/** Android masuk skrin penuh dan landscape. iPhone tidak membenarkannya, jadi pokok dilukis mengiring. */
async function goFull() {
  if (app.full) return;
  app.full = true;
  app.zoom = null;
  glide += 1;
  root.classList.add('penuh');
  // Butang back pada phone keluar dari skrin penuh, bukan dari apps.
  const { path, whole } = app;
  history.pushState({ path, whole, pick: null, full: true, depth: (history.state?.depth ?? 0) + 1 }, '');
  sizeTree();
  try {
    await root.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation.lock('landscape');
  } catch {
    if (app.full) root.classList.add('pusing');
  }
  sizeTree();
}

function leaveFull() {
  if (!app.full) return;
  app.full = false;
  app.zoom = null;
  glide += 1;
  root.classList.remove('penuh', 'pusing');
  screen.orientation?.unlock?.();
  if (document.fullscreenElement) document.exitFullscreen().catch(console.error);
  if (history.state?.full) history.back();
  sizeTree();
  glaze();
}

addEventListener('popstate', goBack);
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) leaveFull();
});

let pinch = null;

const between = ([a, b]) => ({
  ...pointOf((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
  gap: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
});

view.addEventListener(
  'touchstart',
  (event) => {
    if (!event.target.closest('#tree')) return;
    // Sentuhan menghentikan gerakan "Cari saya" supaya jari sentiasa mengawal pokok.
    if (gliding) {
      gliding = false;
      glide += 1;
      glaze();
    }
    if (event.touches.length !== 2) return;
    if (event.cancelable) event.preventDefault();
    stopGrowing();
    const { x, y, gap } = between(event.touches);
    pinch = { gap, zoom: Number($('#tree').dataset.zoomed), point: treePoint(x, y) };
    // Kanta dilukis ikut saiz kotak, jadi guna kaca kabur biasa sementara saiznya berubah.
    $('#tree').style.removeProperty('--lens');
  },
  { passive: false },
);

view.addEventListener(
  'touchmove',
  (event) => {
    if (!pinch || event.touches.length !== 2 || !$('#tree')) return;
    if (event.cancelable) event.preventDefault();
    const { x, y, gap } = between(event.touches);
    zoomTree((pinch.zoom * gap) / pinch.gap, pinch.point, x, y);
  },
  { passive: false },
);

for (const type of ['touchend', 'touchcancel']) {
  document.addEventListener(type, () => {
    if (!pinch) return;
    pinch = null;
    glaze();
  });
}

addEventListener('resize', () => {
  sizeTree();
  drawFamily(true);
});
// Huruf yang lambat sampai mengubah tinggi nama, sedangkan garisan mengikut kedudukan gambar.
document.fonts?.ready.then(() => drawFamily(true));

// iPhone tidak menghormati user-scalable, jadi cubitan pada halaman dihalang di sini.
document.addEventListener('gesturestart', (event) => event.preventDefault());

document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { key, tab, zoom, family: familyId, pick: pickId, person: personId, photo: photoId } = button.dataset;
  if (key) pressKey(key);
  else if (tab) {
    leaveTree();
    if (tab === 'pokok') {
      app.zoom = null;
      growTree();
    }
    app.tab = tab;
    render();
    scrollTo(0, 0);
  } else if (zoom) setZoom(zoom);
  else if (familyId) openFamily(familyId);
  else if (pickId) pickPerson(pickId);
  else if (personId) openPerson(person(personId));
  else if (photoId) openPhoto(photoId);
  else actions[button.dataset.do]?.(button);
});

document.addEventListener('keydown', (event) => {
  if (app.open || event.ctrlKey || event.metaKey || event.altKey) return;
  if (/^\d$/.test(event.key)) pressKey(event.key);
  else if (event.key === 'Backspace') pressKey('padam');
  else if (event.key === 'Enter' && !event.target.closest('button')) pressKey('masuk');
});

document.addEventListener('input', ({ target }) => {
  if (target.id === 'search') {
    app.query = target.value;
    $('#results').innerHTML = matches();
    glaze();
  } else if (app.form && ['name', 'kind', 'who', 'with', 'former', 'born', 'dead', 'died', 'divorced', 'phone', 'address', 'note'].includes(target.id)) {
    app.form[target.id] = target.value;
    app.form.changed = true;
    if (target.id === 'kind') {
      const root = target.value === 'akar';
      $('label[for=who]').hidden = root;
      $('#who').required = !root;
    }
    if (['kind', 'who', 'with'].includes(target.id)) {
      if (target.id !== 'with') app.form.with = '';
      $('#partner').innerHTML = partnerField(app.form) + marriageField(app.form);
    }
    if (target.id === 'dead') $('label[for=died]').hidden = !target.value;
  }
});

document.addEventListener('change', ({ target }) => {
  if (target.type !== 'file' || !target.files.length) return;
  if (target.id === 'album-file') {
    uploadAlbum([...target.files]);
    return;
  }
  const [file] = target.files;
  // Kosongkan supaya fail yang sama boleh dipilih sekali lagi.
  target.value = '';
  crop?.drop();
  openCrop(file);
});

document.addEventListener('submit', (event) => {
  event.preventDefault();
  if (event.target.id === 'person-form') savePerson();
  if (event.target.id === 'notice-form') saveNotice(event.target);
});

photoBox.addEventListener('close', () => {
  crop?.drop();
  crop = null;
  (sheet.open ? sheet : document.body).append($('#toast'));
  // Biar isinya kekal sehingga helaian habis turun.
  setTimeout(() => {
    if (!photoBox.open) photoBox.innerHTML = '';
  }, 450);
});

sheet.addEventListener('close', () => {
  if (app.form?.preview) URL.revokeObjectURL(app.form.preview);
  app.form = null;
  document.body.append($('#toast'));
  if (onHome()) offerInstall();
});

addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  app.installPrompt = event;
  if (app.open && app.tab === 'utama') render();
});

addEventListener('appinstalled', () => {
  app.installPrompt = null;
  if (app.open && app.tab === 'utama') render();
});

addEventListener('hashchange', () => (app.open ? refresh() : render()));

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && app.open && !sheet.open && !app.busy && app.tab !== 'ahli') refresh();
});

navigator.serviceWorker?.addEventListener('message', async ({ data }) => {
  if (data?.open !== 'pengumuman' || !app.open || app.busy || sheet.open || photoBox.open) return;
  app.tab = 'utama';
  await refresh();
  $('#pengumuman')?.scrollIntoView({ block: 'center' });
});

// Rekod sejarah kekal selepas apps dimuat semula, tetapi apps sentiasa mula di Utama.
leaveTree();
resume();
watchVersion(() => ($('#baru').hidden = false)).catch(console.error);
refresh();
