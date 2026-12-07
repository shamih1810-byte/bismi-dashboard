import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '..', 'migrations');

function shouldUseSsl(databaseUrl, databaseSsl, nodeEnv) {
  if (databaseSsl === 'true') return true;
  if (databaseSsl === 'false') return false;
  if (nodeEnv === 'production') return true;
  if (databaseUrl && /sslmode=require/i.test(databaseUrl)) return true;
  return false;
}

/**
 * Create a PostgreSQL database adapter backed by `pg` (when DATABASE_URL is provided)
 * or `@electric-sql/pglite` (for local development/tests without a Postgres daemon).
 */
export async function createDb(options = {}) {
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL ?? '';
  const databaseSsl = options.databaseSsl ?? process.env.DATABASE_SSL ?? '';
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const allowEmbeddedPg =
    options.allowEmbeddedPg ??
    (process.env.ALLOW_EMBEDDED_PG !== 'false' && nodeEnv !== 'production');
  const pgliteDir =
    options.pgliteDir ??
    process.env.PGLITE_DIR ??
    path.resolve(__dirname, '..', '.pgdata');

  if (databaseUrl) {
    const useSsl = shouldUseSsl(databaseUrl, databaseSsl, nodeEnv);
    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
    });

    return {
      driver: 'pg',
      async query(text, params = []) {
        return pool.query(text, params);
      },
      async exec(sql) {
        return pool.query(sql);
      },
      async withTransaction(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await fn({
            query: (text, params = []) => client.query(text, params),
          });
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
  }

  if (!allowEmbeddedPg) {
    throw new Error(
      'DATABASE_URL is required when ALLOW_EMBEDDED_PG is disabled or NODE_ENV=production.'
    );
  }

  const { PGlite } = await import('@electric-sql/pglite');
  if (pgliteDir !== 'memory://') {
    await fs.mkdir(pgliteDir, { recursive: true });
  }
  const pglite = new PGlite(pgliteDir);

  return {
    driver: 'pglite',
    async query(text, params = []) {
      return pglite.query(text, params);
    },
    async exec(sql) {
      return pglite.exec(sql);
    },
    async withTransaction(fn) {
      return pglite.transaction((tx) =>
        fn({
          query: (text, params = []) => tx.query(text, params),
        })
      );
    },
    async close() {
      await pglite.close();
    },
  };
}

/**
 * Apply pending SQL files from migrations/ in sorted filename order.
 */
export async function runMigrations(db, migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = (await fs.readdir(migrationsDir))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedRes = await db.query('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRes.rows.map((r) => r.version));

  const newlyApplied = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    await db.exec(sql);
    await db.query(
      'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
      [file]
    );
    newlyApplied.push(file);
  }
  return newlyApplied;
}
