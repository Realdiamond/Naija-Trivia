// Makes 800px-wide WebP copies of large images (content/media → content/media-800/), using the
// pre-installed Chromium to resize (no native image library needed). Run once; output is committed.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const SRC = 'content/media', OUT = 'content/media-800', MAX = 800;

const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : f.endsWith('.webp') && files.push(p); } })(SRC);

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
let made = 0;
for (const file of files) {
  const rel = path.relative(SRC, file);
  const dest = path.join(OUT, rel);
  if (fs.existsSync(dest)) continue;
  const b64 = fs.readFileSync(file).toString('base64');
  const out = await page.evaluate(async ({ b64, max }) => {
    const img = new Image();
    img.src = `data:image/webp;base64,${b64}`;
    await img.decode();
    if (img.naturalWidth <= max * 1.15) return null; // already small enough
    const w = max, h = Math.round((img.naturalHeight * max) / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.82));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { data: btoa(s), w, h };
  }, { b64, max: MAX });
  if (!out) continue;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(out.data, 'base64'));
  made++;
}
await browser.close();
console.log(`made ${made} thumbnails in ${OUT}`);
