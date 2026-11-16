// Upload content/media into the LOCAL R2 bucket used by `wrangler dev`.
// Production upload goes through the admin Media screen or `wrangler r2 object put --remote`.
import fs from 'node:fs';
import path from 'node:path';
import { getPlatformProxy } from 'wrangler';

const files = [];
function walk(d, prefix) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p, prefix) : /\.(webp|mp4)$/.test(f) && files.push([p, prefix]); } }
walk('content/media', '');
walk('content/media-800', 'w800/');
const { env, dispose } = await getPlatformProxy({ persist: true });
for (const [f, prefix] of files) {
  const key = prefix + path.relative(prefix ? 'content/media-800' : 'content/media', f).split(path.sep).join('/');
  await env.MEDIA.put(key, fs.readFileSync(f), { httpMetadata: { contentType: f.endsWith('.mp4') ? 'video/mp4' : 'image/webp' } });
}
await dispose();
console.log(`uploaded ${files.length} files to local R2`);
