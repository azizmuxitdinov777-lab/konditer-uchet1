// Слой доступа к БД.
// В продакшене — PostgreSQL (DATABASE_URL). Локально без DATABASE_URL — встроенный PGlite (Postgres в WASM),
// данные лежат в папке .data/ — ничего ставить не нужно.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
let impl;

const NUMERIC = 1700, INT8 = 20, DATE = 1082;

export async function initDb() {
  if (process.env.DATABASE_URL) {
    const pg = (await import('pg')).default;
    pg.types.setTypeParser(NUMERIC, v => (v === null ? null : parseFloat(v)));
    pg.types.setTypeParser(INT8, v => (v === null ? null : parseInt(v, 10)));
    pg.types.setTypeParser(DATE, v => v);
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    // DB_SCHEMA — отдельная схема, если база общая с другим приложением.
    const schemaName = (process.env.DB_SCHEMA || '').replace(/[^a-z0-9_]/gi, '');
    if (schemaName) {
      await pool.query(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);
      pool.on('connect', c => { c.query(`SET search_path TO ${schemaName}, public`); });
    }
    const wrap = c => ({ query: (t, p) => c.query(t, p).then(r => r.rows) });
    impl = {
      kind: 'postgres',
      query: (t, p) => pool.query(t, p).then(r => r.rows),
      exec: t => pool.query(t),
      tx: async fn => {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const res = await fn(wrap(c));
          await c.query('COMMIT');
          return res;
        } catch (e) {
          await c.query('ROLLBACK').catch(() => {});
          throw e;
        } finally {
          c.release();
        }
      },
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = process.env.PGLITE_DIR || path.join(here, '..', '.data', 'pg');
    (await import('node:fs')).mkdirSync(dir, { recursive: true });
    const db = new PGlite(dir, {
      parsers: {
        [NUMERIC]: v => (v === null ? null : parseFloat(v)),
        [INT8]: v => (v === null ? null : parseInt(v, 10)),
        [DATE]: v => v,
      },
    });
    await db.waitReady;
    impl = {
      kind: 'pglite',
      query: (t, p) => db.query(t, p).then(r => r.rows),
      exec: t => db.exec(t),
      tx: fn => db.transaction(tx => fn({ query: (t, p) => tx.query(t, p).then(r => r.rows) })),
    };
  }
  const schema = await readFile(path.join(here, 'schema.sql'), 'utf8');
  await impl.exec(schema);
  return impl.kind;
}

export const q = (text, params) => impl.query(text, params);
export const one = async (text, params) => (await impl.query(text, params))[0] || null;
export const tx = fn => impl.tx(fn);
