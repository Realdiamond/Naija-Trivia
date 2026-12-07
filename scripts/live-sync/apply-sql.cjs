// Runs import.sql against a remote database in small batches (used when `wrangler d1 execute --file` cannot upload).
// Statements are kept in order; it stops at the first batch that fails. Usage: node apply-sql.cjs production [import.sql]
const { execFileSync } = require('child_process'); const fs = require('fs');
const env = process.argv[2], file = process.argv[3] || __dirname + '/import.sql';
// bigger batches are much faster (each call has a fixed cost); keep well under the 128 KB command-line limit
const MAX_CHARS = Number(process.env.BATCH_CHARS || 9000), MAX_STMTS = Number(process.env.BATCH_STMTS || 25);
if (!['production', 'preview'].includes(env)) { console.error('say which database: production or preview'); process.exit(1); }
const stmts = []; let cur = '';
for (const line of fs.readFileSync(file, 'utf8').split('\n')) { if (!line.trim() && !cur) continue; cur += (cur ? '\n' : '') + line; if (line.trimEnd().endsWith(';')) { stmts.push(cur); cur = ''; } }
if (cur.trim()) { console.error('the file does not end with a complete statement'); process.exit(1); }
const batches = []; let b = [], size = 0;
for (const s of stmts) { if (b.length && (size + s.length > MAX_CHARS || b.length >= MAX_STMTS)) { batches.push(b); b = []; size = 0; } b.push(s); size += s.length; }
if (b.length) batches.push(b);
console.log(`${stmts.length} statements in ${batches.length} batches → ${env}`);
batches.forEach((batch, i) => {
  try { execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--remote', '--env', env, '--json', '--command', batch.join('\n')], { cwd: __dirname + '/../..', stdio: ['ignore', 'pipe', 'pipe'], env: process.env, maxBuffer: 1 << 26 }); process.stdout.write('.'); }
  catch (e) { console.error(`\nbatch ${i + 1} of ${batches.length} failed (statements ${batches.slice(0, i).flat().length + 1}…): ` + String(e.stderr || e.message).replace(/'[^']*'/g, "'…'").slice(0, 400)); process.exit(1); }
});
console.log('\nall batches applied');
