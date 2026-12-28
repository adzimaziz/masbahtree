// Mesti sama dengan CACHE dalam sw.js; test/versi.test.js menyemaknya.
export const VERSION = 'rangka-v30';

const CHECK_MS = 5 * 60 * 1000;

/**
 * Panggil `onNew` apabila service worker versi lain mengambil alih halaman yang masih terbuka.
 * Halaman yang baru dibuka sudah pun memuatkan kod terkini, jadi versinya dibandingkan dahulu.
 */
export async function watchVersion(onNew) {
  const { serviceWorker } = navigator;
  if (!serviceWorker) return;
  serviceWorker.addEventListener('message', ({ data }) => {
    if (data?.version && data.version !== VERSION) onNew();
  });
  const registration = await serviceWorker.register('/sw.js');
  let checked = Date.now();
  // Apps di phone boleh terbuka berhari-hari, dan pelayar tidak menyemak versi baru sendiri dengan kerap.
  const check = () => {
    if (document.hidden || Date.now() - checked < CHECK_MS) return;
    checked = Date.now();
    registration.update().catch(() => {});
  };
  document.addEventListener('visibilitychange', check);
  setInterval(check, CHECK_MS);
}
