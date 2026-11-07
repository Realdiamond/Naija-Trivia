'use client';
/**
 * Import a CSV (the owner's asks of 7 Nov 2026): a blank template to start from; the column
 * names checked the moment a file is picked (exactly ours, no typos); then "Check the file" shows
 * every row as it will arrive, and only "Approve and import" saves anything.
 */
import { useMemo, useState, useTransition } from 'react';
import {
  IMPORT_COLUMNS,
  importHeaderProblems,
  type AdminImportPreviewRow,
  type AdminImportResponse,
} from '@sheyyousabi/shared-types';
import { STATUS_LABEL } from '../../../lib/content';
import { nameOf, type CategoryChoice } from '../../../lib/categoryNames';
import { importCsv } from '../questions/actions';

/** The first line of a CSV file, split into its cells (quotes understood). */
export function headerOf(csv: string): string[] {
  const text = csv.replace(/^\uFEFF/, '');
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      cells.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') break;
    else cell += c;
  }
  cells.push(cell);
  return cells;
}

const TEMPLATE_NAME = 'sheyyousabi-questions-template.csv';

function downloadTemplate() {
  const blob = new Blob([`${IMPORT_COLUMNS.join(',')}\r\n`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = TEMPLATE_NAME;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

type Show = 'all' | 'add' | 'skip' | 'error';
const PAGE = 50;

export function ImportForm({
  canPublish,
  categories,
}: {
  canPublish: boolean;
  categories: CategoryChoice[];
}) {
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [headerProblems, setHeaderProblems] = useState<string[]>([]);
  const [publish, setPublish] = useState(false);
  const [result, setResult] = useState<AdminImportResponse | null>(null);
  const [preview, setPreview] = useState<AdminImportPreviewRow[]>([]);
  const [show, setShow] = useState<Show>('all');
  const [shown, setShown] = useState(PAGE);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // What is happening now, said in words rather than only a faded button.
  const [doing, setDoing] = useState<'check' | 'import' | null>(null);
  const lines = csv ? Math.max(0, csv.split('\n').filter((l) => l.trim() !== '').length - 1) : 0;

  const run = (dryRun: boolean) =>
    start(async () => {
      setDoing(dryRun ? 'check' : 'import');
      if (!csv) return;
      const reply = await importCsv(csv, dryRun, publish);
      setResult(reply.result);
      if (dryRun) {
        setPreview(reply.result?.preview ?? []);
        setShow('all');
        setShown(PAGE);
      }
      setError(reply.error);
      setDoing(null);
    });

  const total = result ? Object.values(result.created).reduce((a, b) => a + b, 0) : 0;
  const goLive = result?.created.live ?? 0;
  const created = result
    ? Object.entries(result.created)
        .filter(([, n]) => n > 0)
        .map(([s, n]) => `${n} ${STATUS_LABEL[s as keyof typeof STATUS_LABEL].toLowerCase()}`)
        .join(', ')
    : '';
  const counts = useMemo(
    () => ({
      all: preview.length,
      add: preview.filter((r) => r.outcome === 'add').length,
      skip: preview.filter((r) => r.outcome === 'skip').length,
      error: preview.filter((r) => r.outcome === 'error').length,
    }),
    [preview],
  );
  const visible = preview.filter((r) => show === 'all' || r.outcome === show);
  // Notes about the whole file (e.g. a category switched off), not one row.
  const fileNotes = result?.warnings.filter((w) => w.line === 0) ?? [];

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row spread">
          <h2>Start from our template</h2>
          <button type="button" onClick={downloadTemplate} data-testid="import-template">
            Download a blank template
          </button>
        </div>
        <p className="muted small">
          A CSV with our {IMPORT_COLUMNS.length} column names and nothing else: fill one row per question, in
          Excel, Google Sheets or Numbers, and save it as CSV. Keep the first line exactly as it is.
        </p>
        <details>
          <summary data-testid="import-columns">What goes in each column</summary>
          <ColumnGuide />
        </details>
      </div>

      <div className="card stack">
        <label>
          CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            data-testid="import-file"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              setResult(null);
              setPreview([]);
              setError(null);
              setFileName(file?.name ?? '');
              const text = file ? await file.text() : null;
              setCsv(text);
              setHeaderProblems(text ? importHeaderProblems(headerOf(text)) : []);
            }}
          />
        </label>
        {headerProblems.length > 0 ? (
          <div className="error stack" role="alert" data-testid="import-header-problems">
            <b>Fix the first line of {fileName}, the column names, then pick the file again:</b>
            <ul className="problems">
              {headerProblems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <span className="small">Or start from the blank template above.</span>
          </div>
        ) : null}
        {canPublish ? (
          <label className="check">
            <input
              type="checkbox"
              checked={publish}
              onChange={(e) => {
                setPublish(e.target.checked);
                // The check's numbers were for the other choice: check again.
                setResult(null);
                setPreview([]);
              }}
              data-testid="import-publish"
            />{' '}
            Publish the rows already approved in the question bank
          </label>
        ) : null}
        <div className="row">
          <button
            type="button"
            disabled={!csv || headerProblems.length > 0 || pending}
            onClick={() => run(true)}
            data-testid="import-check"
          >
            Check the file
          </button>
        </div>
        {pending && doing ? (
          <p className="muted" role="status" data-testid="import-working">
            {doing === 'check'
              ? `Checking ${lines.toLocaleString('en-NG')} rows…`
              : `Importing ${total} questions…`}
          </p>
        ) : null}
      </div>

      {error ? (
        <p className="error" role="alert" data-testid="import-error">
          {error}
        </p>
      ) : null}
      {result ? (
        <div className="card stack" data-testid="import-result">
          <h2>
            {result.dry_run ? `Checked ${fileName}` : `Imported ${fileName}`}: {result.rows} rows
          </h2>
          <p className={result.dry_run ? '' : 'ok'}>
            {total > 0
              ? `${result.dry_run ? 'Would add' : 'Added'} ${total}: ${created}.`
              : 'Nothing new to add.'}{' '}
            {result.skipped > 0
              ? `${result.skipped} skipped (already in the game, rejected, or a copy).`
              : ''}
            {result.dry_run && result.errors.length > 0 ? ` ${counts.error} with problems are left out.` : ''}
          </p>
          {fileNotes.map((w) => (
            <p key={w.ref} className="muted small">
              {w.message}
            </p>
          ))}
          {result.dry_run ? (
            <>
              <p className="small">Look over the questions below. Nothing is saved until you approve.</p>
              <div className="cat-chips" role="group" aria-label="Show">
                {(
                  [
                    ['all', 'All'],
                    ['add', 'To add'],
                    ['skip', 'Skipped'],
                    ['error', 'Problems'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={show === key}
                    onClick={() => {
                      setShow(key);
                      setShown(PAGE);
                    }}
                    data-testid={`preview-show-${key}`}
                  >
                    {label} ({counts[key]})
                  </button>
                ))}
              </div>
              <div className="qcards" data-testid="import-preview">
                {visible.slice(0, shown).map((row) => (
                  <PreviewCard key={row.line} row={row} categories={categories} />
                ))}
              </div>
              {visible.length > shown ? (
                <button type="button" onClick={() => setShown((n) => n + PAGE)} data-testid="preview-more">
                  Show {Math.min(PAGE, visible.length - shown)} more of {visible.length - shown}
                </button>
              ) : null}
              {total > 0 ? (
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={pending}
                    onClick={() => run(false)}
                    data-testid="import-run"
                  >
                    {goLive > 0
                      ? `Approve and import ${total} ${total === 1 ? 'question' : 'questions'}, ${goLive} go live`
                      : `Approve and import ${total} ${total === 1 ? 'question' : 'questions'}`}
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <Problems result={result} />
          )}
        </div>
      ) : null}
    </div>
  );
}

const OUTCOME: Record<AdminImportPreviewRow['outcome'], string> = {
  add: '',
  skip: 'Skipped',
  error: 'Left out',
};

function PreviewCard({ row, categories }: { row: AdminImportPreviewRow; categories: CategoryChoice[] }) {
  const right = row.type === 'closest_number' ? null : row.answer;
  return (
    <article
      className={`qcard ${row.outcome === 'error' ? 'preview-error' : row.outcome === 'skip' ? 'preview-skip' : ''}`}
      data-testid={`preview-${row.ref}`}
    >
      <div className="qcard-meta">
        <span>Line {row.line}</span>
        <span className="mono">{row.ref}</span>
        <span className="chip">{row.category_id ? nameOf(categories, row.category_id) : 'no category'}</span>
        <span>{row.type || 'no type'}</span>
        {row.difficulty !== null ? <span className="difficulty">Difficulty {row.difficulty}/5</span> : null}
        <span
          className={row.outcome === 'add' ? 'badge' : row.outcome === 'skip' ? 'badge off' : 'badge warn'}
          data-testid={`preview-outcome-${row.ref}`}
        >
          {row.outcome === 'add' && row.status ? STATUS_LABEL[row.status] : OUTCOME[row.outcome]}
        </span>
      </div>
      <p className="qtext">{row.text || <span className="muted">No question</span>}</p>
      {row.options.length > 0 ? (
        <ul className="preview-options">
          {row.options.map((o, i) => (
            <li key={i} className={o === right ? 'right' : ''}>
              {o === right ? '✓ ' : ''}
              {o}
            </li>
          ))}
        </ul>
      ) : row.answer ? (
        <p className="small">
          Answer: <b>{row.answer}</b>
        </p>
      ) : null}
      {row.fact ? <p className="small muted">{row.fact}</p> : null}
      {row.source_url ? (
        <a className="small" href={row.source_url} target="_blank" rel="noreferrer noopener">
          {row.source_url}
        </a>
      ) : null}
      {row.notes.length > 0 ? (
        <ul className={row.outcome === 'error' ? 'problems errors' : 'problems'}>
          {row.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

function Problems({ result }: { result: AdminImportResponse }) {
  return (
    <>
      {result.errors.length > 0 ? (
        <>
          <h3>{result.errors.length} problems: these rows are left out</h3>
          <table>
            <thead>
              <tr>
                <th>Line</th>
                <th>Id</th>
                <th>Problem</th>
              </tr>
            </thead>
            <tbody>
              {result.errors.map((p, i) => (
                <tr key={i}>
                  <td>{p.line}</td>
                  <td className="mono">{p.ref}</td>
                  <td>{p.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
      {result.warnings.filter((w) => w.line > 0).length > 0 ? (
        <>
          <h3>{result.warnings.filter((w) => w.line > 0).length} to look at</h3>
          <table>
            <tbody>
              {result.warnings
                .filter((w) => w.line > 0)
                .map((p, i) => (
                  <tr key={i}>
                    <td>{p.line}</td>
                    <td className="mono">{p.ref}</td>
                    <td>{p.message}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      ) : null}
    </>
  );
}

const GUIDE: Array<[column: string, needed: boolean, what: string]> = [
  ['id', true, 'Your own id for the row, new each time: letters, digits and dashes, e.g. FOOD-0123.'],
  ['category', true, 'The category’s id from the Categories page, e.g. food.'],
  ['subcategory', false, 'A smaller group inside it, e.g. soups.'],
  ['type', true, 'mcq4 (four options), true_false (two), or closest_number (a number to guess).'],
  ['difficulty', true, '1 (easy) to 5 (hard).'],
  ['question', true, 'As players read it, at most 120 characters, ending with ?'],
  [
    'option_a … option_d',
    true,
    'The options, 30 characters at most. true_false fills a and b; closest_number none.',
  ],
  ['correct_option', true, 'a, b, c or d. For closest_number, the number.'],
  ['fact', true, 'One line players see after answering, at most 160 characters.'],
  ['family_safe', true, 'true or false.'],
  [
    'valid_until',
    true,
    'Left empty, or the date the answer may change, like 2027-10-31 (needed for “As of …” questions).',
  ],
  ['region_tag', true, 'ALL, or one region: SW, SE, SS, N or NC.'],
  ['status', false, 'The question bank’s own column; the import doesn’t use it.'],
  ['source_url', false, 'A web link that confirms the answer. Every row needs one to be imported.'],
  ['source_title', false, 'The linked page’s name.'],
  ['added_on', false, 'The date the row was written.'],
  [
    'review_status',
    false,
    'approved (arrives approved), rejected (skipped), or empty, to check, fix needed (arrive in review).',
  ],
  ['reviewer', false, 'Who approved it.'],
  ['review_notes', false, 'Notes for the fact-checker.'],
];

function ColumnGuide() {
  return (
    <table data-testid="import-guide">
      <thead>
        <tr>
          <th>Column</th>
          <th>What to put</th>
        </tr>
      </thead>
      <tbody>
        {GUIDE.map(([column, needed, what]) => (
          <tr key={column}>
            <td className="mono">
              {column}
              {needed ? '' : <div className="muted small">can be left out</div>}
            </td>
            <td>{what}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
