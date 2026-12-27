/*
 * Kaca cecair: tepi kaca membengkokkan latar belakang seperti kanta sebenar.
 * Peta anjakan dilukis mengikut saiz setiap permukaan, kemudian dipakai melalui backdrop-filter.
 * Hanya Chromium (Android, Chrome, Edge) menyokongnya; browser lain guna kaca kabur dalam style.css.
 */
const SURFACES = [
  // Pemilih, lebar tepi yang membengkok, kekuatan, dan kekaburan selepas itu (piksel).
  { selector: '#nav', bezel: 30, strength: 84, blur: 2.5 },
  { selector: '.card', bezel: 30, strength: 110, blur: 1.4 },
];
const NS = 'http://www.w3.org/2000/svg';
const SLOW = 'kaca-ringan';
const root = document.documentElement;

function remembered() {
  try {
    return localStorage.getItem(SLOW) === '1';
  } catch {
    return false;
  }
}

let light = remembered();
const refracts = /Chrome\//.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#a)');
root.classList.toggle('ringan', light);

const defs = document.createElementNS(NS, 'svg');
defs.setAttribute('width', 0);
defs.setAttribute('height', 0);
defs.setAttribute('aria-hidden', 'true');
defs.style.position = 'absolute';
document.body.append(defs);

/** Merah dan hijau setiap piksel ialah anjakan mendatar dan menegak; 128 bermaksud tiada anjakan. */
function lensMap(width, height, radius, bezel) {
  const step = 2;
  const w = Math.ceil(width / step);
  const h = Math.ceil(height / step);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(w, h);
  const halfW = width / 2;
  const halfH = height / 2;
  for (let row = 0, at = 0; row < h; row += 1) {
    for (let col = 0; col < w; col += 1, at += 4) {
      const x = (col + 0.5) * step - halfW;
      const y = (row + 0.5) * step - halfH;
      const cornerX = Math.abs(x) - halfW + radius;
      const cornerY = Math.abs(y) - halfH + radius;
      const reach = Math.hypot(Math.max(cornerX, 0), Math.max(cornerY, 0));
      const depth = radius - reach - Math.min(Math.max(cornerX, cornerY), 0);
      let dx = 0;
      let dy = 0;
      if (depth < bezel) {
        // Lengkung bulatan: hampir rata di dalam dan curam di bibir kaca.
        const t = 1 - Math.max(depth, 0) / bezel;
        const bend = 1 - Math.sqrt(1 - t * t);
        if (reach > 0) {
          dx = (Math.max(cornerX, 0) / reach) * bend * Math.sign(x);
          dy = (Math.max(cornerY, 0) / reach) * bend * Math.sign(y);
        } else if (cornerX > cornerY) dx = bend * Math.sign(x);
        else dy = bend * Math.sign(y);
      }
      image.data[at] = 128 - dx * 127;
      image.data[at + 1] = 128 - dy * 127;
      image.data[at + 2] = 128;
      image.data[at + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

function lens(id, width, height, radius, { bezel, strength }) {
  const filter = document.createElementNS(NS, 'filter');
  const set = (node, values) => {
    for (const [name, value] of Object.entries(values)) node.setAttribute(name, value);
    return node;
  };
  const box = { x: 0, y: 0, width, height };
  set(filter, { id, ...box, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
  filter.append(
    set(document.createElementNS(NS, 'feImage'), {
      ...box,
      href: lensMap(width, height, radius, bezel),
      preserveAspectRatio: 'none',
      result: 'peta',
    }),
    set(document.createElementNS(NS, 'feDisplacementMap'), {
      in: 'SourceGraphic',
      in2: 'peta',
      scale: strength,
      xChannelSelector: 'R',
      yChannelSelector: 'G',
    }),
  );
  defs.append(filter);
}

/** Pasang kanta pada setiap permukaan kaca. Dipanggil selepas skrin dilukis semula. */
export function glaze() {
  if (!refracts || light) return;
  const used = new Set();
  for (const surface of SURFACES) {
    for (const element of document.querySelectorAll(surface.selector)) {
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      if (!width || !height) continue;
      const radius = Math.min(parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0, width / 2, height / 2);
      const id = `kanta-${width}-${height}-${Math.round(radius)}`;
      if (!document.getElementById(id)) lens(id, width, height, radius, surface);
      used.add(id);
      element.style.setProperty('--lens', `url(#${id}) blur(${surface.blur}px) saturate(1.35)`);
    }
  }
  for (const filter of [...defs.children]) if (!used.has(filter.id)) filter.remove();
}

let resizing;
addEventListener('resize', () => {
  clearTimeout(resizing);
  resizing = setTimeout(glaze, 120);
});

/* Phone yang tak larat: ukur kelancaran semasa skrol, dan guna kaca ringan jika tersangkut-sangkut. */
let watching = false;
let slowRuns = 0;
addEventListener(
  'scroll',
  () => {
    if (watching || light) return;
    watching = true;
    const gaps = [];
    let last = performance.now();
    const tick = (now) => {
      gaps.push(now - last);
      last = now;
      if (gaps.length < 30) return requestAnimationFrame(tick);
      gaps.sort((a, b) => a - b);
      slowRuns = gaps[15] > 32 ? slowRuns + 1 : 0;
      if (slowRuns >= 3) {
        light = true;
        root.classList.add('ringan');
        try {
          localStorage.setItem(SLOW, '1');
        } catch {
          // Tanpa storan, ukuran dibuat semula pada lawatan seterusnya.
        }
      }
      watching = false;
      return undefined;
    };
    requestAnimationFrame(tick);
  },
  { passive: true },
);
