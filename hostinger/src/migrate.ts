// Creates and updates the MariaDB tables when the app starts (hostinger/schema/*.sql, in order, each once).
// Cloudflare's migrations/ folder stays the source of truth: every new D1 migration gets a MariaDB twin here.
import type { Pool } from 'mysql2/promise';
import base from '../schema/0001_base.sql';
import daysOff from '../schema/0002_days_off.sql';
import orderNamesSiteLog from '../schema/0003_order_names_site_log.sql';
import { ensureSession } from './d1';

export const MIGRATIONS: { name: string; sql: string }[] = [
  { name: '0001_base', sql: base },
  { name: '0002_days_off', sql: daysOff },
  { name: '0003_order_names_site_log', sql: orderNamesSiteLog },
];

/** Splits a migration file into statements. Rule for these files: no ";" or "--" inside a quoted text value. */
export const statements = (sql: string) =>
  sql.split('\n').map((l) => l.replace(/--.*$/, '').trimEnd()).join('\n')
    .split(/;\s*(?:\n|$)/).map((s) => s.trim()).filter(Boolean);

export async function migrate(pool: Pool, log: (o: Record<string, unknown>) => void): Promise<number> {
  const conn = await pool.getConnection();
  try {
    await ensureSession(conn);
    const [l] = (await conn.query("SELECT GET_LOCK(CONCAT(DATABASE(), '.pbt_migrate'), 60) AS l")) as unknown as [{ l: number }[]];
    if (Number(l[0]?.l) !== 1) throw new Error('another copy of the app is updating the database');
    try {
      await conn.query('CREATE TABLE IF NOT EXISTS _pbt_migrations (name VARCHAR(191) PRIMARY KEY, applied_at VARCHAR(32) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin');
      const [done] = (await conn.query('SELECT name FROM _pbt_migrations')) as unknown as [{ name: string }[]];
      const have = new Set(done.map((r) => r.name));
      let n = 0;
      for (const m of MIGRATIONS) {
        if (have.has(m.name)) continue;
        for (const s of statements(m.sql)) await conn.query(s);
        await conn.query('INSERT INTO _pbt_migrations (name, applied_at) VALUES (?, ?)', [m.name, new Date().toISOString()]);
        log({ event: 'migration_applied', name: m.name });
        n++;
      }
      return n;
    } finally { await conn.query("DO RELEASE_LOCK(CONCAT(DATABASE(), '.pbt_migrate'))").catch(() => {}); }
  } finally { conn.release(); }
}
