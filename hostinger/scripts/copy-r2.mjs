// Copies the photos from Cloudflare R2 into the Hostinger photo folder (MEDIA_DIR), for every photo the database
// lists (media.r2_key and media.thumb_key). Run after copy-d1.mjs. Files already there are skipped, so it can be run again.
//
//   MEDIA_DIR=… DB_USER=… DB_PASSWORD=… DB_NAME=… node hostinger/scripts/copy-r2.mjs --remote
//   … --local --persist-to /path/.wrangler/state
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
if (has('--remote') === has('--local')) { console.error('Say --remote (live R2) or --local'); process.exit(2); }
const where = has('--remote') ? ['--remote'] : ['--local', ...(val('--persist-to') ? ['--persist-to', val('--persist-to')] : [])];
const bucket = val('--bucket') ?? 'potterybytolu-media';
const E = process.env;
if (!E.MEDIA_DIR) { console.error('Set MEDIA_DIR (the photo folder, outside public_html)'); process.exit(2); }
const media = path.resolve(E.MEDIA_DIR);
mkdirSync(media, { recursive: true, mode: 0o700 });

const conn = await mysql.createConnection({
  host: E.DB_SOCKET ? undefined : (E.DB_HOST || '127.0.0.1'), port: Number(E.DB_PORT || 3306), socketPath: E.DB_SOCKET,
  user: E.DB_USER, password: E.DB_PASSWORD, database: E.DB_NAME,
});
// the photos and their smaller copies (thumb_key, e.g. w800/…)
const [rows] = await conn.query('SELECT r2_key FROM media WHERE r2_key IS NOT NULL UNION SELECT thumb_key FROM media WHERE thumb_key IS NOT NULL ORDER BY 1');
await conn.end();

const safe = (k) => typeof k === 'string' && k.length < 512 && !k.startsWith('/') && !k.includes('\\') && !k.includes('\0') &&
  k.split('/').every((s) => s && s !== '.' && s !== '..');
let got = 0, skipped = 0;
const failed = [];
for (const { r2_key: key } of rows) {
  if (!safe(key)) { failed.push(`${key}: unsafe name, skipped`); continue; }
  const file = path.join(media, key);
  if (!file.startsWith(media + path.sep)) { failed.push(`${key}: outside the folder, skipped`); continue; }
  if (existsSync(file) && statSync(file).size > 0) { skipped++; continue; }
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = path.join(path.dirname(file), `.tmp-copy-${process.pid}`);
  try {
    execFileSync('npx', ['wrangler', 'r2', 'object', 'get', `${bucket}/${key}`, ...where, '--file', tmp], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    chmodSync(tmp, 0o600);
    renameSync(tmp, file);
    got++;
  } catch (e) {
    failed.push(`${key}: ${String(e.stderr || e.message).split('\n').find((l) => l.trim()) ?? 'failed'}`.slice(0, 200));
  }
}
console.log(`${got} photos copied, ${skipped} already there, ${failed.length} not copied`);
if (failed.length) { console.log(failed.join('\n')); process.exit(1); }
