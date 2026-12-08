// Sign 5 of docs/SECURITY-5-SIGNS.md on Hostinger: "files or code you never put there".
// Cloudflare has no folder anyone can drop a file into; Hostinger does. Every scheduled run:
//  1. App folder: every file's SHA-256 is compared with the list recorded when this version started
//     (a new deploy records a new list). Any added, changed or removed file emails the owners.
//  2. Photo folder: anything that is not a real JPG/PNG/WebP/GIF image (checked by its first bytes) emails the owners.
//  3. Extra folders in WATCH_DIRS (e.g. public_html), hourly: new or changed .php/.phtml/.htaccess/.js files
//     (the usual "web shell" signs) email the owners.
// The lists are kept in the database (site_state), not next to the files, so a dropped file cannot rewrite them.
import { createHash } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import type { Env } from '../../src/env';
import { getState, onceEvery, securityAlert, setState } from '../../src/lib/watch';

declare const __PBT_BUILD__: string;
const BUILD = typeof __PBT_BUILD__ === 'string' ? __PBT_BUILD__ : 'dev';
const MAX_FILES = 50_000;

async function sha256(file: string) {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk as Buffer);
  return h.digest('hex');
}

/** Files under dir (relative paths), skipping folders that are not ours to judge. */
type Entry = { rel: string; size: number; mtime: number; ctime: number; link?: string };
async function walk(dir: string, skip: (rel: string) => boolean, limit = MAX_FILES): Promise<Entry[]> {
  const out: Entry[] = [];
  const stack = [''];
  while (stack.length && out.length < limit) {
    const rel = stack.pop()!;
    let ents;
    try { ents = await fs.readdir(path.join(dir, rel), { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (skip(r)) continue;
      if (e.isDirectory()) stack.push(r);
      else if (e.isFile()) {
        const st = await fs.stat(path.join(dir, r)).catch(() => null);
        if (st) out.push({ rel: r, size: st.size, mtime: Math.floor(st.mtimeMs), ctime: Math.floor(st.ctimeMs) });
      } else if (e.isSymbolicLink()) {
        // a link is never part of the site: recorded so a planted one is reported
        const to = await fs.readlink(path.join(dir, r)).catch(() => '?');
        out.push({ rel: r, size: -1, mtime: 0, ctime: 0, link: to });
      }
      if (out.length >= limit) break;
    }
  }
  return out;
}

type Diff = { added: string[]; changed: string[]; removed: string[] };
const diffOf = (before: Record<string, string>, now: Record<string, string>): Diff => ({
  added: Object.keys(now).filter((k) => !(k in before)),
  changed: Object.keys(now).filter((k) => k in before && before[k] !== now[k]),
  removed: Object.keys(before).filter((k) => !(k in now)),
});
const empty = (d: Diff) => !d.added.length && !d.changed.length && !d.removed.length;
const listOf = (d: Diff) => [...d.added.map((f) => `new: ${f}`), ...d.changed.map((f) => `changed: ${f}`), ...d.removed.map((f) => `removed: ${f}`)].slice(0, 25).join('\n');

async function report(env: Env, what: string, d: Diff, advice: string) {
  const sig = createHash('sha256').update(JSON.stringify(d)).digest('hex').slice(0, 16);
  if (!(await onceEvery(env, `alert:files:${sig}`, 24 * 3600))) return;
  await securityAlert(env, 'owners', `Files changed on the website server (${what})`,
    `The website checks its own files every few minutes. These changed without a new version being installed:\n\n${listOf(d)}\n\n${advice}`);
}

const isImage = (b: Buffer) =>
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || // JPG
  (b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG') ||
  (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') ||
  b.subarray(0, 4).toString('latin1') === 'GIF8';

export async function checkFiles(env: Env, log: (o: Record<string, unknown>) => void) {
  const appDir = path.dirname(process.argv[1] ?? '.');
  const mediaDir = process.env.MEDIA_DIR ? path.resolve(process.env.MEDIA_DIR) : '';

  // 1. the app folder (small: the server file and its package.json)
  // everything is checked, hidden files (.htaccess, .user.ini) included; only logs and the restart folder are skipped
  const skipApp = (r: string) => r === 'node_modules' || r.endsWith('.log') || r === 'tmp' || (!!mediaDir && path.resolve(appDir, r) === mediaDir);
  const files = await walk(appDir, skipApp, 2000);
  const now: Record<string, string> = {};
  for (const f of files) now[f.rel] = f.link !== undefined ? `link:${f.link}` : await sha256(path.join(appDir, f.rel));
  const prev = await getState(env, 'files:app').catch(() => null);
  let base: { build: string; files: Record<string, string> } | null = null;
  try { base = prev ? JSON.parse(prev.value) : null; } catch { base = null; }
  if (!base || base.build !== BUILD) {
    await setState(env, 'files:app', JSON.stringify({ build: BUILD, files: now })); // a new version was installed
    log({ event: 'file_list_recorded', build: BUILD, files: files.length, folder: appDir });
  } else {
    const d = diffOf(base.files, now);
    if (!empty(d)) {
      log({ event: 'app_files_changed', ...d });
      await report(env, 'app folder', d, 'If your web developer did not just change these, someone may have access to the hosting account: change the Hostinger password, turn on its 2-step login, and ask your web developer to check the server. Re-installing the site puts the right files back.');
    }
  }

  // 2. the photo folder: images only (every file, every run: reading 16 bytes each is quick)
  if (mediaDir) {
    const media = await walk(mediaDir, (r) => path.basename(r).startsWith('.tmp-'));
    const bad: string[] = [];
    for (const f of media) {
      if (f.link !== undefined) { bad.push(`${f.rel} (a link)`); continue; }
      const fh = await fs.open(path.join(mediaDir, f.rel), 'r').catch(() => null);
      if (!fh) continue;
      const head = Buffer.alloc(16);
      await fh.read(head, 0, 16, 0).finally(() => fh.close());
      if (!/\.(webp|jpe?g|png|gif)$/i.test(f.rel) || !isImage(head)) bad.push(f.rel);
    }
    if (bad.length) {
      log({ event: 'media_not_images', files: bad.slice(0, 25) });
      await report(env, 'photo folder', { added: bad, changed: [], removed: [] }, 'Only photos uploaded through the admin belong there, and the website never runs files from it. Ask your web developer to look at and delete these files.');
    }
  }

  // 3. extra folders (hourly): new or changed code files
  const extra = (process.env.WATCH_DIRS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (extra.length && (await onceEvery(env, 'files:watch_run', 3600))) {
    for (const dir of extra) {
      const key = `files:watch:${createHash('sha256').update(path.resolve(dir)).digest('hex').slice(0, 12)}`;
      const list = await walk(path.resolve(dir), (r) => /(^|\/)(node_modules|\.git|cache|wp-content\/(uploads|cache|updraft))$/.test(r));
      const sig: Record<string, string> = {};
      for (const f of list) if (f.link !== undefined || /\.(php\d?|phtml|phar|htaccess|js|cgi|pl|py|sh)$/i.test(f.rel) || /^\.(htaccess|user\.ini)$/.test(path.basename(f.rel))) sig[f.rel] = f.link !== undefined ? `link:${f.link}` : `${f.size}:${f.mtime}:${f.ctime}`; // ctime cannot be set back by hand
      const p = await getState(env, key).catch(() => null);
      if (!p) { await setState(env, key, JSON.stringify(sig)); continue; }
      let before: Record<string, string> = {};
      try { before = JSON.parse(p.value); } catch { /* start again */ }
      const d = diffOf(before, sig);
      if (!empty(d)) {
        log({ event: 'watched_files_changed', dir, added: d.added.length, changed: d.changed.length, removed: d.removed.length });
        await report(env, path.basename(dir), d, 'A plugin or theme update can do this. If nobody updated anything, ask your web developer to check these files.');
      }
      await setState(env, key, JSON.stringify(sig));
    }
  }
}
