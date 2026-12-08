// MariaDB connection pool for the Hostinger version.
import mysql from 'mysql2/promise';
import { ensureSession, MariaD1, SESSION } from './d1';

/**
 * Session settings every connection gets (SESSION, applied and checked in ./d1.ts before a connection is used):
 *  - PIPES_AS_CONCAT: '||' joins text, as in SQLite.
 *  - STRICT_ALL_TABLES: a value that does not fit is an error, never silently cut.
 *  - backslash escapes on (values are escaped for that mode), UTC, and utf8mb4 everywhere.
 */

const TEXT_TYPES = new Set(['STRING', 'VAR_STRING', 'VARCHAR', 'BLOB', 'TINY_BLOB', 'MEDIUM_BLOB', 'LONG_BLOB', 'JSON', 'ENUM', 'SET']);

export type DbConfig = { host: string; port?: number; user: string; password: string; database: string; socketPath?: string; connectionLimit?: number };

export function dbConfigFromEnv(env: NodeJS.ProcessEnv): DbConfig {
  const need = (k: string) => { const v = env[k]; if (!v) throw new Error(`Missing setting ${k} (see docs/HOSTINGER.md)`); return v; };
  return {
    host: env.DB_HOST || 'localhost', port: Number(env.DB_PORT || 3306), socketPath: env.DB_SOCKET || undefined,
    user: need('DB_USER'), password: need('DB_PASSWORD'), database: need('DB_NAME'),
    connectionLimit: Number(env.DB_CONNECTIONS || 5),
  };
}

export function createPool(cfg: DbConfig) {
  const pool = mysql.createPool({
    host: cfg.host, port: cfg.port, socketPath: cfg.socketPath, user: cfg.user, password: cfg.password, database: cfg.database,
    connectionLimit: cfg.connectionLimit ?? 5, waitForConnections: true, queueLimit: 200, maxIdle: 2, idleTimeout: 60_000,
    charset: 'utf8mb4_unicode_ci',
    timezone: 'Z',
    dateStrings: true, // dates stay text, as in SQLite
    decimalNumbers: true, // SUM() etc. come back as numbers, as in SQLite
    supportBigNumbers: true, bigNumberStrings: false,
    multipleStatements: false, // one statement per call: an injected "; DROP ..." can never run
    // Text columns compare exactly (utf8mb4_nopad_bin, like SQLite). mysql2 does not know that collation's number,
    // so text is decoded as UTF-8 here; only real binary data (charset 63) stays binary.
    typeCast(field, next) {
      if ((field as unknown as { characterSet?: number }).characterSet !== 63 && TEXT_TYPES.has(field.type)) return field.string('utf8');
      return next();
    },
    enableKeepAlive: true,
    connectTimeout: 10_000,
  });
  pool.pool.on('connection', (conn: { query: (sql: string) => void }) => { conn.query(SESSION); });
  return pool;
}

export function createD1(pool: mysql.Pool, log?: (o: Record<string, unknown>) => void) {
  return new MariaD1(pool, { log });
}

/** Startup check: the server is MariaDB with what the site needs. Returns the version text. */
export async function checkServer(pool: mysql.Pool): Promise<string> {
  const conn = await pool.getConnection();
  let v: string;
  try { await ensureSession(conn); v = String(((await conn.query('SELECT VERSION() v')) as unknown as [{ v: string }[]])[0][0].v); } finally { conn.release(); }
  if (!/MariaDB/i.test(v)) throw new Error(`This version needs MariaDB (Hostinger's MySQL databases are MariaDB); found ${v}`);
  const [maj, min] = v.split('.').map(Number);
  if (maj < 10 || (maj === 10 && min < 6)) throw new Error(`MariaDB 10.6 or newer is needed; found ${v}`);
  return v;
}
