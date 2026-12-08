// SQLite (Cloudflare D1) → MariaDB translation, so the site's queries run unchanged on Hostinger.
//
// The site's code is written for D1 (SQLite). Rather than keep two copies of ~440 queries, each query is translated
// here the first time it is used (then cached). Translation works on tokens, never inside string literals, and every
// bound value is escaped by mysql2 — values are never pasted in any other way.
//
// What is translated (and why) — see docs/HOSTINGER.md for the full list:
//  - strftime('%Y-%m-%dT%H:%M:%SZ','now'), date('now', ...), julianday()  → MariaDB date functions (UTC)
//  - INSERT OR IGNORE / ON CONFLICT DO NOTHING → INSERT IGNORE;  INSERT OR REPLACE → REPLACE
//  - ON CONFLICT(cols) DO UPDATE ... [WHERE] [RETURNING] → "upsert" plan run in steps under the write lock
//  - UPDATE ... RETURNING (MariaDB has no UPDATE RETURNING) → "update-returning" plan run in steps under the write lock
//  - json_extract → JSON_UNQUOTE(JSON_EXTRACT(...)) (SQLite returns plain values, MariaDB returns JSON)
//  - MAX(a, b) / MIN(a, b) with two or more values → GREATEST / LEAST
//  - a IS b / a IS NOT b (with a value, not NULL) → <=> (null-safe equals)
//  - x LIKE y → case-insensitive like SQLite (the tables compare exactly, like SQLite's "=")
//  - length() → CHAR_LENGTH(); CAST(.. AS INTEGER/TEXT/REAL) → SIGNED/CHAR/DOUBLE; COLLATE NOCASE → general_ci
//  - ?1, ?2 numbered parameters (SQLite rules for mixing with plain ?)
//  - column names that are reserved words in MariaDB (key, window, trigger) are quoted
//  - '||' stays: the connection runs with sql_mode PIPES_AS_CONCAT
import mysql from 'mysql2';

export type Tok =
  | { k: 'ws'; v: string }
  | { k: 'word'; v: string }
  | { k: 'num'; v: string }
  | { k: 'str'; v: string }
  | { k: 'qid'; v: string }
  | { k: 'param'; i: number }
  | { k: 'op'; v: string }
  | { k: 'raw'; v: string };

/** Column names used by the site that MariaDB treats as reserved words (quoted when written in lower case). */
const RESERVED = new Set(['key', 'window', 'trigger']);

export class SqlError extends Error {}

// ------------------------------------------------------------------ lexer
export function lex(sql: string): { toks: Tok[]; nParams: number } {
  const toks: Tok[] = [];
  let i = 0, maxIdx = 0;
  const n = sql.length;
  while (i < n) {
    const ch = sql[i];
    if (/\s/.test(ch)) {
      let j = i + 1; while (j < n && /\s/.test(sql[j])) j++;
      toks.push({ k: 'ws', v: ' ' }); i = j; continue;
    }
    if (ch === '-' && sql[i + 1] === '-') { let j = sql.indexOf('\n', i); if (j < 0) j = n; toks.push({ k: 'ws', v: ' ' }); i = j; continue; }
    if (ch === '/' && sql[i + 1] === '*') { const j = sql.indexOf('*/', i + 2); if (j < 0) throw new SqlError('unterminated comment'); toks.push({ k: 'ws', v: ' ' }); i = j + 2; continue; }
    if (ch === "'") {
      let j = i + 1, s = '';
      for (;;) {
        if (j >= n) throw new SqlError('unterminated string literal');
        if (sql[j] === "'") { if (sql[j + 1] === "'") { s += "'"; j += 2; continue; } break; }
        s += sql[j++];
      }
      toks.push({ k: 'str', v: s }); i = j + 1; continue;
    }
    if (ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch;
      let j = i + 1, s = '';
      for (;;) {
        if (j >= n) throw new SqlError('unterminated quoted name');
        if (sql[j] === close) { if (close !== ']' && sql[j + 1] === close) { s += close; j += 2; continue; } break; }
        s += sql[j++];
      }
      toks.push({ k: 'qid', v: s }); i = j + 1; continue;
    }
    if (ch === '?') {
      let j = i + 1; while (j < n && /\d/.test(sql[j])) j++;
      // SQLite: "?NNN" is parameter NNN; a plain "?" is one more than the largest number used so far
      const idx = j > i + 1 ? Number(sql.slice(i + 1, j)) : maxIdx + 1;
      if (!(idx >= 1 && idx <= 999)) throw new SqlError('bad parameter number');
      maxIdx = Math.max(maxIdx, idx);
      toks.push({ k: 'param', i: idx }); i = j; continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1; while (j < n && /[A-Za-z0-9_$]/.test(sql[j])) j++;
      toks.push({ k: 'word', v: sql.slice(i, j) }); i = j; continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(sql[i + 1] ?? ''))) {
      let j = i + 1; while (j < n && /[0-9.eE]/.test(sql[j])) j++;
      toks.push({ k: 'num', v: sql.slice(i, j) }); i = j; continue;
    }
    if (ch === ':' || ch === '@' || ch === '$') throw new SqlError('named parameters are not supported');
    const two = sql.slice(i, i + 2);
    if (['||', '<=', '>=', '<>', '!=', '=='].includes(two)) { toks.push({ k: 'op', v: two === '==' ? '=' : two }); i += 2; continue; }
    if ('(),;.=<>+-*/%&|~'.includes(ch)) { toks.push({ k: 'op', v: ch }); i++; continue; }
    throw new SqlError(`unexpected character ${JSON.stringify(ch)} in SQL`);
  }
  return { toks, nParams: maxIdx };
}

// ------------------------------------------------------------------ token helpers
const isWord = (t: Tok | undefined, w?: string): t is { k: 'word'; v: string } => !!t && t.k === 'word' && (w === undefined || t.v.toUpperCase() === w);
const isOp = (t: Tok | undefined, v: string) => !!t && t.k === 'op' && t.v === v;
const raw = (v: string): Tok => ({ k: 'raw', v });

/** Next index at or after i that is not whitespace (or toks.length). */
function nextSig(toks: Tok[], i: number) { while (i < toks.length && toks[i].k === 'ws') i++; return i; }
function prevSig(toks: Tok[], i: number) { while (i >= 0 && toks[i].k === 'ws') i--; return i; }

/** Index of the ")" matching the "(" at i. */
function closeParen(toks: Tok[], i: number): number {
  let d = 0;
  for (let j = i; j < toks.length; j++) {
    if (isOp(toks[j], '(')) d++;
    else if (isOp(toks[j], ')')) { d--; if (d === 0) return j; }
  }
  throw new SqlError('unbalanced parentheses');
}
function openParen(toks: Tok[], i: number): number {
  let d = 0;
  for (let j = i; j >= 0; j--) {
    if (isOp(toks[j], ')')) d++;
    else if (isOp(toks[j], '(')) { d--; if (d === 0) return j; }
  }
  throw new SqlError('unbalanced parentheses');
}

/** Splits toks[from..to) on commas at depth 0. */
function splitTop(toks: Tok[], from: number, to: number, sep = ','): Tok[][] {
  const out: Tok[][] = []; let d = 0, start = from;
  for (let j = from; j < to; j++) {
    if (isOp(toks[j], '(')) d++;
    else if (isOp(toks[j], ')')) d--;
    else if (d === 0 && isOp(toks[j], sep)) { out.push(toks.slice(start, j)); start = j + 1; }
  }
  out.push(toks.slice(start, to));
  return out;
}

/** Position of a run of words (e.g. ON CONFLICT) at depth 0, at or after `from`; -1 if absent. */
function findTop(toks: Tok[], words: string[], from = 0, to = toks.length): number {
  let d = 0;
  for (let j = from; j < to; j++) {
    const t = toks[j];
    if (isOp(t, '(')) { d++; continue; }
    if (isOp(t, ')')) { d--; continue; }
    if (d !== 0 || !isWord(t, words[0])) continue;
    let k = j, ok = true;
    for (let w = 1; w < words.length; w++) { k = nextSig(toks, k + 1); if (!isWord(toks[k], words[w])) { ok = false; break; } }
    if (ok) return j;
  }
  return -1;
}

/** One operand ending just before index i (walking back): a name (a.b), literal, parameter or a (...) group with its function name. */
function operandBefore(toks: Tok[], i: number): number {
  let j = prevSig(toks, i - 1);
  if (j < 0) throw new SqlError('missing operand');
  if (isOp(toks[j], ')')) { j = openParen(toks, j); const f = prevSig(toks, j - 1); return isWord(toks[f]) && !KEYWORDS.has(toks[f].v.toUpperCase()) ? f : j; }
  // a.b.c
  while (true) {
    const p = prevSig(toks, j - 1);
    if (p >= 1 && isOp(toks[p], '.') && (toks[p - 1].k === 'word' || toks[p - 1].k === 'qid')) { j = p - 1; continue; }
    return j;
  }
}
/** One operand starting at index i (after whitespace); returns the index just after it. */
function operandAfter(toks: Tok[], i: number): number {
  let j = nextSig(toks, i);
  if (j >= toks.length) throw new SqlError('missing operand');
  if (isOp(toks[j], '(')) return closeParen(toks, j) + 1;
  if ((isWord(toks[j]) || toks[j].k === 'qid')) {
    const p = nextSig(toks, j + 1);
    if (isOp(toks[p], '(') && isWord(toks[j]) && !KEYWORDS.has(toks[j].v.toUpperCase())) return closeParen(toks, p) + 1;
    let e = j + 1;
    while (isOp(toks[nextSig(toks, e)], '.')) { e = nextSig(toks, nextSig(toks, e) + 1) + 1; }
    return e;
  }
  return j + 1;
}
const KEYWORDS = new Set(['SELECT', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'ON', 'AS', 'FROM', 'JOIN', 'SET', 'VALUES', 'WHEN', 'THEN', 'ELSE', 'CASE', 'IS', 'LIKE', 'EXISTS', 'BY', 'RETURNING', 'USING']);

/** Words that can follow a subquery in FROM when it has no name. */
const CLAUSE = new Set(['WHERE', 'GROUP', 'ORDER', 'LIMIT', 'HAVING', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'CROSS', 'OUTER', 'ON', 'USING', 'UNION', 'EXCEPT', 'INTERSECT', 'WINDOW', 'RETURNING', 'NATURAL']);

// ------------------------------------------------------------------ expression rewrites (whole statement)
function rewriteExpressions(toks: Tok[]): Tok[] {
  let t = toks.slice();
  // functions
  for (let i = 0; i < t.length; i++) {
    const tk = t[i];
    if (tk.k !== 'word') continue;
    const name = tk.v.toLowerCase();
    const p = nextSig(t, i + 1);
    const call = isOp(t[p], '(');
    if (call && name === 'strftime') {
      const c = closeParen(t, p);
      const args = splitTop(t, p + 1, c).map((a) => a.filter((x) => x.k !== 'ws'));
      if (args.length === 2 && args[0].length === 1 && args[0][0].k === 'str' && args[1].length === 1 && args[1][0].k === 'str' && args[1][0].v === 'now') {
        const fmt = (args[0][0] as { v: string }).v;
        const MAP: Record<string, string> = { '%Y-%m-%dT%H:%M:%SZ': "'%Y-%m-%dT%H:%i:%sZ'", '%Y-%m-%d': "'%Y-%m-%d'", '%Y-%m-%d %H:%M:%S': "'%Y-%m-%d %H:%i:%s'" };
        if (MAP[fmt]) { t.splice(i, c - i + 1, raw(`DATE_FORMAT(UTC_TIMESTAMP(), ${MAP[fmt]})`)); continue; }
      }
      throw new SqlError('unsupported strftime() form');
    }
    if (call && (name === 'date' || name === 'datetime')) {
      const c = closeParen(t, p);
      const args = splitTop(t, p + 1, c);
      const a0 = args[0].filter((x) => x.k !== 'ws');
      if (a0.length === 1 && a0[0].k === 'str' && a0[0].v === 'now') {
        const fmt = name === 'date' ? "'%Y-%m-%d'" : "'%Y-%m-%d %H:%i:%s'";
        const base = name === 'date' ? 'UTC_DATE()' : 'UTC_TIMESTAMP()';
        if (args.length === 1) { t.splice(i, c - i + 1, raw(`DATE_FORMAT(${base}, ${fmt})`)); continue; }
        if (args.length === 2) {
          // date('now', '+' || n || ' days')  →  date + INTERVAL n DAY
          const mod = args[1];
          t.splice(i, c - i + 1, raw(`DATE_FORMAT(${base} + INTERVAL CAST(REPLACE(REPLACE(`), ...mod, raw(`, ' days', ''), ' day', '') AS SIGNED) DAY, ${fmt})`));
          continue;
        }
      }
      if (name === 'date' && (args.length === 1 || args.length === 2) && a0.length) {
        // date(x) / date(x, '+' || n || ' days') on a stored 'YYYY-MM-DD…' text → the same text answer as SQLite
        const day = [raw('DATE(LEFT('), ...args[0], raw(', 10))')];
        const shifted = args.length === 2
          ? [raw('('), ...day, raw(' + INTERVAL CAST(REPLACE(REPLACE('), ...args[1], raw(", ' days', ''), ' day', '') AS SIGNED) DAY)")]
          : day;
        t.splice(i, c - i + 1, raw('DATE_FORMAT('), ...shifted, raw(", '%Y-%m-%d')"));
        continue;
      }
      throw new SqlError(`unsupported ${name}() form`);
    }
    if (call && name === 'julianday') {
      // only whole days are compared in this app: julianday(a) - julianday(b) = days between two dates
      const c = closeParen(t, p);
      const args = splitTop(t, p + 1, c);
      const a0 = args[0].filter((x) => x.k !== 'ws');
      if (args.length !== 1 || (a0.length === 1 && a0[0].k === 'str' && a0[0].v === 'now')) throw new SqlError('unsupported julianday() form');
      t.splice(i, c - i + 1, raw('TO_DAYS(LEFT('), ...args[0], raw(', 10))'));
      continue;
    }
    if (call && name === 'length') { t[i] = raw('CHAR_LENGTH'); continue; }
    if (call && name === 'json_extract') {
      const c = closeParen(t, p);
      t.splice(c + 1, 0, raw(')'));
      t[i] = raw('JSON_UNQUOTE(JSON_EXTRACT');
      continue;
    }
    if (call && name === 'json') {
      // json('true') etc.: a JSON value, kept as JSON inside json_object()
      t[i] = raw('JSON_EXTRACT');
      const c = closeParen(t, p);
      t.splice(c, 0, raw(", '$'"));
      continue;
    }
    if (call && (name === 'max' || name === 'min')) {
      const c = closeParen(t, p);
      if (splitTop(t, p + 1, c).length >= 2) t[i] = raw(name === 'max' ? 'GREATEST' : 'LEAST');
      continue;
    }
    if (call && name === 'group_concat') {
      const c = closeParen(t, p);
      const parts = splitTop(t, p + 1, c);
      if (parts.length === 2) t.splice(p + 1, c - p - 1, ...parts[0], raw(' SEPARATOR '), ...parts[1]);
      continue;
    }
    if (call && (name === 'random' || name === 'randomblob' || name === 'typeof' || name === 'printf' || name === 'unixepoch' || name === 'glob' || name === 'iif')) {
      throw new SqlError(`${name}() is not supported on MariaDB here`);
    }
    if (name === 'cast' && call) {
      const c = closeParen(t, p);
      const as = findTop(t, ['AS'], p + 1, c);
      if (as >= 0) {
        const ty = nextSig(t, as + 1);
        const T = isWord(t[ty]) ? t[ty].v.toUpperCase() : '';
        const M: Record<string, string> = { INTEGER: 'SIGNED', INT: 'SIGNED', TEXT: 'CHAR', REAL: 'DOUBLE', NUMERIC: 'DECIMAL(30,10)' };
        if (M[T]) t[ty] = raw(M[T]);
      }
      continue;
    }
    if (name.toUpperCase() === 'COLLATE') {
      const n2 = nextSig(t, i + 1);
      if (isWord(t[n2])) {
        const c = t[n2].v.toUpperCase();
        t[n2] = raw(c === 'NOCASE' ? 'utf8mb4_general_ci' : c === 'BINARY' ? 'utf8mb4_bin' : c === 'RTRIM' ? 'utf8mb4_bin' : t[n2].v);
      }
      continue;
    }
    if (tk.v.toUpperCase() === 'GLOB' || tk.v.toUpperCase() === 'REGEXP' || tk.v.toUpperCase() === 'PRAGMA') throw new SqlError(`${tk.v} is not supported on MariaDB here`);
  }
  // a IS b / a IS NOT b with a value (not NULL/TRUE/FALSE) → null-safe equals
  for (let i = 0; i < t.length; i++) {
    if (!isWord(t[i], 'IS')) continue;
    let j = nextSig(t, i + 1); let not = false;
    if (isWord(t[j], 'NOT')) { not = true; j = nextSig(t, j + 1); }
    if (isWord(t[j], 'NULL') || isWord(t[j], 'TRUE') || isWord(t[j], 'FALSE')) continue;
    const l = operandBefore(t, i);
    const rEnd = operandAfter(t, j);
    const left = t.slice(l, i), right = t.slice(j, rEnd);
    const rep = [raw(not ? 'NOT (' : '('), ...left, raw(' <=> '), ...right, raw(')')];
    t.splice(l, rEnd - l, ...rep);
    i = l + rep.length - 1;
  }
  // FROM (SELECT …) / JOIN (SELECT …) without a name: MariaDB requires one
  let n = 0;
  for (let i = 0; i < t.length; i++) {
    if (!isOp(t[i], '(')) continue;
    const before = t[prevSig(t, i - 1)];
    if (!isWord(before, 'FROM') && !isWord(before, 'JOIN')) continue;
    if (!isWord(t[nextSig(t, i + 1)], 'SELECT') && !isWord(t[nextSig(t, i + 1)], 'WITH')) continue;
    const c = closeParen(t, i);
    const after = t[nextSig(t, c + 1)];
    const named = after && (after.k === 'qid' || (isWord(after) && (after.v.toUpperCase() === 'AS' || !CLAUSE.has(after.v.toUpperCase()))));
    if (!named) t.splice(c + 1, 0, raw(` AS _sub${++n}`));
  }
  // LIKE: case-insensitive like SQLite
  for (let i = 0; i < t.length; i++) {
    if (!isWord(t[i], 'LIKE')) continue;
    const end = operandAfter(t, i + 1);
    t.splice(end, 0, raw(' COLLATE utf8mb4_general_ci'));
  }
  // reserved-word column names (lower case = a name; SQL keywords are written in capitals)
  t = t.map((x) => (x.k === 'word' && RESERVED.has(x.v) ? ({ k: 'qid', v: x.v } as Tok) : x));
  return t;
}

// ------------------------------------------------------------------ statement plans
export type Plan =
  | { type: 'simple'; write: boolean; rows: boolean; toks: Tok[] }
  | { type: 'update-returning'; table: string; alias: string | null; where: Tok[] | null; update: Tok[]; ret: Tok[] }
  | { type: 'upsert'; table: string; match: Tok[]; insert: Tok[]; update: Tok[] | null; ret: Tok[] | null };

const words = (s: string): Tok[] => lex(s).toks;

/** Translates one D1 statement into a plan (cached by the caller per SQL text). */
export function plan(sql: string): Plan & { nParams: number } {
  const { toks: t0, nParams } = lex(sql.trim().replace(/;\s*$/, ''));
  if (t0.some((x) => isOp(x, ';'))) throw new SqlError('one statement at a time');
  let t = t0;
  const first = nextSig(t, 0);
  const verb = isWord(t[first]) ? t[first].v.toUpperCase() : '';
  if (verb === 'SELECT' || verb === 'WITH' || verb === 'VALUES' || verb === 'EXPLAIN') {
    if (verb === 'WITH' && /\b(INSERT|UPDATE|DELETE)\b/i.test(sql.replace(/'[^']*'/g, ''))) throw new SqlError('WITH ... INSERT/UPDATE/DELETE is not supported');
    return { type: 'simple', write: false, rows: true, toks: rewriteExpressions(t), nParams };
  }
  if (verb === 'INSERT' || verb === 'REPLACE') {
    // INSERT OR IGNORE / OR REPLACE
    const s = nextSig(t, first + 1);
    if (verb === 'INSERT' && isWord(t[s], 'OR')) {
      const how = nextSig(t, s + 1);
      const H = isWord(t[how]) ? t[how].v.toUpperCase() : '';
      if (H === 'IGNORE') t = [...t.slice(0, first), raw('INSERT IGNORE'), ...t.slice(how + 1)];
      else if (H === 'REPLACE') t = [...t.slice(0, first), raw('REPLACE'), ...t.slice(how + 1)];
      else throw new SqlError(`INSERT OR ${H} is not supported`);
    }
    const oc = findTop(t, ['ON', 'CONFLICT']);
    if (oc >= 0) {
      // ON CONFLICT [(target)] DO NOTHING | DO UPDATE SET ...
      let k = nextSig(t, nextSig(t, oc + 1) + 1);
      let target: string[] | null = null;
      if (isOp(t[k], '(')) {
        const c = closeParen(t, k);
        target = splitTop(t, k + 1, c).map((x) => { const w = x.filter((y) => y.k !== 'ws'); if (w.length !== 1 || (w[0].k !== 'word' && w[0].k !== 'qid')) throw new SqlError('ON CONFLICT target must be column names'); return (w[0] as { v: string }).v; });
        k = nextSig(t, c + 1);
      }
      if (!isWord(t[k], 'DO')) throw new SqlError('bad ON CONFLICT');
      const act = nextSig(t, k + 1);
      if (isWord(t[act], 'NOTHING')) {
        const rest = t.slice(act + 1);
        const head = t.slice(0, oc);
        const f = nextSig(head, 0);
        if (isWord(head[f], 'INSERT')) head[f] = raw('INSERT IGNORE');
        return { type: 'simple', write: true, rows: findTop(rest, ['RETURNING']) >= 0, toks: rewriteExpressions([...head, ...rest]), nParams };
      }
      if (!isWord(t[act], 'UPDATE') || !target) throw new SqlError('bad ON CONFLICT DO UPDATE');
      return { ...upsertPlan(t, first, oc, target, nextSig(t, act + 1)), nParams };
    }
    return { type: 'simple', write: true, rows: findTop(t, ['RETURNING']) >= 0, toks: rewriteExpressions(t), nParams };
  }
  if (verb === 'DELETE') return { type: 'simple', write: true, rows: findTop(t, ['RETURNING']) >= 0, toks: rewriteExpressions(t), nParams };
  if (verb === 'UPDATE') {
    const r = findTop(t, ['RETURNING']);
    if (r < 0) return { type: 'simple', write: true, rows: false, toks: rewriteExpressions(t), nParams };
    const set = findTop(t, ['SET']);
    const name = nextSig(t, first + 1);
    if (!(t[name].k === 'word' || t[name].k === 'qid')) throw new SqlError('bad UPDATE');
    const a = nextSig(t, name + 1);
    const alias = a < set && (t[a].k === 'word' || t[a].k === 'qid') ? (t[a] as { v: string }).v : null;
    const w = findTop(t, ['WHERE'], set, r);
    return {
      type: 'update-returning', nParams,
      table: (t[name] as { v: string }).v, alias,
      where: w >= 0 ? rewriteExpressions(t.slice(w + 1, r)) : null,
      update: rewriteExpressions(t.slice(0, r)),
      ret: rewriteExpressions(t.slice(r + 1)),
    };
  }
  throw new SqlError(`statement not supported: ${verb || '?'}`);
}

function upsertPlan(t: Tok[], first: number, oc: number, target: string[], setAt: number): Plan {
  // INSERT INTO table (cols) VALUES (vals) ON CONFLICT (target) DO UPDATE SET assigns [WHERE cond] [RETURNING ret]
  let i = nextSig(t, first + 1);
  if (!isWord(t[i], 'INTO')) throw new SqlError('upsert needs INSERT INTO');
  i = nextSig(t, i + 1);
  const table = (t[i] as { v: string }).v;
  const cp = nextSig(t, i + 1);
  if (!isOp(t[cp], '(')) throw new SqlError('upsert needs a column list');
  const cc = closeParen(t, cp);
  const cols = splitTop(t, cp + 1, cc).map((x) => (x.filter((y) => y.k !== 'ws')[0] as { v: string }).v);
  const vk = nextSig(t, cc + 1);
  if (!isWord(t[vk], 'VALUES')) throw new SqlError('upsert needs VALUES (one row)');
  const vp = nextSig(t, vk + 1);
  const vc = closeParen(t, vp);
  if (nextSig(t, vc + 1) !== oc) throw new SqlError('upsert supports one row only');
  const vals = splitTop(t, vp + 1, vc);
  if (vals.length !== cols.length) throw new SqlError('upsert column/value count differs');
  const valOf = (col: string) => { const k = cols.indexOf(col); if (k < 0) throw new SqlError(`upsert: ${col} is not inserted`); return vals[k]; };

  if (!isWord(t[setAt], 'SET')) throw new SqlError('bad DO UPDATE');
  const ret = findTop(t, ['RETURNING'], setAt);
  const end = ret >= 0 ? ret : t.length;
  const where = findTop(t, ['WHERE'], setAt, end);
  let assigns = t.slice(setAt + 1, where >= 0 ? where : end);
  // excluded.col → the value that was going to be inserted
  const sub: Tok[] = [];
  for (let k = 0; k < assigns.length; k++) {
    const a = assigns[k];
    if (isWord(a, 'EXCLUDED') && isOp(assigns[k + 1], '.') && (assigns[k + 2]?.k === 'word' || assigns[k + 2]?.k === 'qid')) {
      sub.push(raw('('), ...valOf((assigns[k + 2] as { v: string }).v), raw(')'));
      k += 2; continue;
    }
    sub.push(a);
  }
  assigns = sub;
  const match: Tok[] = [];
  target.forEach((col, n) => { if (n) match.push(raw(' AND ')); match.push({ k: 'qid', v: table }, raw('.'), { k: 'qid', v: col }, raw(' = ('), ...valOf(col), raw(')')); });
  const cond = where >= 0 ? t.slice(where + 1, end) : null;
  const insert = [...t.slice(0, oc), ...(ret >= 0 ? [raw(' RETURNING '), ...t.slice(ret + 1)] : [])];
  const update = [raw('UPDATE '), { k: 'qid', v: table } as Tok, raw(' SET '), ...assigns, raw(' WHERE '), ...match, ...(cond ? [raw(' AND ('), ...cond, raw(')')] : [])];
  return {
    type: 'upsert', table,
    match: rewriteExpressions(match),
    insert: rewriteExpressions(insert),
    update: rewriteExpressions(update),
    ret: ret >= 0 ? rewriteExpressions(t.slice(ret + 1)) : null,
  };
}

// ------------------------------------------------------------------ rendering with values
export type Value = string | number | boolean | null | bigint | ArrayBuffer | ArrayBufferView;

/** Escapes one bound value the way D1 accepts it. */
export function sqlValue(v: unknown): string {
  if (v === null) return 'NULL';
  if (v === undefined) throw new SqlError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new SqlError('D1_TYPE_ERROR: number is not finite'); return String(v); }
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'string') return mysql.escape(v);
  if (v instanceof ArrayBuffer) return mysql.escape(Buffer.from(v));
  if (ArrayBuffer.isView(v)) return mysql.escape(Buffer.from(v.buffer, v.byteOffset, v.byteLength));
  throw new SqlError(`D1_TYPE_ERROR: Type '${typeof v}' not supported`);
}

/** Final SQL text for MariaDB: names quoted, string literals re-escaped for MariaDB, parameters escaped. */
export function render(toks: Tok[], params: unknown[]): string {
  let out = '';
  for (const t of toks) {
    switch (t.k) {
      case 'ws': out += ' '; break;
      case 'str': out += "'" + t.v.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/\0/g, '\\0') + "'"; break;
      case 'qid': out += '`' + t.v.replace(/`/g, '``') + '`'; break;
      case 'param': {
        if (t.i > params.length) throw new SqlError(`D1_RANGE_ERROR: wrong number of parameters (needs ${t.i}, got ${params.length})`);
        out += sqlValue(params[t.i - 1]); break;
      }
      case 'op': out += t.v; break;
      default: out += t.v;
    }
  }
  return out;
}
export const sqlOf = (s: string) => words(s);
