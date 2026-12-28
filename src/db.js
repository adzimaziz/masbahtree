// Jadual dicipta oleh Worker sendiri supaya deploy tidak perlukan langkah migrasi.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS attempts (id INTEGER PRIMARY KEY, who TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS attempts_at ON attempts (at)`,
  `CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, born INTEGER,
    parent TEXT, spouse TEXT, photo TEXT,
    owner TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, data BLOB NOT NULL,
    owner TEXT NOT NULL, created INTEGER NOT NULL)`,
  // PIN peribadi. Jadual berasingan supaya PIN tidak pernah terbawa bersama maklumat ahli.
  `CREATE TABLE IF NOT EXISTS pins (person TEXT PRIMARY KEY, pin TEXT NOT NULL UNIQUE, created INTEGER NOT NULL)`,
  // `guests`: tetamu masuk tanpa PIN, jadi admin memilih pengumuman yang mereka boleh baca.
  `CREATE TABLE IF NOT EXISTS notices (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, text TEXT NOT NULL,
    guests INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)`,
  // Phone yang membenarkan notifikasi. `seen` ialah masa pengumuman terakhir yang dihantar kepadanya.
  `CREATE TABLE IF NOT EXISTS subs (
    endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    role TEXT NOT NULL, person TEXT, seen INTEGER NOT NULL)`,
];

// Lajur yang ditambah selepas apps mula digunakan. Tambah di hujung sahaja; data lama kekal.
const ADDED_COLUMNS = {
  phone: `TEXT NOT NULL DEFAULT ''`,
  address: `TEXT NOT NULL DEFAULT ''`,
  note: `TEXT NOT NULL DEFAULT ''`,
  // Status hidup, tahun meninggal, dan perkahwinan dengan `spouse` yang sudah berakhir.
  dead: 'INTEGER NOT NULL DEFAULT 0',
  died: 'INTEGER',
  divorced: 'INTEGER NOT NULL DEFAULT 0',
  // Sub-admin yang dipilih oleh admin; lihat `siblings` dalam public/tree.js.
  subadmin: 'INTEGER NOT NULL DEFAULT 0',
  // Anak `parent` seorang sahaja, daripada perkahwinan lama. `former` ialah nama ibu atau bapa yang seorang lagi.
  outside: 'INTEGER NOT NULL DEFAULT 0',
  former: `TEXT NOT NULL DEFAULT ''`,
  // Tanda "Developer" pada gambar. Tiada kebenaran tambahan.
  developer: 'INTEGER NOT NULL DEFAULT 0',
};

const ready = new WeakMap();

/** Sediakan jadual sekali bagi setiap instance, dan pulangkan rahsia sesi. */
export function prepare(db) {
  if (!ready.has(db)) {
    const job = setup(db).catch((error) => {
      ready.delete(db);
      throw error;
    });
    ready.set(db, job);
  }
  return ready.get(db);
}

async function setup(db) {
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
  await addColumns(db);
  const fresh = [...crypto.getRandomValues(new Uint8Array(32))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  await db.prepare(`INSERT OR IGNORE INTO settings VALUES ('session_secret', ?)`).bind(fresh).run();
  return db.prepare(`SELECT value FROM settings WHERE key = 'session_secret'`).first('value');
}

async function addColumns(db) {
  const { results } = await db.prepare('PRAGMA table_info(people)').all();
  const existing = new Set(results.map((column) => column.name));
  for (const [name, type] of Object.entries(ADDED_COLUMNS)) {
    if (existing.has(name)) continue;
    try {
      await db.prepare(`ALTER TABLE people ADD COLUMN ${name} ${type}`).run();
    } catch (error) {
      // Instance lain mungkin baru menambah lajur yang sama.
      if (!/duplicate column/i.test(error.message)) throw error;
    }
  }
}
