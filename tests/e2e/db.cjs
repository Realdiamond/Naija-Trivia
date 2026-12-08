// Shared helpers for the browser tests: the site address and SQL on the test database.
// Default: `wrangler dev` (http://localhost:8787) and its local D1 (run the tests from the folder where wrangler dev runs).
// Hostinger version: BASE=http://localhost:8788 SQL_CMD="node hostinger/.test-build/sql-cli.mjs" (MariaDB, same SQL).
const { execFileSync } = require('node:child_process');

const BASE = process.env.BASE || 'http://localhost:8787';
/** Runs SQL (SQLite wording, one or more statements); returns the rows of the first statement, like wrangler. */
const sql = (q) => {
  if (process.env.SQL_CMD) return JSON.parse(execFileSync('sh', ['-c', process.env.SQL_CMD], { input: q, stdio: ['pipe', 'pipe', 'inherit'] }).toString() || '[]');
  return JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
};
module.exports = { BASE, sql };
