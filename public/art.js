import { founders } from './tree.js';

export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const initials = (name) =>
  name
    .split(/\s+/)
    .map((word) => [...word][0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();

export const photoUrl = (id) => `/api/photos/${encodeURIComponent(id)}`;

const PATHS = {
  utama: '<path d="M3 11 12 3l9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  pokok:
    '<rect x="9" y="3" width="6" height="5" rx="1.5"/><rect x="2" y="16" width="6" height="5" rx="1.5"/><rect x="16" y="16" width="6" height="5" rx="1.5"/><path d="M12 8v4M5 16v-4h14v4"/>',
  tambah: '<path d="M12 5v14M5 12h14"/>',
  cari: '<circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/>',
  album: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m4 18 5-4 3 2 4-4 5 5"/>',
  ahli: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 0 1 0 8M18 15c3 1 4 3 4 6"/>',
};
export const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;

const SPOTS = [
  [180, 58],
  [105, 92],
  [255, 92],
  [62, 146],
  [298, 146],
  [150, 132],
  [212, 140],
];

const fruit = (person, i) => {
  const [x, y] = SPOTS[i];
  const face = person.photo
    ? `<clipPath id="buah-${i}"><circle cx="${x}" cy="${y}" r="20"/></clipPath>
       <image href="${esc(photoUrl(person.photo))}" x="${x - 20}" y="${y - 20}" width="40" height="40" clip-path="url(#buah-${i})" preserveAspectRatio="xMidYMid slice"/>`
    : `<circle cx="${x}" cy="${y}" r="20" fill="var(--tint)"/>
       <text x="${x}" y="${y + 5}" text-anchor="middle" font-size="15" font-weight="700" fill="var(--ink)">${esc(initials(person.name))}</text>`;
  return `<g class="buah" style="--giliran:${i}"><circle cx="${x}" cy="${y}" r="23" fill="#fff"/>${face}</g>`;
};

/** Pokok hiasan: Masbah sentiasa di tengah atas, kemudian ahli yang ada gambar. */
export const hero = (people = []) => {
  const [first] = founders(people, 'Masbah');
  const rest = people.filter((p) => p !== first).sort((a, b) => !!b.photo - !!a.photo);
  const shown = (first ? [first, ...rest] : rest).slice(0, SPOTS.length);
  return `<div class="card hero"><h1>Keluarga Masbah</h1>
<svg viewBox="0 0 360 260" aria-hidden="true">
<defs><radialGradient id="daun" cx=".35" cy=".25" r=".8"><stop stop-color="#eafaff"/><stop offset=".35" stop-color="#7fd0e6"/><stop offset="1" stop-color="#1b7aa6"/></radialGradient>
<linearGradient id="batang" x2="1"><stop stop-color="#8d5f43"/><stop offset="1" stop-color="#4d3021"/></linearGradient>
<linearGradient id="ombak" x2="0" y2="1"><stop stop-color="#bfeaf7"/><stop offset="1" stop-color="#1f82a8"/></linearGradient></defs>
<path d="M0 226Q90 190 180 216T360 206V260H0z" fill="url(#ombak)" opacity=".55"/><path d="M0 242Q120 212 360 236V260H0z" fill="url(#ombak)" opacity=".9"/>
<path d="M158 244q14-40 8-84l-52-40 6-8 50 28 6-50h10l4 54 50-32 6 8-52 44q-6 44 14 80z" fill="url(#batang)"/>
<g class="daun" fill="url(#daun)" stroke="#fff" stroke-opacity=".7" stroke-width="1.5" opacity=".72"><circle cx="70" cy="140" r="46"/><circle cx="294" cy="142" r="45"/><circle cx="115" cy="88" r="52"/><circle cx="250" cy="88" r="53"/><circle cx="182" cy="126" r="50"/><circle cx="182" cy="60" r="56"/></g>
${shown.map(fruit).join('')}</svg></div>`;
};
