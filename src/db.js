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
];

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
  const fresh = [...crypto.getRandomValues(new Uint8Array(32))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  await db.prepare(`INSERT OR IGNORE INTO settings VALUES ('session_secret', ?)`).bind(fresh).run();
  return db.prepare(`SELECT value FROM settings WHERE key = 'session_secret'`).first('value');
}
