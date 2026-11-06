/**
 * The question bank (doc 18 §12): every question by where it is in the workflow, as review cards
 * with the answers, the fact and the source, and the buttons to move each one on. Writers see
 * their own; editors can publish all the approved questions on the page at once.
 */
import Link from 'next/link';
import type { AdminProfile, AdminQuestionListResponse, QuestionStatus } from '@sheyyousabi/shared-types';
import { adminApi } from '../../../lib/api';
import { CATEGORY_NAME, STATUS_LABEL } from '../../../lib/content';
import { PublishAll } from './PublishAll';
import { QuestionCard } from './QuestionCard';

const ORDER: QuestionStatus[] = ['in_review', 'approved', 'live', 'draft', 'suspended', 'retired'];

interface Search {
  status?: string;
  category?: string;
  q?: string;
  cursor?: string;
}

export default async function Questions({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  // "all": a search across every status, so an id found nowhere in this tab is still found.
  const all = search.status === 'all';
  const status = ORDER.includes(search.status as QuestionStatus)
    ? (search.status as QuestionStatus)
    : 'in_review';
  const category = search.category && CATEGORY_NAME[search.category] ? search.category : '';
  const q = (search.q ?? '').trim();
  const query = new URLSearchParams({ limit: '50' });
  if (!all) query.set('status', status);
  if (category) query.set('category', category);
  if (q) query.set('q', q);
  if (search.cursor) query.set('cursor', search.cursor);
  const [me, page] = await Promise.all([
    adminApi<AdminProfile>('/admin/me'),
    adminApi<AdminQuestionListResponse>(`/admin/questions?${query}`),
  ]);
  const link = (over: Partial<Search>) => {
    const params = new URLSearchParams();
    const next = { status: all ? 'all' : status, category, q, ...over };
    for (const [k, v] of Object.entries(next)) if (v) params.set(k, v);
    return `/questions?${params}`;
  };
  const canPublish = me.permissions.includes('content.publish');

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Questions</h1>
        <div className="row">
          {me.permissions.includes('content.import') ? (
            <Link className="button" href="/import">
              Import a CSV
            </Link>
          ) : null}
          {me.permissions.includes('content.write') ? (
            <Link className="button primary" href="/questions/new" data-testid="new-question">
              New question
            </Link>
          ) : null}
        </div>
      </div>

      <nav className="tabs" aria-label="Status">
        {ORDER.map((s) => (
          <Link
            key={s}
            href={link({ status: s, cursor: undefined })}
            aria-current={!all && s === status ? 'page' : undefined}
          >
            {STATUS_LABEL[s]} <span className="muted">{page.counts[s].toLocaleString('en-NG')}</span>
          </Link>
        ))}
      </nav>

      <nav className="cat-chips" aria-label="Category">
        <Link href={link({ category: '', cursor: undefined })} aria-current={!category ? 'page' : undefined}>
          {me.categories ? 'All my categories' : 'All categories'}
        </Link>
        {/* Staff given some categories only see those (the Staff page sets them). */}
        {Object.entries(CATEGORY_NAME)
          .filter(
            ([value]) => !me.categories || me.categories.includes(value as (typeof me.categories)[number]),
          )
          .map(([value, name]) => (
            <Link
              key={value}
              href={link({ category: value, cursor: undefined })}
              aria-current={category === value ? 'page' : undefined}
            >
              {name}
            </Link>
          ))}
      </nav>

      <form action="/questions" className="inline" role="search">
        <input type="hidden" name="status" value={all ? 'all' : status} />
        {category ? <input type="hidden" name="category" value={category} /> : null}
        <label style={{ flex: 1 }}>
          Search
          <input name="q" defaultValue={q} placeholder="Words in the question, or an id like SLG-0007" />
        </label>
        <button type="submit">Search</button>
      </form>

      {q && !all ? (
        <p className="small">
          <Link href={link({ status: 'all', cursor: undefined })} data-testid="search-all">
            Search every status for “{q}”
          </Link>
        </p>
      ) : null}
      {all ? <p className="small muted">Results from every status for “{q}”.</p> : null}
      {page.questions.length === 0 ? (
        <div className="card">
          <p className="muted" data-testid="questions-empty">
            {q
              ? `No ${all ? '' : `${STATUS_LABEL[status].toLowerCase()} `}questions match “${q}”.`
              : `No ${STATUS_LABEL[status].toLowerCase()} questions here.`}
          </p>
        </div>
      ) : (
        <>
          {!all && status === 'approved' && canPublish ? (
            <PublishAll ids={page.questions.map((r) => r.id)} />
          ) : null}
          <div className="qcards" data-testid="question-list">
            {page.questions.map((r) => (
              <QuestionCard key={r.id} q={r} />
            ))}
          </div>
        </>
      )}
      {page.next_cursor ? <Link href={link({ cursor: page.next_cursor })}>Next page →</Link> : null}
    </>
  );
}
