# Masbah Tree

Apps pokok keluarga untuk phone (PWA). Sesiapa yang ada link dan PIN boleh masuk, tambah nama, dan muat naik gambar.

**Repo ini public. Jangan simpan nama ahli, gambar atau PIN di sini.** Semua itu duduk dalam pangkalan data Cloudflare D1, dan PIN duduk sebagai secret Cloudflare.

## Hidupkan apps

Semua langkah boleh dibuat dalam browser phone, di [dashboard Cloudflare](https://dash.cloudflare.com/).

1. Buka **Workers & Pages**, tekan **Create application**, pilih **GitHub**, kemudian pilih repo `masbahtree`.
2. Biarkan tetapan asal (deploy command `npx wrangler deploy`) dan tekan **Save and Deploy**. Pangkalan data D1 dicipta sendiri semasa deploy. Kemudian buka **Settings**, **Build**, dan pastikan **Production branch** ialah `main`, supaya setiap perubahan dalam `main` naik ke apps.
3. Buka apps itu di Cloudflare, masuk ke **Settings**, **Variables and Secrets**, dan tambah tiga secret. Setiap satu tepat 6 digit, dan mesti berlainan:
   - `ADMIN_PIN`: untuk anda sahaja.
   - `ANAK_PIN`: untuk anak-anak yang menyusun pokok keluarga.
   - `AHLI_PIN`: untuk ahli lain. Tengok sahaja, tidak boleh ubah apa-apa.
4. Buka link `workers.dev` yang diberi dan kongsi dengan keluarga.

Untuk guna domain sendiri, buka Worker itu di Cloudflare, **Settings**, **Domains & Routes**, **Add**, **Custom Domain**. Semua link yang dikongsi dari apps guna alamat pendek `APP_LINK` dalam `public/pesan.js`, yang membuka alamat `workers.dev`; tukar kedua-duanya jika alamat apps bertukar. Link `workers.dev` lama terus berfungsi. Setiap alamat ada sesi sendiri, jadi PIN perlu dimasukkan sekali lagi di alamat baru.

Kalau deploy gagal dengan ralat kebenaran D1, token build perlu kebenaran tambahan: cipta API token dengan kebenaran asal Workers Builds serta **D1: Edit**, pilih token itu dalam **Settings**, **Builds**, dan deploy semula.

Kalau merge ke `main` tidak mencetuskan build, app GitHub Cloudflare mungkin belum ada akses kepada repo ini. Buka [Installed GitHub Apps](https://github.com/settings/installations), beri **Cloudflare Workers and Pages** akses kepada `masbahtree`, dan sambung semula repo di Cloudflare, **Settings**, **Build**. Nama Worker mesti `masbahtree`, sama seperti dalam `wrangler.jsonc`.

Untuk tukar PIN, ubah secret yang sama. Semua yang masuk dengan PIN lama perlu masukkan PIN baru.

## Peraturan apps

| | Admin | PIN peribadi | Anak-anak (kongsi) | Ahli (kongsi) | Tetamu (tanpa PIN) |
| --- | --- | --- | --- | --- | --- |
| Tengok pokok, maklumat ahli dan album | Ya | Ya | Ya | Ya | Ya, tanpa no telefon, alamat dan nota |
| Tambah ahli dan ubah maklumat atau gambar | Semua | Keluarga sendiri | Semua | Tidak | Tidak |
| Tengok, cipta dan tukar PIN peribadi | Semua | Keluarga sendiri | Tidak | Tidak | Tidak |
| Tambah atau buang gambar album | Ya | Tidak | Tidak | Tidak | Tidak |
| Buang ahli | Semua | Yang ditambah sendiri | Yang ditambah dari phone sendiri | Tidak | Tidak |

### PIN peribadi

Setiap ahli baru mendapat PIN 8 digit sendiri sebaik sahaja disimpan, kecuali yang sudah meninggal. Untuk ahli lama, tekan **Cipta PIN** di halamannya atau dalam **Ahli**, **Senarai PIN**. "Keluarga sendiri" bermaksud dirinya, pasangannya dan semua keturunannya, termasuk menantu. Server menyemaknya pada setiap permintaan (`branch` dan `pinBranch` dalam `src/people.js`).

Admin boleh menjadikan mana-mana anak generasi pertama **sub-admin** dari halaman orang itu. Dengan PIN sendiri, sub-admin juga boleh menghantar PIN adik-beradiknya (`siblings` dalam `public/tree.js`), tetapi tidak boleh mengubah halaman atau menukar PIN mereka. Orang lain hanya boleh menghantar link dalam keluarga sendiri.

- Menantu mengurus anak daripada perkahwinannya sahaja, dan pasangannya. Selepas bercerai, dia kekal dengan anak-anaknya tetapi bukan bekas pasangannya.
- PIN hanya boleh dilihat oleh orang yang aksesnya sudah merangkumi semua yang dibuka oleh PIN itu.
- Pemilik PIN tidak boleh mengubah kedudukannya sendiri dalam pokok, atau memindahkan orang keluar dari keluarganya.
- Menukar PIN menamatkan sesi lama. PIN disimpan dalam D1 supaya boleh ditunjukkan semula.
- Selepas semua anak ada PIN sendiri, admin boleh tekan **Tutup PIN kongsi** untuk mematikan `ANAK_PIN`. Ia boleh dibuka semula.

### Pokok ikut keluarga

**Pokok** bermula dengan generasi pertama dan anak-anak mereka sahaja, tiga sebaris, supaya gambar dan nama kekal besar. Tekan seorang yang ada tanda bilangan orang untuk membuka keluarganya, dan butang back untuk naik satu tahap. Pasangan di setiap tahap atas kekal di atasnya, bersambung dari generasi pertama, dan adik-beradik mereka dilipat menjadi satu tanda. Garisan jingga menunjukkan laluan dari kedua-dua generasi pertama sampai kepada orang yang dibuka; tekan pasangan atau anaknya untuk mengalihkannya, dan **Maklumat** untuk membuka halaman orang itu. Setiap perkahwinan mendapat kotak sendiri (`unions` dalam `public/keluarga.js`). **Pokok penuh** menunjukkan semua orang dalam satu gambar, dengan zum dan skrin penuh.

Admin boleh meletakkan tanda **Developer** pada seseorang dari halamannya. Tanda itu tidak memberi apa-apa kebenaran.

### Anak perkahwinan lama

Jika seorang menantu sudah ada anak dengan bekas pasangannya, buka halaman menantu itu, tekan **+ Anak**, dan pilih **Perkahwinan lama**. Anak itu disambung kepada menantu seorang dengan garisan bertitik, dan nama bekas pasangan hanya ditulis pada halaman anak itu. Ahli keluarga yang dikahwininya boleh menguruskan anak itu selagi mereka tidak bercerai.

### Pengumuman

Admin menulis pengumuman di **Utama**. Semua ahli yang ada PIN boleh membacanya. Tetamu masuk tanpa PIN, jadi mereka hanya nampak pengumuman yang admin buka kepada semua.

Pengumuman baru juga dihantar sebagai notifikasi kepada setiap phone yang menekan **Benarkan notifikasi**. Di iPhone, apps mesti dipasang di skrin utama dahulu. Kunci untuk menghantar notifikasi dicipta sendiri oleh Worker dan duduk dalam D1, jadi tiada apa perlu ditetapkan di Cloudflare. Isi notifikasi disulitkan untuk setiap phone (`src/push.js`).

### Link lama

Dengan `ANAK_PIN`, buka seorang ahli dan tekan **Hantar link halaman ini**. Link ini terpakai sehingga orang itu mendapat PIN peribadi. Penerima masukkan `AHLI_PIN`, kemudian boleh ubah nama, gambar, no telefon, alamat dan nota pada halaman itu sahaja. Link itu ditandatangani oleh server, jadi tidak boleh direka untuk orang lain. Sesiapa yang dapat link itu dan ada PIN boleh mengubah halaman tersebut.

Kalau seseorang ada lebih daripada seorang pasangan, borang akan tanya anak itu daripada pasangan yang mana. Garisan setiap perkahwinan ada warna sendiri, dan putus-putus jika sudah bercerai. Ahli yang meninggal dunia ada tanda **Arwah** dan gambar hitam putih.

Gambar ahli boleh dicrop dalam apps. Phone kecilkannya kepada 640 piksel dan bawah 100 KB sebelum dihantar; gambar album kepada 1400 piksel dan sasaran 300 KB.

Kebenaran setiap level ada dalam `src/roles.js`.

- Ahli yang ada anak atau pasangan dalam pokok tidak boleh dibuang sebelum mereka dipindahkan.
- PIN salah 5 kali dari sambungan yang sama akan disekat selama 15 minit.

## Untuk pembangun

Perlukan Node 22.

```sh
npm install
cp .dev.vars.example .dev.vars   # isi tiga PIN 6 digit
npm run dev
npm test
```

`src/` ialah Worker (API dan PIN), `public/` ialah apps tanpa langkah build. Jadual D1 dicipta sendiri pada permintaan pertama.

Fon El Messiri dan Figtree dilesenkan di bawah SIL Open Font License; lihat `public/fonts/`.

Setiap kali fail dalam `public/` berubah, naikkan versi dalam `public/sw.js` dan `public/versi.js` serentak. Apps yang sedang terbuka kemudian menunjukkan bar **Kemas kini**.
