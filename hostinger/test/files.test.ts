import { mkdtempSync, writeFileSync, readFileSync, readdirSync, mkdirSync, chmodSync, symlinkSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { statements } from '../src/migrate';
import { splitSql } from './sql-cli';
import { DiskBucket } from '../src/bucket';
import { loadEnvFile } from '../src/envfile';

describe('migration files', () => {
  const base = readFileSync(path.join(__dirname, '../schema/0001_base.sql'), 'utf8');
  it('split into statements, with comments (also after a ";") removed', () => {
    expect(statements("CREATE TABLE a (x INT); -- note\nCREATE INDEX i ON a (x);  -- SQLite: WHERE x\n-- end\n"))
      .toEqual(['CREATE TABLE a (x INT)', 'CREATE INDEX i ON a (x)']);
  });
  it('the base schema follows the splitting rule (no ";" or "--" inside a quoted value) and can run twice', () => {
    for (const m of base.matchAll(/'[^']*'/g)) expect(m[0]).not.toMatch(/;|--/);
    const st = statements(base);
    expect(st.filter((s) => s.startsWith('CREATE TABLE')).every((s) => s.startsWith('CREATE TABLE IF NOT EXISTS'))).toBe(true);
    expect(st.filter((s) => /^CREATE (UNIQUE )?INDEX/.test(s)).every((s) => /INDEX IF NOT EXISTS/.test(s))).toBe(true);
    expect(st.filter((s) => s.startsWith('CREATE TABLE')).length).toBe(45);
  });
});

describe('test SQL helper', () => {
  it('splits on ";" outside quotes and comments only', () => {
    expect(splitSql("DELETE FROM a WHERE x = 'a;b'; -- c;d\nSELECT \"q;\" FROM t;")).toEqual(["DELETE FROM a WHERE x = 'a;b'", 'SELECT "q;" FROM t']);
    expect(splitSql("UPDATE s SET v = 'it''s; fine'")).toEqual(["UPDATE s SET v = 'it''s; fine'"]);
  });
});

describe('photo folder (DiskBucket)', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'pbt-media-'));
  const b = new DiskBucket(dir);
  it('refuses names that could reach outside the folder', async () => {
    for (const k of ['../x', 'a/../../x', '/etc/passwd', 'a\\b', 'a//b', './a', 'a/./b', 'a\0b', '']) {
      await expect(b.put(k, 'x')).rejects.toThrow();
      expect(await b.get(k)).toBeNull();
    }
  });
  it('does not follow a link planted inside the folder to a file outside it', async () => {
    const outside = mkdtempSync(path.join(os.tmpdir(), 'pbt-out-'));
    writeFileSync(path.join(outside, 'secret.txt'), 'secret');
    symlinkSync(outside, path.join(dir, 'link'));
    expect(await b.get('link/secret.txt')).toBeNull();
  });
  it('never writes or deletes through a link planted inside the folder', async () => {
    const outside = mkdtempSync(path.join(os.tmpdir(), 'pbt-out2-'));
    writeFileSync(path.join(outside, 'keep.txt'), 'keep');
    symlinkSync(outside, path.join(dir, 'evil'));
    await expect(b.put('evil/new.webp', 'x')).rejects.toThrow();
    await expect(b.put('evil/sub/new.webp', 'x')).rejects.toThrow();
    await b.delete('evil/keep.txt');
    expect(readFileSync(path.join(outside, 'keep.txt'), 'utf8')).toBe('keep');
    expect(readdirSync(outside)).toEqual(['keep.txt']);
  });
  it('stores, serves with an ETag, answers "not modified", and deletes', async () => {
    await b.put('2026/12/pot.webp', new Uint8Array([82, 73, 70, 70]), { httpMetadata: { contentType: 'image/webp' } });
    const o = await b.get('2026/12/pot.webp');
    expect(o && 'body' in o && o.body).toBeTruthy();
    const h = new Headers(); o!.writeHttpMetadata(h);
    expect(h.get('content-type')).toBe('image/webp');
    expect(statSync(path.join(dir, '2026/12/pot.webp')).mode & 0o777).toBe(0o600); // only the site's own user can read it
    const again = await b.get('2026/12/pot.webp', { onlyIf: new Headers({ 'If-None-Match': o!.httpEtag }) });
    expect(again).not.toBeNull();
    expect(again!.body).toBeUndefined(); // the site answers 304 Not Modified
    await b.delete('2026/12/pot.webp');
    expect(await b.get('2026/12/pot.webp')).toBeNull();
  });
});

describe('private settings file', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'pbt-env-'));
  const f = path.join(dir, 'site.env');
  const logs: Record<string, unknown>[] = [];
  it('is refused when other users can read it, and never overrides a setting already given', () => {
    writeFileSync(f, 'PBT_T1=one\n# comment\nPBT_T2="two words"\nPBT_T3=a\\nb\nlower=x\n');
    chmodSync(f, 0o644);
    loadEnvFile(f, (o) => logs.push(o));
    expect(process.env.PBT_T1).toBeUndefined();
    expect(logs.at(-1)?.event).toBe('env_file_refused');
    chmodSync(f, 0o600);
    process.env.PBT_T1 = 'kept';
    loadEnvFile(f, (o) => logs.push(o));
    expect([process.env.PBT_T1, process.env.PBT_T2, process.env.PBT_T3, process.env.lower]).toEqual(['kept', 'two words', 'a\nb', undefined]);
    expect(JSON.stringify(logs)).not.toMatch(/two words|PBT_T2/); // values and names are never logged
  });
  it('missing file is only logged', () => {
    loadEnvFile(path.join(dir, 'nope'), (o) => logs.push(o));
    expect(logs.at(-1)?.event).toBe('env_file_missing');
    mkdirSync(path.join(dir, 'd'));
  });
});
