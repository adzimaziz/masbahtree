/** Notifikasi pengumuman untuk phone ini. Pilihan "off" kekal walaupun orang lain masuk di phone yang sama. */
const CHOICE = 'notifikasi';

export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const stored = () => {
  try {
    return localStorage.getItem(CHOICE);
  } catch {
    return null;
  }
};

const store = (value) => {
  try {
    localStorage.setItem(CHOICE, value);
  } catch {
    // Tanpa storan, pilihan kembali kepada kebenaran yang diberi kepada pelayar.
  }
};

/** 'tiada' | 'tanya' | 'disekat' | 'hidup' | 'mati' */
export function status() {
  if (!supported()) return 'tiada';
  if (Notification.permission === 'denied') return 'disekat';
  if (Notification.permission === 'default') return 'tanya';
  return stored() === 'off' ? 'mati' : 'hidup';
}

/** Daftar phone ini di server. Dipanggil semula setiap kali masuk supaya pemiliknya sentiasa betul. */
export async function register(api, key) {
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: key };
  let subscription;
  try {
    subscription = await pushManager.subscribe(options);
  } catch (error) {
    // Langganan lama dengan kunci lain mesti dibuang dahulu.
    const old = await pushManager.getSubscription();
    if (!old) throw error;
    await old.unsubscribe();
    subscription = await pushManager.subscribe(options);
  }
  await api('POST', 'subs', subscription.toJSON());
}

/** Mesti dipanggil terus daripada ketikan butang, kerana pelayar hanya bertanya ketika itu. */
export async function turnOn(api, key) {
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') return false;
  await register(api, key);
  store('on');
  // Contoh serta-merta, supaya orang itu nampak rupa notifikasi apps ini.
  const registration = await navigator.serviceWorker.ready;
  await registration
    .showNotification('Notifikasi sudah hidup', {
      body: 'Pengumuman keluarga akan sampai di sini.',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: 'hidup',
      lang: 'ms',
    })
    .catch(console.error);
  return true;
}

async function drop(api) {
  if (!supported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await api('DELETE', 'subs', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}

export async function turnOff(api) {
  await drop(api);
  store('off');
}

/** Selepas log keluar, phone ini tidak lagi menerima pengumuman sehingga seseorang masuk semula. */
export const forget = drop;
