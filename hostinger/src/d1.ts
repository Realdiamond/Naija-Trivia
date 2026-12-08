// A Cloudflare D1-compatible database object backed by MariaDB (mysql2), so the site's code runs unchanged.
//
// Behaviour kept from D1/SQLite on purpose:
//  - One write at a time. SQLite has a single writer, and the booking code relies on it ("insert only if seats are
//    left" in one statement). Every write takes the MariaDB lock `pbt_write` (GET_LOCK) for its duration, so two
//    people can never both get the last seat, and no deadlocks can happen.
//  - batch() is all-or-nothing (one transaction).
//  - meta.changes counts matched rows (mysql2's FOUND_ROWS flag, like SQLite).
//  - first() / all() / run() return the same shapes as D1.
import type { Pool, PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { plan, render, sqlValue, SqlError, type Plan, type Tok } from './sql';

/** Session settings every connection needs. Values are escaped for MariaDB's normal (backslash) mode, so a connection
 * whose mode could not be set and checked is never used. */
export const SESSION = "SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION,PIPES_AS_CONCAT', time_zone = '+00:00'";
const UNSAFE = 'D1_ERROR: database connection settings could not be applied';
export async function ensureSession(conn: PoolConnection) {
  const key = (conn as unknown as { connection?: object }).connection ?? conn;
  if (ready.has(key)) return;
  await conn.query(SESSION);
  const [r] = await conn.query('SELECT @@SESSION.sql_mode AS m, @@SESSION.time_zone AS z') as unknown as [Row[]];
  const m = String(r[0]?.m ?? '');
  if (!m.includes('PIPES_AS_CONCAT') || !m.includes('STRICT_ALL_TABLES') || m.includes('NO_BACKSLASH_ESCAPES') || r[0]?.z !== '+00:00') throw new Error(UNSAFE);
  ready.add(key);
}

type Row = Record<string, unknown>;
type Meta = { duration: number; changes: number; last_row_id: number; changed_db: boolean; rows_read: number; rows_written: number; size_after: number };
type Result<T = Row> = { success: true; results: T[]; meta: Meta };

// Lock names are per database (MariaDB's locks are server-wide, and the server is shared with other accounts).
const WRITE_LOCK = "CONCAT(DATABASE(), '.pbt_write')";
const LOCK_WAIT_SECONDS = 10;
/** Connections whose session settings were applied and checked (see ensureSession). */
const ready = new WeakSet<object>();
/** Connections left in an unknown state (lock or transaction): closed instead of reused. */
const broken = new WeakSet<object>();

export class MariaD1 {
  private plans = new Map<string, Plan & { nParams: number }>();
  private pks = new Map<string, string[]>();
  constructor(private pool: Pool, private opts: { log?: (o: Record<string, unknown>) => void } = {}) {}

  prepare(sql: string) { return new Statement(this, sql, []); }

  async batch<T = Row>(stmts: Statement[]): Promise<Result<T>[]> {
    const plans = stmts.map((s) => this.planOf(s.sql));
    const anyWrite = plans.some((p) => p.type !== 'simple' || p.write);
    const run = async (conn: PoolConnection) => {
      await conn.query('START TRANSACTION');
      try {
        const out: Result<T>[] = [];
        for (let i = 0; i < stmts.length; i++) out.push((await this.execPlan(conn, plans[i], stmts[i].params)) as Result<T>);
        await conn.query('COMMIT');
        return out;
      } catch (e) {
        await conn.query('ROLLBACK').catch(() => { broken.add(conn); });
        throw e;
      }
    };
    return anyWrite ? this.withWriteLock(run) : this.withConn(run);
  }

  async exec(): Promise<never> { throw new Error('DB.exec is not supported on the Hostinger version'); }

  /** Used by Statement. */
  async execute<T = Row>(sql: string, params: unknown[]): Promise<Result<T>> {
    const p = this.planOf(sql);
    if (p.type === 'simple' && !p.write) return this.withConn((c) => this.execPlan(c, p, params)) as Promise<Result<T>>;
    return this.withWriteLock((c) => this.execPlan(c, p, params)) as Promise<Result<T>>;
  }

  private planOf(sql: string) {
    let p = this.plans.get(sql);
    if (!p) {
      try { p = plan(sql); } catch (e) { throw new Error(`D1_ERROR: ${(e as Error).message} (SQL: ${sql.replace(/\s+/g, ' ').slice(0, 160)})`); }
      if (this.plans.size > 2000) this.plans.clear();
      this.plans.set(sql, p);
    }
    return p;
  }

  private async withConn<T>(fn: (c: PoolConnection) => Promise<T>): Promise<T> {
    const conn = await this.pool.getConnection();
    try {
      await ensureSession(conn);
      return await fn(conn);
    } catch (e) {
      if ((e as { fatal?: boolean }).fatal || (e as Error).message === UNSAFE) broken.add(conn);
      throw e;
    } finally { if (broken.has(conn)) conn.destroy(); else conn.release(); }
  }

  private async withWriteLock<T>(fn: (c: PoolConnection) => Promise<T>): Promise<T> {
    return this.withConn(async (conn) => {
      const [r] = await conn.query(`SELECT GET_LOCK(${WRITE_LOCK}, ${LOCK_WAIT_SECONDS}) AS l`) as unknown as [Row[]];
      if (Number(r[0]?.l) !== 1) throw new Error('D1_ERROR: the database is busy, please try again');
      try { return await fn(conn); } finally {
        // a connection that might still hold the lock never goes back to the pool
        const [u] = await conn.query(`SELECT RELEASE_LOCK(${WRITE_LOCK}) AS u`).catch(() => [[{ u: null }]]) as unknown as [Row[]];
        if (Number(u[0]?.u) !== 1) { broken.add(conn); this.opts.log?.({ event: 'lock_release_failed' }); }
      }
    });
  }

  private async primaryKey(conn: PoolConnection, table: string): Promise<string[]> {
    let pk = this.pks.get(table);
    if (!pk) {
      const [rows] = await conn.query(
        "SELECT COLUMN_NAME c FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = 'PRIMARY' ORDER BY ORDINAL_POSITION", [table],
      ) as unknown as [Row[]];
      pk = rows.map((r) => String(r.c));
      if (!pk.length) throw new Error(`D1_ERROR: table ${table} has no primary key`);
      this.pks.set(table, pk);
    }
    return pk;
  }

  private async q(conn: PoolConnection, toks: Tok[], params: unknown[]) {
    const sql = render(toks, params);
    try {
      const [res] = await conn.query({ sql, rowsAsArray: false });
      return res as unknown as Row[] | ResultSetHeader;
    } catch (e) {
      throw d1Error(e as Error & { code?: string; errno?: number; sqlMessage?: string });
    }
  }

  private async execPlan(conn: PoolConnection, p: Plan & { nParams: number }, params: unknown[]): Promise<Result> {
    const t0 = Date.now();
    if (params.length < p.nParams) throw new Error(`D1_RANGE_ERROR: wrong number of parameters (needs ${p.nParams}, got ${params.length})`);
    let rows: Row[] = [], changes = 0, lastId = 0, write = false;
    if (p.type === 'simple') {
      write = p.write;
      const res = await this.q(conn, p.toks, params);
      if (Array.isArray(res)) { rows = res.map(plain); changes = write ? rows.length : 0; }
      else { changes = res.affectedRows; lastId = Number(res.insertId || 0); }
    } else if (p.type === 'update-returning') {
      // MariaDB has no UPDATE ... RETURNING: find the rows, update, read them back (all under the write lock)
      write = true;
      const pk = await this.primaryKey(conn, p.table);
      const name = { k: 'qid', v: p.alias ?? p.table } as Tok;
      const pkSel: Tok[] = pk.flatMap((c, i) => [...(i ? [{ k: 'raw', v: ', ' } as Tok] : []), name, { k: 'raw', v: '.' }, { k: 'qid', v: c }]);
      const from: Tok[] = [{ k: 'raw', v: ' FROM ' }, { k: 'qid', v: p.table }, ...(p.alias ? [{ k: 'raw', v: ' ' } as Tok, { k: 'qid', v: p.alias } as Tok] : [])];
      const hit = await this.q(conn, [{ k: 'raw', v: 'SELECT ' }, ...pkSel, ...from, ...(p.where ? [{ k: 'raw', v: ' WHERE ' } as Tok, ...p.where] : []), { k: 'raw', v: ' FOR UPDATE' }], params) as Row[];
      const res = await this.q(conn, p.update, params) as ResultSetHeader;
      changes = res.affectedRows;
      if (hit.length && changes) {
        const keyList = hit.map((r) => '(' + pk.map((c) => sqlLit(r[c])).join(', ') + ')').join(', ');
        const back = await this.q(conn, [{ k: 'raw', v: 'SELECT ' }, ...p.ret, ...from, { k: 'raw', v: ` WHERE (${pk.map((c) => `\`${(p.alias ?? p.table).replace(/`/g, '``')}\`.\`${c}\``).join(', ')}) IN (${keyList})` }], params) as Row[];
        rows = back.map(plain);
      }
    } else {
      // upsert: does the row exist? then insert it, or update it (exactly SQLite's ON CONFLICT ... DO UPDATE)
      write = true;
      const exists = await this.q(conn, [{ k: 'raw', v: 'SELECT 1 FROM ' }, { k: 'qid', v: p.table }, { k: 'raw', v: ' WHERE ' }, ...p.match, { k: 'raw', v: ' LIMIT 1 FOR UPDATE' }], params) as Row[];
      if (!exists.length) {
        const res = await this.q(conn, p.insert, params);
        if (Array.isArray(res)) { rows = res.map(plain); changes = rows.length; }
        else { changes = res.affectedRows; lastId = Number(res.insertId || 0); }
      } else if (p.update) {
        const res = await this.q(conn, p.update, params) as ResultSetHeader;
        changes = res.affectedRows;
        if (p.ret && changes) rows = (await this.q(conn, [{ k: 'raw', v: 'SELECT ' }, ...p.ret, { k: 'raw', v: ' FROM ' }, { k: 'qid', v: p.table }, { k: 'raw', v: ' WHERE ' }, ...p.match], params) as Row[]).map(plain);
      }
    }
    const duration = Date.now() - t0;
    if (duration > 1000) this.opts.log?.({ event: 'slow_query', ms: duration });
    return {
      success: true, results: rows,
      meta: { duration, changes, last_row_id: lastId, changed_db: write && changes > 0, rows_read: rows.length, rows_written: write ? changes : 0, size_after: 0 },
    };
  }
}

export class Statement {
  constructor(private db: MariaD1, readonly sql: string, readonly params: unknown[]) {}
  bind(...values: unknown[]) { return new Statement(this.db, this.sql, values); }
  async first<T = Row>(col?: string): Promise<T | null> {
    const r = await this.db.execute<Row>(this.sql, this.params);
    const row = r.results[0];
    if (!row) return null;
    if (col !== undefined) { if (!(col in row)) throw new Error(`D1_COLUMN_NOTFOUND: ${col}`); return row[col] as T; }
    return row as T;
  }
  all<T = Row>() { return this.db.execute<T>(this.sql, this.params); }
  run<T = Row>() { return this.db.execute<T>(this.sql, this.params); }
  async raw<T = unknown[]>(): Promise<T[]> {
    const r = await this.db.execute<Row>(this.sql, this.params);
    return r.results.map((x) => Object.values(x)) as T[];
  }
}

/** Plain objects (not mysql2 row objects); BLOBs as ArrayBuffer like D1. */
function plain(r: Row): Row {
  const o: Row = {};
  for (const k of Object.keys(r)) {
    const v = r[k];
    if (v instanceof Uint8Array) o[k] = (v.buffer as ArrayBuffer).slice(v.byteOffset, v.byteOffset + v.byteLength);
    else o[k] = v;
  }
  return o;
}
const sqlLit = (v: unknown) => sqlValue(v instanceof ArrayBuffer ? Buffer.from(v) : v);

/** MariaDB errors worded like D1's, so messages in logs read the same on both versions. */
function d1Error(e: Error & { code?: string; errno?: number; sqlMessage?: string }) {
  // MariaDB quotes the offending value ("Duplicate entry 'ann@example.com' for key …"); D1 never did, and these
  // messages reach logs and the owners' alert emails, so quoted values are hidden.
  const m = (e.sqlMessage ?? e.message).replace(/'(?:[^'\\]|\\.|'')*'/g, "'…'").slice(0, 300);
  let text = m;
  if (e.code === 'ER_DUP_ENTRY') text = `UNIQUE constraint failed: ${m}`;
  else if (e.errno === 4025 || e.errno === 3819) text = `CHECK constraint failed: ${m}`;
  else if (e.code === 'ER_NO_REFERENCED_ROW_2' || e.code === 'ER_ROW_IS_REFERENCED_2') text = `FOREIGN KEY constraint failed: ${m}`;
  else if (e.code === 'ER_BAD_NULL_ERROR') text = `NOT NULL constraint failed: ${m}`;
  const err = new Error(`D1_ERROR: ${text}`);
  (err as Error & { fatal?: boolean }).fatal = !!(e as { fatal?: boolean }).fatal;
  return err;
}
export { SqlError };
