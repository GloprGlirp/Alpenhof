// Speicherung: Postgres (wenn DATABASE_URL gesetzt, eigene Tabelle – passt in eine bestehende DB)
// sonst JSON-Dateien in ./data (auf Render Free nicht dauerhaft!)
import fs from 'fs/promises';
import path from 'path';

const DATA_DIR = path.resolve('data');
let pool = null;

export async function initStore() {
  if (process.env.DATABASE_URL) {
    const pg = (await import('pg')).default;
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false }, max: 3 });
    await pool.query(`CREATE TABLE IF NOT EXISTS alpenhof_rooms (
      code TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    console.log('[store] Postgres aktiv (Tabelle alpenhof_rooms)');
  } else {
    await fs.mkdir(DATA_DIR, { recursive: true });
    console.log('[store] JSON-Dateien in', DATA_DIR);
  }
}

const safeCode = (c) => /^[A-Z0-9]{6}$/.test(c);

export async function loadRoom(code) {
  if (!safeCode(code)) return null;
  if (pool) {
    const r = await pool.query('SELECT data FROM alpenhof_rooms WHERE code=$1', [code]);
    return r.rows[0]?.data ?? null;
  }
  try { return JSON.parse(await fs.readFile(path.join(DATA_DIR, code + '.json'), 'utf8')); } catch { return null; }
}

export async function saveRoom(code, data) {
  if (!safeCode(code)) return;
  if (pool) {
    await pool.query(`INSERT INTO alpenhof_rooms (code, data, updated_at) VALUES ($1,$2,now())
      ON CONFLICT (code) DO UPDATE SET data=EXCLUDED.data, updated_at=now()`, [code, data]);
    return;
  }
  const tmp = path.join(DATA_DIR, code + '.json.tmp');
  await fs.writeFile(tmp, JSON.stringify(data));
  await fs.rename(tmp, path.join(DATA_DIR, code + '.json'));
}

export async function listSavedRooms() {
  if (pool) {
    const r = await pool.query(`SELECT code, data->>'name' AS name, (data->>'public')::bool AS public FROM alpenhof_rooms
      WHERE updated_at > now() - interval '30 days' ORDER BY updated_at DESC LIMIT 50`);
    return r.rows;
  }
  const out = [];
  for (const f of (await fs.readdir(DATA_DIR)).filter((f) => f.endsWith('.json')).slice(0, 200)) {
    try { const d = JSON.parse(await fs.readFile(path.join(DATA_DIR, f), 'utf8')); out.push({ code: d.code, name: d.name, public: d.public }); } catch {}
  }
  return out.slice(0, 50);
}
