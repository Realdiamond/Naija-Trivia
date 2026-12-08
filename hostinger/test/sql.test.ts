import { describe, expect, it } from 'vitest';
import { plan, render, sqlValue } from '../src/sql';

/** Spacing does not matter in SQL: compare with single spaces and no space inside brackets. */
const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim();
const simple = (sql: string, params: unknown[] = []) => {
  const p = plan(sql);
  if (p.type !== 'simple') throw new Error('not simple: ' + p.type);
  return norm(render(p.toks, params));
};

describe('SQLite → MariaDB translation', () => {
  it('escapes values safely (never pasted raw)', () => {
    expect(simple('SELECT * FROM t WHERE a = ? AND b = ?', ["x' OR '1'='1", 'back\\slash'])).toBe("SELECT * FROM t WHERE a = 'x\\' OR \\'1\\'=\\'1' AND b = 'back\\\\slash'");
    expect(sqlValue(null)).toBe('NULL');
    expect(sqlValue(true)).toBe('1');
    expect(() => sqlValue(undefined)).toThrow(/undefined/);
    expect(() => sqlValue({})).toThrow();
    expect(() => sqlValue(NaN)).toThrow();
  });
  it('keeps ? inside string literals as text, and re-escapes backslashes in literals', () => {
    expect(simple("SELECT '?' AS q, ? AS v", [5])).toBe("SELECT '?' AS q, 5 AS v");
    expect(simple("SELECT x FROM t WHERE y LIKE ? ESCAPE '\\'", ['%a\\%%'])).toBe("SELECT x FROM t WHERE y LIKE '%a\\\\%%' COLLATE utf8mb4_general_ci ESCAPE '\\\\'");
  });
  it('numbered parameters follow SQLite rules', () => {
    expect(simple('SELECT ?2, ?1, ?', ['a', 'b', 'c'])).toBe("SELECT 'b', 'a', 'c'");
    expect(() => simple('SELECT ?, ?', [1])).toThrow(/parameters/);
  });
  it('dates, json, MAX/MIN, IS, LIKE, reserved names', () => {
    expect(simple("UPDATE t SET at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = 1")).toBe("UPDATE t SET at = DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ') WHERE id = 1");
    expect(simple("SELECT date('now', '+' || p.days || ' days')")).toContain('UTC_DATE() + INTERVAL CAST(REPLACE(REPLACE(');
    expect(simple("SELECT json_extract(o.payload, '$.bookingId') FROM o")).toBe("SELECT JSON_UNQUOTE(JSON_EXTRACT(o.payload, '$.bookingId')) FROM o");
    expect(simple("SELECT json_object('a', json('true'))")).toBe("SELECT json_object('a', JSON_EXTRACT('true', '$'))");
    expect(simple('SELECT MAX(a, ?), MAX(b), MIN(c, d) FROM t', [1])).toBe('SELECT GREATEST(a, 1), MAX(b), LEAST(c, d) FROM t');
    expect(simple('SELECT id FROM s WHERE slug = ? AND id IS NOT ?', ['x', null])).toBe("SELECT id FROM s WHERE slug = 'x' AND NOT (id <=> NULL)");
    expect(simple('SELECT 1 FROM t WHERE a IS NULL AND b IS NOT NULL')).toBe('SELECT 1 FROM t WHERE a IS NULL AND b IS NOT NULL');
    expect(simple('SELECT value FROM settings WHERE key = ? ORDER BY window', ['k'])).toBe("SELECT value FROM settings WHERE `key` = 'k' ORDER BY `window`");
    expect(simple("SELECT KEY_X FROM t WHERE julianday(?) > julianday(start_date)", ['2027-01-01'])).toBe("SELECT KEY_X FROM t WHERE TO_DAYS(LEFT('2027-01-01', 10)) > TO_DAYS(LEFT(start_date, 10))");
    expect(simple('SELECT 1 WHERE a == b')).toBe('SELECT 1 WHERE a = b');
  });
  it('INSERT OR IGNORE / ON CONFLICT DO NOTHING', () => {
    expect(simple("INSERT OR IGNORE INTO outbox (kind) VALUES ('email')")).toBe("INSERT IGNORE INTO outbox (kind) VALUES ('email')");
    expect(simple('INSERT INTO customers (name, email) VALUES (?, ?) ON CONFLICT(email) DO NOTHING', ['A', 'a@x'])).toBe("INSERT IGNORE INTO customers (name, email) VALUES ('A', 'a@x')");
    const p = plan('INSERT INTO c (code) VALUES (?) ON CONFLICT(code) DO NOTHING RETURNING id');
    expect(p.type === 'simple' && p.rows).toBe(true);
  });
  it('upserts become a find-then-insert-or-update plan', () => {
    const p = plan("INSERT INTO site_state (name, value, updated_at) VALUES (?, '1', ?) ON CONFLICT(name) DO UPDATE SET value = '1', updated_at = excluded.updated_at WHERE site_state.updated_at < ? RETURNING name");
    expect(p.type).toBe('upsert');
    if (p.type !== 'upsert') return;
    const v = ['alert:x', '2026-12-08T10:00:00Z', '2026-12-08T09:00:00Z'];
    expect(norm(render(p.match, v))).toBe("`site_state`.`name` = ('alert:x')");
    expect(norm(render(p.update!, v))).toBe("UPDATE `site_state` SET value = '1', updated_at = ('2026-12-08T10:00:00Z') WHERE `site_state`.`name` = ('alert:x') AND (site_state.updated_at < '2026-12-08T09:00:00Z')");
    expect(norm(render(p.ret!, v))).toBe('name');
  });
  it('UPDATE ... RETURNING becomes an update-returning plan', () => {
    const p = plan("UPDATE outbox SET lease_until = ? WHERE id = ? AND status = 'pending' RETURNING id");
    expect(p.type).toBe('update-returning');
    if (p.type !== 'update-returning') return;
    expect(norm(render(p.where!, ['t', 7]))).toBe("id = 7 AND status = 'pending'");
    expect(norm(render(p.update, ['t', 7]))).toBe("UPDATE outbox SET lease_until = 't' WHERE id = 7 AND status = 'pending'");
  });
  it('refuses what it cannot translate faithfully', () => {
    expect(() => plan("SELECT strftime('%s','now')")).toThrow();
    expect(() => plan('SELECT 1; DROP TABLE x')).toThrow(/one statement/);
    expect(() => plan('PRAGMA foreign_keys')).toThrow();
    expect(() => plan('SELECT :name')).toThrow();
  });
});
