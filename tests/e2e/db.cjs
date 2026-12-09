// Shared helpers for the browser tests: the site address and SQL on the test database.
// Default: `wrangler dev` (http://localhost:8787) and its local D1 (run the tests from the folder where wrangler dev runs).
// Hostinger version: BASE=http://localhost:8788 SQL_CMD="node hostinger/.test-build/sql-cli.mjs" (MariaDB, same SQL).
// Preview site:      BASE=https://…workers.dev D1_REMOTE=<preview database id> (through the Cloudflare API; never the live database).
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const REMOTE = process.env.D1_REMOTE || '';
const ACCOUNT = process.env.CF_ACCOUNT || '651137e43fdf40dc1c0c2d695be1b8de';
let tmp = '';
function remote(q) {
  tmp = tmp || fs.mkdtempSync(path.join(os.tmpdir(), 'pbt-sql-'));
  fs.writeFileSync(path.join(tmp, 'q.json'), JSON.stringify({ sql: q }));
  let out;
  for (let i = 0; ; i++) { // the Cloudflare API asks callers to slow down (code 971): wait and try again
    out = JSON.parse(execFileSync('curl', ['-s', '-H', 'Authorization: Bearer placeholder', '-H', 'Content-Type: application/json', '--data', '@' + path.join(tmp, 'q.json'),
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${REMOTE}/query`]).toString());
    execFileSync('sleep', ['1.2']);
    if (out.success || i >= 6 || !(out.errors || []).some((e) => e.code === 971)) break;
    execFileSync('sleep', [String(10 * (i + 1))]);
  }
  if (!out.success) throw new Error('SQL failed: ' + JSON.stringify(out.errors) + ' | ' + q);
  return out.result[0].results;
}

const BASE = process.env.BASE || 'http://localhost:8787';
/** Runs SQL (SQLite wording, one or more statements); returns the rows of the first statement, like wrangler. */
const sql = (q) => {
  if (REMOTE) return remote(q);
  if (process.env.SQL_CMD) return JSON.parse(execFileSync('sh', ['-c', process.env.SQL_CMD], { input: q, stdio: ['pipe', 'pipe', 'inherit'] }).toString() || '[]');
  return JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
};
module.exports = { BASE, sql };
