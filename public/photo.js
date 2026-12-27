const LIMIT = 1_000_000;

/** Kecilkan gambar kepada JPEG. `square` memotong bahagian tengah untuk gambar profil. */
export async function shrink(file, { size, square = false }) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: w, naturalHeight: h } = image;
    const cropW = square ? Math.min(w, h) : w;
    const cropH = square ? Math.min(w, h) : h;
    const scale = Math.min(1, size / Math.max(cropW, cropH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(cropW * scale));
    canvas.height = Math.max(1, Math.round(cropH * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, (w - cropW) / 2, (h - cropH) / 2, cropW, cropH, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.84, 0.7, 0.5, 0.3]) {
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality));
      if (blob && blob.size <= LIMIT) return blob;
    }
    throw new Error('Gambar terlalu besar');
  } finally {
    URL.revokeObjectURL(url);
  }
}
