// Test helper (never deployed): runs SQLite-worded SQL from stdin on the MariaDB test database through the same
// translator and D1 adapter the server uses, and prints the first statement's rows as JSON (like `wrangler d1 execute`).
// Used by tests/e2e/db.cjs when SQL_CMD points here. Refuses to run on anything but a local database.
import { createD1, createPool, dbConfigFromEnv } from '../src/db';

/** Splits on ";" outside quotes and comments. */
export function splitSql(text: string): string[] {
  const out: string[] = [];
  let cur = '', q: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { cur += ch; if (ch === q) { if (text[i + 1] === q) { cur += text[++i]; } else q = null; } continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; cur += ch; continue; }
    if (ch === '-' && text[i + 1] === '-') { while (i < text.length && text[i] !== '\n') i++; cur += '\n'; continue; }
    if (ch === ';') { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

async function main() {
  const cfg = dbConfigFromEnv({ DB_HOST: '127.0.0.1', DB_USER: 'pbt', DB_PASSWORD: 'local-test-only', DB_NAME: 'pbt_e2e', ...process.env });
  if (!['127.0.0.1', 'localhost', '::1'].includes(cfg.host ?? '') && !cfg.socketPath) throw new Error('sql-cli only runs on a local test database');
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  const pool = createPool({ ...cfg, connectionLimit: 1 });
  try {
    const db = createD1(pool);
    let first: unknown[] | null = null;
    for (const s of splitSql(Buffer.concat(chunks).toString('utf8'))) {
      const r = await db.prepare(s).all();
      if (first === null) first = r.results;
    }
    process.stdout.write(JSON.stringify(first ?? []));
  } finally { await pool.end(); }
}

if (process.argv[1]?.endsWith('sql-cli.mjs')) main().catch((e) => { console.error(String(e.message ?? e)); process.exit(1); });
