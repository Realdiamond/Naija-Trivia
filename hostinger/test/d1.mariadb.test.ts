// The D1 adapter against a real MariaDB. Runs when PBT_TEST_DB is set, e.g.
//   PBT_TEST_DB=mysql://pbt:local-test-only@127.0.0.1/pbt_test npx vitest run hostinger
// Uses its own scratch tables (t_*), created and dropped here.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createD1, createPool, checkServer } from '../src/db';

const url = process.env.PBT_TEST_DB;
const d = url ? describe : describe.skip;

d('D1 adapter on MariaDB', () => {
  const u = url ? new URL(url) : null;
  const pool = u ? createPool({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1), connectionLimit: 8 }) : null!;
  const DB = u ? createD1(pool) : null!;
  const exec = (sql: string) => pool.query(sql);

  beforeAll(async () => {
    await checkServer(pool);
    for (const t of ['t_seats', 't_state', 't_rl', 't_out', 't_cust', 't_cls']) await exec(`DROP TABLE IF EXISTS ${t}`);
    await exec(`CREATE TABLE t_cust (id BIGINT AUTO_INCREMENT PRIMARY KEY, name TEXT NOT NULL, email VARCHAR(254) COLLATE utf8mb4_general_nopad_ci NOT NULL UNIQUE, n BIGINT NOT NULL DEFAULT 0)`);
    await exec(`CREATE TABLE t_state (name VARCHAR(191) PRIMARY KEY, value TEXT NOT NULL, updated_at VARCHAR(32) NOT NULL)`);
    await exec('CREATE TABLE t_rl (`key` VARCHAR(191) NOT NULL, `window` BIGINT NOT NULL, count BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (`key`, `window`))');
    await exec(`CREATE TABLE t_out (id BIGINT AUTO_INCREMENT PRIMARY KEY, status VARCHAR(20) NOT NULL DEFAULT 'pending', payload TEXT NOT NULL CHECK (JSON_VALID(payload)), lease_until TEXT)`);
    await exec(`CREATE TABLE t_cls (id BIGINT PRIMARY KEY, capacity BIGINT NOT NULL)`);
    await exec(`CREATE TABLE t_seats (id BIGINT AUTO_INCREMENT PRIMARY KEY, cls BIGINT NOT NULL, who TEXT NOT NULL)`);
  });
  afterAll(async () => {
    if (!pool) return;
    for (const t of ['t_seats', 't_state', 't_rl', 't_out', 't_cust', 't_cls']) await exec(`DROP TABLE IF EXISTS ${t}`);
    await pool.end();
  });

  it('types come back like D1: text as text, numbers (and SUM) as numbers', async () => {
    const r = await DB.prepare("INSERT INTO t_cust (name, email) VALUES (?, ?) RETURNING id, name").bind('Ann', 'Ann@Example.com').first<{ id: number; name: string }>();
    expect(typeof r!.id).toBe('number');
    expect(r!.name).toBe('Ann');
    await DB.prepare('INSERT INTO t_cust (name, email, n) VALUES (?, ?, ?)').bind('Bob', 'bob@example.com', 5).run();
    const s = await DB.prepare('SELECT COALESCE(SUM(n),0) s, COUNT(*) c FROM t_cust').first<{ s: number; c: number }>();
    expect(s).toEqual({ s: 5, c: 2 });
    expect((await DB.prepare("SELECT 'a' || 1 || NULL AS x, 'a' || 1 AS y").first())).toEqual({ x: null, y: 'a1' });
  });

  it('the date arithmetic, sub-selects and LIKE … ESCAPE used by the site give SQLite\'s answers', async () => {
    const one = (sql: string, ...b: unknown[]) => DB.prepare(sql).bind(...b).first<Record<string, unknown>>();
    expect(await one("SELECT date('2026-12-08', '+' || (7 * (6 - 1)) || ' days') AS a, date(?, '+' || 30 || ' days') AS b, date('2027-03-01', '-1 days') AS c, date('2026-12-08T18:30:00Z') AS d", '2026-01-31'))
      .toEqual({ a: '2027-01-12', b: '2026-03-02', c: '2027-02-28', d: '2026-12-08' });
    expect(await one("SELECT julianday('2027-01-05') - julianday('2026-12-29') AS n, (julianday(?) - julianday('2026-12-01')) % 7 AS m", '2026-12-15')).toEqual({ n: 7, m: 0 });
    expect(await one('SELECT COUNT(*) n FROM (SELECT id FROM t_cust WHERE n >= 0)')).toEqual({ n: 2 });
    expect(await one('SELECT COUNT(*) n FROM (SELECT id FROM t_cust) x JOIN (SELECT id FROM t_cust) ON 1 = 1')).toEqual({ n: 4 });
    await DB.prepare('INSERT INTO t_cust (name, email) VALUES (?, ?)').bind('100%_real', 'pct@example.com').run();
    const esc = (s: string) => '%' + s.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
    expect((await DB.prepare("SELECT name FROM t_cust WHERE name LIKE ? ESCAPE '\\'").bind(esc('0%_R')).all()).results).toEqual([{ name: '100%_real' }]);
    expect((await DB.prepare("SELECT name FROM t_cust WHERE name LIKE ? ESCAPE '\\'").bind(esc('0%xR')).all()).results).toEqual([]);
    await DB.prepare('DELETE FROM t_cust WHERE email = ?').bind('pct@example.com').run();
  });

  it('case: "=" exact on normal columns, case-insensitive on NOCASE columns and in LIKE', async () => {
    expect(await DB.prepare('SELECT id FROM t_cust WHERE email = ?').bind('ann@example.com').first()).not.toBeNull();
    expect(await DB.prepare('SELECT id FROM t_cust WHERE name = ?').bind('ann').first()).toBeNull();
    expect((await DB.prepare('SELECT id FROM t_cust WHERE name LIKE ?').bind('%AN%').all()).results.length).toBe(1);
  });

  it('ON CONFLICT DO NOTHING / INSERT OR IGNORE, with and without RETURNING', async () => {
    const a = await DB.prepare('INSERT INTO t_cust (name, email) VALUES (?, ?) ON CONFLICT(email) DO NOTHING RETURNING id').bind('X', 'ANN@example.com').first();
    expect(a).toBeNull();
    const r = await DB.prepare('INSERT OR IGNORE INTO t_cust (name, email) VALUES (?, ?)').bind('Y', 'bob@example.com').run();
    expect(r.meta.changes).toBe(0);
    const ok = await DB.prepare('INSERT OR IGNORE INTO t_cust (name, email) VALUES (?, ?)').bind('Cy', 'cy@example.com').run();
    expect(ok.meta.changes).toBe(1);
    expect(ok.meta.last_row_id).toBeGreaterThan(0);
  });

  it('rate-limit upsert: count + 1 RETURNING count', async () => {
    const hit = () => DB.prepare('INSERT INTO rl_x (key, window, count) VALUES (?, ?, 1) ON CONFLICT(key, window) DO UPDATE SET count = count + 1 RETURNING count'.replace('rl_x', 't_rl')).bind('login:1.2.3.4', 99).first<{ count: number }>();
    expect((await hit())!.count).toBe(1);
    expect((await hit())!.count).toBe(2);
    const many = await Promise.all(Array.from({ length: 10 }, hit));
    expect(many.map((x) => x!.count).sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('"once every" upsert with WHERE: true only when inserted or when old enough', async () => {
    const once = (now: string, cutoff: string) => DB.prepare(
      `INSERT INTO t_state (name, value, updated_at) VALUES (?, '1', ?)
       ON CONFLICT(name) DO UPDATE SET value = '1', updated_at = excluded.updated_at WHERE t_state.updated_at < ? RETURNING name`,
    ).bind('alert:x', now, cutoff).first();
    expect(await once('2026-12-08T10:00:00Z', '2026-12-08T09:00:00Z')).not.toBeNull();
    expect(await once('2026-12-08T10:30:00Z', '2026-12-08T09:30:00Z')).toBeNull();
    expect(await once('2026-12-08T11:01:00Z', '2026-12-08T10:01:00Z')).not.toBeNull();
    expect((await DB.prepare('SELECT updated_at FROM t_state WHERE name = ?').bind('alert:x').first<{ updated_at: string }>())!.updated_at).toBe('2026-12-08T11:01:00Z');
  });

  it('UPDATE ... RETURNING: only one caller wins a lease', async () => {
    const { results } = await DB.prepare("INSERT INTO t_out (payload) VALUES (json_object('a', json('true'))) RETURNING id, payload").all<{ id: number; payload: string }>();
    expect(JSON.parse(results[0].payload)).toEqual({ a: true });
    const id = results[0].id;
    const lease = () => DB.prepare("UPDATE t_out SET lease_until = ? WHERE id = ? AND status = 'pending' AND lease_until IS NULL RETURNING id").bind('2099', id).first<{ id: number }>();
    const got = await Promise.all(Array.from({ length: 8 }, lease));
    expect(got.filter(Boolean).length).toBe(1);
    expect(got.find(Boolean)!.id).toBe(id);
    const same = await DB.prepare("UPDATE t_out SET status = 'pending' WHERE id = ?").bind(id).run();
    expect(same.meta.changes).toBe(1); // matched rows, like SQLite (even when nothing changed)
  });

  it('batch is all-or-nothing', async () => {
    await expect(DB.batch([
      DB.prepare('INSERT INTO t_cust (name, email) VALUES (?, ?)').bind('Dee', 'dee@example.com'),
      DB.prepare('INSERT INTO t_cust (name, email) VALUES (?, ?)').bind('Dup', 'ann@example.com'),
    ])).rejects.toThrow(/UNIQUE constraint failed/);
    expect(await DB.prepare('SELECT id FROM t_cust WHERE email = ?').bind('dee@example.com').first()).toBeNull();
    const ok = await DB.batch([DB.prepare('DELETE FROM t_cust WHERE email = ? RETURNING name').bind('cy@example.com'), DB.prepare('SELECT COUNT(*) n FROM t_cust')]);
    expect(ok[0].results).toEqual([{ name: 'Cy' }]);
    expect(ok[1].results).toEqual([{ n: 2 }]);
  });

  it('the last seat: 20 people at once for 5 places → exactly 5 get in (one writer at a time, like SQLite)', async () => {
    await DB.prepare('INSERT INTO t_cls (id, capacity) VALUES (1, 5)').run();
    const book = (who: string) => DB.prepare(
      'INSERT INTO t_seats (cls, who) SELECT 1, ? WHERE (SELECT capacity FROM t_cls WHERE id = 1) > (SELECT COUNT(*) FROM t_seats WHERE cls = 1) RETURNING id',
    ).bind(who).first();
    const res = await Promise.all(Array.from({ length: 20 }, (_, i) => book('p' + i)));
    expect(res.filter(Boolean).length).toBe(5);
    expect((await DB.prepare('SELECT COUNT(*) n FROM t_seats').first<{ n: number }>())!.n).toBe(5);
  });

  it('error messages never contain the stored values (they reach logs and alert emails)', async () => {
    const e = await DB.prepare('INSERT INTO t_cust (name, email) VALUES (?, ?)').bind('X', 'ann@example.com').run().catch((x: Error) => x);
    expect(String((e as Error).message)).toMatch(/UNIQUE constraint failed/);
    expect(String((e as Error).message)).not.toMatch(/ann@example/i);
    expect(JSON.stringify(e)).not.toMatch(/ann@example/i);
  });

  it('a connection is only used once its safety settings are applied and checked', async () => {
    const { ensureSession } = await import('../src/d1');
    // a connection that is in the unsafe mode (as if the server's default were different)
    const c2 = await pool.getConnection();
    try {
      await c2.query("SET SESSION sql_mode = 'NO_BACKSLASH_ESCAPES'");
      // forget earlier checks for this connection: ensureSession must put the safe mode back and verify it
      const unchecked = { connection: {}, query: (q: string) => c2.query(q) }; // seen for the first time
      await ensureSession(unchecked as unknown as typeof c2);
      const [r] = await c2.query('SELECT @@SESSION.sql_mode AS m') as unknown as [{ m: string }[]];
      expect(r[0].m).toContain('PIPES_AS_CONCAT');
      expect(r[0].m).not.toContain('NO_BACKSLASH_ESCAPES');
    } finally { c2.destroy(); }
    const v = await DB.prepare("SELECT 'a\\b' AS v, ? AS p, 'x' || 'y' AS c").bind("it's \\ fine").first<{ v: string; p: string; c: string }>();
    expect(v).toEqual({ v: 'a\\b', p: "it's \\ fine", c: 'xy' });
  });

  it('errors read like D1 and leave nothing behind', async () => {
    await expect(DB.prepare("INSERT INTO t_out (payload) VALUES ('not json')").run()).rejects.toThrow(/CHECK constraint failed/);
    await expect(DB.prepare('SELECT * FROM t_cust WHERE id = ?').bind(undefined).all()).rejects.toThrow(/undefined/);
  });
});
