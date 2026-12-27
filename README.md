# Masbah Tree

Apps pokok keluarga untuk phone (PWA). Sesiapa yang ada link dan PIN boleh masuk, tambah nama, dan muat naik gambar.

**Repo ini public. Jangan simpan nama ahli, gambar atau PIN di sini.** Semua itu duduk dalam pangkalan data Cloudflare D1, dan PIN duduk sebagai secret Cloudflare.

## Hidupkan apps

Semua langkah boleh dibuat dalam browser phone, di [dashboard Cloudflare](https://dash.cloudflare.com/).

1. Buka **Workers & Pages**, tekan **Create application**, pilih **GitHub**, kemudian pilih repo `masbahtree`.
2. Biarkan tetapan asal (deploy command `npx wrangler deploy`), pastikan branch `main`, dan tekan **Save and Deploy**. Pangkalan data D1 dicipta sendiri semasa deploy.
3. Buka apps itu di Cloudflare, masuk ke **Settings**, **Variables and Secrets**, dan tambah dua secret. Setiap satu tepat 6 digit, dan mesti berlainan:
   - `FAMILY_PIN`: untuk semua ahli keluarga.
   - `ADMIN_PIN`: untuk anda sahaja. Admin boleh buang mana-mana ahli atau gambar.
4. Buka link `workers.dev` yang diberi dan kongsi dengan keluarga.

Kalau deploy gagal dengan ralat kebenaran D1, token build perlu kebenaran tambahan: cipta API token dengan kebenaran asal Workers Builds serta **D1: Edit**, pilih token itu dalam **Settings**, **Builds**, dan deploy semula.

Untuk tukar PIN, ubah secret yang sama. Semua yang masuk dengan PIN lama perlu masukkan PIN baru.

## Peraturan apps

- Semua yang ada PIN keluarga boleh tambah dan ubah maklumat ahli.
- Hanya admin, atau phone yang menambahnya, boleh buang ahli atau gambar album.
- Ahli yang ada anak atau pasangan dalam pokok tidak boleh dibuang sebelum mereka dipindahkan.
- PIN salah 5 kali dari sambungan yang sama akan disekat selama 15 minit.

## Untuk pembangun

Perlukan Node 22.

```sh
npm install
cp .dev.vars.example .dev.vars   # isi dua PIN 6 digit
npm run dev
npm test
```

`src/` ialah Worker (API dan PIN), `public/` ialah apps tanpa langkah build. Jadual D1 dicipta sendiri pada permintaan pertama.

Fon El Messiri dan Figtree dilesenkan di bawah SIL Open Font License; lihat `public/fonts/`.
