// Photo storage on disk, with the small part of Cloudflare R2's interface the site uses (get / put / head / delete).
// The folder must be OUTSIDE public_html: files are only ever served through the app's /media/ route, which checks
// the path, so nothing uploaded can be run by the web server.
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { randomBytes } from 'node:crypto';

const TYPES: Record<string, string> = {
  webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', avif: 'image/avif',
  pdf: 'application/pdf', txt: 'text/plain; charset=utf-8',
};
export const typeOf = (key: string) => TYPES[key.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';

type HttpMeta = { contentType?: string; contentDisposition?: string };

class DiskObject {
  readonly key: string; readonly size: number; readonly etag: string; readonly httpEtag: string; readonly uploaded: Date;
  readonly httpMetadata: HttpMeta;
  constructor(key: string, st: { size: number; mtimeMs: number }, private file: string | null) {
    this.key = key; this.size = st.size; this.uploaded = new Date(st.mtimeMs);
    this.etag = `${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}`;
    this.httpEtag = `"${this.etag}"`;
    this.httpMetadata = { contentType: typeOf(key), contentDisposition: 'inline' };
  }
  writeHttpMetadata(h: Headers) {
    if (this.httpMetadata.contentType) h.set('Content-Type', this.httpMetadata.contentType);
    if (this.httpMetadata.contentDisposition) h.set('Content-Disposition', this.httpMetadata.contentDisposition);
  }
  /** Present only when the content is returned (not for a "not modified" answer). */
  get body(): ReadableStream | undefined {
    return this.file ? (Readable.toWeb(createReadStream(this.file)) as unknown as ReadableStream) : undefined;
  }
  async arrayBuffer() { if (!this.file) throw new Error('no body'); const b = await fs.readFile(this.file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
  async text() { return new TextDecoder().decode(await this.arrayBuffer()); }
}

export class DiskBucket {
  private root: string;
  constructor(root: string) { this.root = path.resolve(root); }

  /** Only plain relative keys like "2026/05/photo.webp"; anything that could leave the folder is refused. */
  private file(key: string): string {
    if (typeof key !== 'string' || !key || key.length > 512 || key.includes('\0') || key.includes('\\') || key.startsWith('/')) throw new Error('bad media key');
    if (key.split('/').some((p) => p === '' || p === '.' || p === '..' || p.startsWith('.'))) throw new Error('bad media key');
    const f = path.resolve(this.root, key);
    if (!f.startsWith(this.root + path.sep)) throw new Error('bad media key');
    return f;
  }

  /** The file, if it really is inside the folder (a link planted in the folder is not followed out of it). */
  private async existing(key: string): Promise<string | null> {
    let f: string; try { f = this.file(key); } catch { return null; }
    const [real, rootReal] = await Promise.all([fs.realpath(f).catch(() => null), fs.realpath(this.root).catch(() => null)]);
    return real && rootReal && real.startsWith(rootReal + path.sep) ? real : null;
  }

  async head(key: string) {
    const f = await this.existing(key); if (!f) return null;
    const st = await fs.stat(f).catch(() => null);
    return st && st.isFile() ? new DiskObject(key, st, null) : null;
  }

  async get(key: string, opts?: { onlyIf?: Headers | { etagDoesNotMatch?: string } }) {
    const f = await this.existing(key); if (!f) return null;
    const st = await fs.stat(f).catch(() => null);
    if (!st || !st.isFile()) return null;
    const probe = new DiskObject(key, st, null);
    const inm = opts?.onlyIf instanceof Headers ? opts.onlyIf.get('If-None-Match') : (opts?.onlyIf as { etagDoesNotMatch?: string } | undefined)?.etagDoesNotMatch;
    if (inm && inm.split(',').map((s) => s.trim().replace(/^W\//, '').replace(/"/g, '')).includes(probe.etag)) return probe; // not modified: no body
    return new DiskObject(key, st, f);
  }

  async put(key: string, value: ArrayBuffer | ArrayBufferView | string | ReadableStream | Blob | null, _opts?: { httpMetadata?: HttpMeta }) {
    const f = this.file(key);
    await this.makeDirs(path.dirname(f));
    let buf: Buffer;
    if (value == null) buf = Buffer.alloc(0);
    else if (typeof value === 'string') buf = Buffer.from(value);
    else if (value instanceof ArrayBuffer) buf = Buffer.from(value);
    else if (ArrayBuffer.isView(value)) buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    else if (typeof (value as Blob).arrayBuffer === 'function') buf = Buffer.from(await (value as Blob).arrayBuffer());
    else buf = Buffer.from(await new Response(value as ReadableStream).arrayBuffer());
    // write to a temporary name, then rename: a half-written photo is never served
    const tmp = path.join(path.dirname(f), `.tmp-${randomBytes(6).toString('hex')}`);
    await fs.writeFile(tmp, buf, { mode: 0o600, flag: 'wx' });
    await fs.rename(tmp, f);
    return this.head(key);
  }

  async delete(keys: string | string[]) {
    for (const k of Array.isArray(keys) ? keys : [keys]) {
      const f = await this.existing(k); // only a file really inside the folder
      if (f) await fs.unlink(f).catch(() => { /* already gone */ });
    }
  }

  /** Creates the folders one by one, refusing any that is a link (so nothing is ever written outside the folder). */
  private async makeDirs(dir: string) {
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    let cur = this.root;
    for (const part of path.relative(this.root, dir).split(path.sep).filter(Boolean)) {
      cur = path.join(cur, part);
      const st = await fs.lstat(cur).catch(() => null);
      if (!st) await fs.mkdir(cur, { mode: 0o700 }).catch((e) => { if (e.code !== 'EEXIST') throw e; });
      const now = await fs.lstat(cur);
      if (now.isSymbolicLink() || !now.isDirectory()) throw new Error('bad media key');
    }
  }
}
