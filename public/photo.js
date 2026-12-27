const ZOOM_MAX = 5;

/** Saiz gambar yang disimpan: sisi terpanjang dalam piksel, dan had bait supaya ruang jimat. */
const PORTRAIT = { size: 640, limit: 100_000 };
const ALBUM = { size: 1400, limit: 300_000 };

async function load(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

/** Lukis sebahagian gambar sebagai JPEG, dan turunkan kualiti sehingga muat dalam had. */
async function compress(image, { x, y, w, h }, { size, limit }) {
  const scale = Math.min(1, size / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
  let blob;
  for (const quality of [0.82, 0.74, 0.66, 0.58, 0.5]) {
    blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality));
    if (!blob) throw new Error('Gambar tak boleh diproses');
    if (blob.size <= limit) break;
  }
  return blob;
}

/** Kecilkan gambar album tanpa memotongnya. */
export async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await load(url);
    return await compress(image, { x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight }, ALBUM);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Crop segi empat sama: seret untuk gerak, cubit atau guna slider untuk zum.
 * `at` ialah kedudukan crop sebelum ini, dalam piksel gambar asal.
 */
export async function cropper(stage, slider, url, at) {
  const image = await load(url);
  const { naturalWidth: w, naturalHeight: h } = image;
  const short = Math.min(w, h);
  const spot = { x: w / 2, y: h / 2, zoom: 1, ...at };
  const side = () => short / spot.zoom;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  const draw = () => {
    spot.zoom = clamp(spot.zoom, 1, ZOOM_MAX);
    const half = side() / 2;
    spot.x = clamp(spot.x, half, w - half);
    spot.y = clamp(spot.y, half, h - half);
    image.style.width = `${(w / side()) * 100}%`;
    image.style.left = `${(-(spot.x - half) / side()) * 100}%`;
    image.style.top = `${(-(spot.y - half) / side()) * 100}%`;
    slider.value = spot.zoom;
  };

  const fingers = new Map();
  const middle = () => {
    const all = [...fingers.values()];
    const x = all.reduce((sum, p) => sum + p.x, 0) / all.length;
    const y = all.reduce((sum, p) => sum + p.y, 0) / all.length;
    return { x, y, spread: all.length > 1 ? Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y) : 0 };
  };
  stage.addEventListener('pointerdown', (event) => {
    if (fingers.size === 2) return;
    stage.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });
  stage.addEventListener('pointermove', (event) => {
    if (!fingers.has(event.pointerId)) return;
    const before = middle();
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = middle();
    const box = stage.getBoundingClientRect();
    // Titik gambar di bawah jari kekal di bawah jari semasa gerak dan zum.
    const old = side() / box.width;
    const holdX = spot.x + (before.x - box.left - box.width / 2) * old;
    const holdY = spot.y + (before.y - box.top - box.height / 2) * old;
    if (before.spread && now.spread) spot.zoom = clamp((spot.zoom * now.spread) / before.spread, 1, ZOOM_MAX);
    const next = side() / box.width;
    spot.x = holdX - (now.x - box.left - box.width / 2) * next;
    spot.y = holdY - (now.y - box.top - box.height / 2) * next;
    draw();
  });
  for (const type of ['pointerup', 'pointercancel']) {
    stage.addEventListener(type, (event) => fingers.delete(event.pointerId));
  }
  stage.addEventListener('keydown', (event) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!move) return;
    event.preventDefault();
    spot.x += move[0] * side() * 0.05;
    spot.y += move[1] * side() * 0.05;
    draw();
  });
  slider.addEventListener('input', () => {
    spot.zoom = Number(slider.value);
    draw();
  });

  image.alt = '';
  image.draggable = false;
  stage.prepend(image);
  slider.max = ZOOM_MAX;
  draw();
  return {
    spot,
    result: () =>
      compress(image, { x: spot.x - side() / 2, y: spot.y - side() / 2, w: side(), h: side() }, PORTRAIT),
  };
}
