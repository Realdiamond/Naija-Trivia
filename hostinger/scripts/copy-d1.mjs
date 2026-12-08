// Copies every row from the Cloudflare D1 database into the MariaDB database (run once when moving to Hostinger,
// and for tests). The MariaDB tables must already exist (start the server once, or run with --create).
//
//   DB_HOST=… DB_USER=… DB_PASSWORD=… DB_NAME=… node hostinger/scripts/copy-d1.mjs --remote            (the live D1)
//   … node hostinger/scripts/copy-d1.mjs --local --persist-to /path/.wrangler/state                    (a local copy)
//   add --replace to empty the MariaDB tables first (asks no question: only use on a new or test database)
//
// Reads D1 with wrangler (which uses the Cloudflare login on this computer); the database password is only read
// from the environment and never printed. Rows that MariaDB refuses are listed at the end, by table and id only.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
if (has('--remote') === has('--local')) { console.error('Say --remote (live D1) or --local'); process.exit(2); }
const where = has('--remote') ? ['--remote', '--env', val('--env') ?? 'production'] : ['--local', ...(val('--persist-to') ? ['--persist-to', val('--persist-to')] : [])];
const dbName = val('--d1') ?? (has('--remote') ? 'potterybytolu' : 'potterybytolu-local');

function d1(sql) {
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', dbName, ...where, '--json', '--command', sql], {
    cwd: root, maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'],
  }).toString();
  const parsed = JSON.parse(out.slice(out.indexOf('[')));
  return parsed[0].results;
}

const E = process.env;
const conn = await mysql.createConnection({
  host: E.DB_SOCKET ? undefined : (E.DB_HOST || '127.0.0.1'), port: Number(E.DB_PORT || 3306), socketPath: E.DB_SOCKET,
  user: E.DB_USER, password: E.DB_PASSWORD, database: E.DB_NAME, charset: 'utf8mb4_unicode_ci', timezone: 'Z',
  multipleStatements: false,
});
await conn.query("SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION,PIPES_AS_CONCAT', time_zone = '+00:00'");

const [cols] = await conn.query(
  `SELECT TABLE_NAME t, COLUMN_NAME c FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME NOT LIKE '\\_pbt%' AND EXTRA NOT LIKE '%GENERATED%'
   ORDER BY TABLE_NAME, ORDINAL_POSITION`);
const tables = new Map();
for (const r of cols) { if (!tables.has(r.t)) tables.set(r.t, []); tables.get(r.t).push(r.c); }
if (!tables.size) { console.error('No tables in the MariaDB database: start the server once first (it creates them).'); process.exit(1); }

const d1Tables = new Set(d1("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name));
const q = (n) => '`' + n.replace(/`/g, '``') + '`';
const failures = [];
const report = [];
await conn.query('SET FOREIGN_KEY_CHECKS = 0');
try {
  for (const [t, cs] of tables) {
    if (!d1Tables.has(t)) { report.push(`${t}: not in D1, skipped`); continue; }
    const d1Cols = new Set(d1(`SELECT name FROM pragma_table_info('${t.replace(/'/g, "''")}')`).map((r) => r.name));
    const use = cs.filter((c) => d1Cols.has(c));
    if (has('--replace')) await conn.query(`DELETE FROM ${q(t)}`);
    let copied = 0, offset = 0;
    const PAGE = 500;
    for (;;) {
      const rows = d1(`SELECT ${use.map((c) => `"${c}"`).join(', ')} FROM "${t}" ORDER BY rowid LIMIT ${PAGE} OFFSET ${offset}`);
      if (!rows.length) break;
      offset += rows.length;
      for (const r of rows) {
        try {
          await conn.query(`INSERT INTO ${q(t)} (${use.map(q).join(', ')}) VALUES (${use.map(() => '?').join(', ')})`, use.map((c) => r[c] ?? null));
          copied++;
        } catch (e) {
          failures.push(`${t} ${r.id ?? r.key ?? r.token_hash?.slice(0, 8) ?? ''}: ${String(e.code || e.message).slice(0, 120)}`);
        }
      }
      if (rows.length < PAGE) break;
    }
    // the next new id continues after the copied ones
    if (cs.includes('id')) {
      const [[m]] = await conn.query(`SELECT COALESCE(MAX(id), 0) + 1 AS n FROM ${q(t)}`);
      if (typeof m.n === 'number' || /^\d+$/.test(String(m.n))) await conn.query(`ALTER TABLE ${q(t)} AUTO_INCREMENT = ${Number(m.n)}`).catch(() => {});
    }
    report.push(`${t}: ${copied}${offset !== copied ? ` of ${offset}` : ''}`);
  }
} finally {
  await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  await conn.end();
}
console.log(report.join('\n'));
if (failures.length) { console.log(`\n${failures.length} rows were not copied:\n${failures.slice(0, 200).join('\n')}`); process.exit(1); }
console.log('\nAll rows copied.');
