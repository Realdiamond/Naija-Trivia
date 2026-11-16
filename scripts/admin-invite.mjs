// Creates a one-time link that lets someone choose their admin password (valid 7 days, single use).
// Usage: node scripts/admin-invite.mjs --email tolu@potterybytolu.com --name Tolu --site https://example.com [--env preview --remote]
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((a) => {
  const [k, ...v] = a.trim().split(' ');
  return [k, v.join(' ') || true];
}));
if (!args.email || !args.name || !args.site) {
  console.error('Usage: --email <email> --name <name> --site <https://site> [--env preview] [--remote]');
  process.exit(1);
}
const token = randomBytes(32).toString('hex');
const hash = createHash('sha256').update(token).digest('hex');
const expires = new Date(Date.now() + 7 * 86400_000).toISOString();
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sql = `INSERT INTO admin_setup_tokens (token_hash, email, name, expires_at) VALUES (${q(hash)}, ${q(args.email.toLowerCase())}, ${q(args.name)}, ${q(expires)});`;
const wranglerArgs = ['wrangler', 'd1', 'execute', 'DB', '--command', sql, args.remote ? '--remote' : '--local'];
if (args.env) wranglerArgs.push('--env', args.env);
execFileSync('npx', wranglerArgs, { stdio: ['ignore', 'ignore', 'inherit'] });
console.log(`${args.site.replace(/\/$/, '')}/admin/setup?token=${token}`);
