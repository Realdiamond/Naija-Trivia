// Every SQL statement written in the site's code (../src, all `.prepare(…)` calls) is translated and then checked by
// MariaDB itself (a server-side PREPARE: syntax, tables and columns), against the real Hostinger schema.
// This catches a query the translator cannot handle before a visitor ever reaches it.
// Runs when PBT_TEST_DB is set (a scratch database: the schema is created in it).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { createPool } from '../src/db';
import { migrate } from '../src/migrate';
import { plan, render, type Tok } from '../src/sql';

const SRC = path.resolve(__dirname, '../../src');
const files = (d: string): string[] => readdirSync(d).flatMap((f) => {
  const p = path.join(d, f);
  return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
});

type Found = { where: string; sql: string; complete: boolean };
/** The SQL text of each prepare() call. Template parts that are constants in the same file are filled in. */
function extract(file: string): Found[] {
  const text = readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const consts = new Map<string, ts.Expression>();
  const visitConsts = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isStringLiteral(n.initializer) || ts.isNoSubstitutionTemplateLiteral(n.initializer) || ts.isTemplateExpression(n.initializer))) consts.set(n.name.text, n.initializer);
    ts.forEachChild(n, visitConsts);
  };
  visitConsts(sf);
  const value = (e: ts.Expression, depth = 0): { s: string; complete: boolean } => {
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return { s: e.text, complete: true };
    if (ts.isTemplateExpression(e)) {
      let s = e.head.text, complete = true;
      for (const span of e.templateSpans) {
        const ex = span.expression;
        if (ts.isIdentifier(ex) && consts.has(ex.text) && depth < 5) { const v = value(consts.get(ex.text)!, depth + 1); s += v.s; complete &&= v.complete; }
        else complete = false;
        s += span.literal.text;
      }
      return { s, complete };
    }
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const a = value(e.left, depth), b = value(e.right, depth);
      return { s: a.s + b.s, complete: a.complete && b.complete };
    }
    if (ts.isParenthesizedExpression(e)) return value(e.expression, depth);
    return { s: '', complete: false };
  };
  const out: Found[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'prepare' && n.arguments.length === 1) {
      const v = value(n.arguments[0]);
      if (v.s.trim()) out.push({ where: `${path.relative(SRC, file)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`, sql: v.s, complete: v.complete });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const url = process.env.PBT_TEST_DB;
const d = url ? describe : describe.skip;

d('every query in the site works on MariaDB', () => {
  const all = files(SRC).flatMap(extract);

  it('finds the queries', () => { expect(all.length).toBeGreaterThan(300); });

  it('translates and is accepted by MariaDB', async () => {
    const u = new URL(url!);
    const pool = createPool({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1), connectionLimit: 2 });
    const problems: string[] = [];
    let checked = 0, partial = 0;
    try {
      await migrate(pool, () => {});
      const conn = await pool.getConnection();
      const check = async (toks: Tok[], n: number) => {
        const s = render(toks, Array(n).fill(1));
        const st = await conn.prepare(s); // MariaDB parses it and checks every table and column, without running it
        await st.close();
      };
      const raw = (v: string): Tok => ({ k: 'raw', v });
      for (const f of all) {
        // template parts that could not be filled in become nothing; such statements are checked when they still parse
        try {
          const p = plan(f.sql);
          if (p.type === 'simple') await check(p.toks, p.nParams);
          else if (p.type === 'update-returning') {
            await check(p.update, p.nParams);
            await check([raw('SELECT '), ...p.ret, raw(' FROM '), { k: 'qid', v: p.table }, ...(p.alias ? [raw(' '), { k: 'qid', v: p.alias } as Tok] : []), ...(p.where ? [raw(' WHERE '), ...p.where] : [])], p.nParams);
          } else {
            await check(p.insert, p.nParams);
            await check([raw('SELECT 1 FROM '), { k: 'qid', v: p.table }, raw(' WHERE '), ...p.match], p.nParams);
            if (p.update) await check(p.update, p.nParams);
          }
          checked++;
        } catch (e) {
          if (f.complete) problems.push(`${f.where}: ${String((e as Error).message).slice(0, 220)}\n    ${f.sql.replace(/\s+/g, ' ').slice(0, 200)}`);
          else partial++;
        }
      }
      conn.release();
    } finally { await pool.end(); }
    console.log(`${checked} queries checked on MariaDB; ${partial} built from parts at run time were left to the browser tests`);
    expect(problems).toEqual([]);
  }, 120_000);
});
