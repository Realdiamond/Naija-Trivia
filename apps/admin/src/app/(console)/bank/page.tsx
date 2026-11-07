/**
 * The Question bank: the researched questions waiting for a check, one tab per category, the same
 * filters as the old question review page, and one card per question with Approve, Needs fix and
 * Reject. Decisions are shared by the whole team. Only approved questions go into the game, when
 * an editor presses "Add to the game". New questions arrive by themselves from the bank.
 */
import Link from 'next/link';
import {
  routes,
  type AdminBankListResponse,
  type AdminProfile,
  type AdminRobotKeysResponse,
  type BankSet,
  type BankShow,
} from '@sheyyousabi/shared-types';
import { adminApi } from '../../../lib/api';
import { categoryChoices, nameOf } from '../../../lib/categories';
import { watDateTime } from '../../../lib/format';
import { AddToGame } from './AddToGame';
import { BankCard } from './BankCard';
import { RobotKeys } from './RobotKeys';

const PAGE = 25;
const SHOW: { value: BankShow; label: string }[] = [
  { value: 'todo', label: 'To review' },
  { value: 'approved', label: 'Approved' },
  { value: 'fix', label: 'Needs fix' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
];
const SETS: { value: BankSet; label: string }[] = [
  { value: 'all', label: 'Both' },
  { value: 'live', label: 'Live now' },
  { value: 'draft', label: 'New drafts' },
];

interface Search {
  cat?: string;
  show?: string;
  set?: string;
  links?: string;
  q?: string;
  limit?: string;
}

export default async function QuestionBank({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  // The API keeps the category to one there is (and one this person works on).
  const cat = search.cat && /^[a-z][a-z0-9_]{1,23}$/.test(search.cat) ? search.cat : 'slang';
  const show = SHOW.some((s) => s.value === search.show) ? (search.show as BankShow) : 'todo';
  const set = SETS.some((s) => s.value === search.set) ? (search.set as BankSet) : 'all';
  const q = (search.q ?? '').trim().slice(0, 100);
  const links = search.links === 'broken' ? 'broken' : 'all';
  const limit = Math.min(1000, Math.max(PAGE, Number(search.limit) || PAGE));
  const query = new URLSearchParams({ category: cat, show, set, links, limit: String(limit) });
  if (q) query.set('q', q);
  const [page, categories, me] = await Promise.all([
    adminApi<AdminBankListResponse>(`/admin/bank?${query}`),
    categoryChoices(),
    adminApi<AdminProfile>('/admin/me'),
  ]);
  // Owners manage the question robot's key here.
  const robot = me.permissions.includes('staff.manage')
    ? await adminApi<AdminRobotKeysResponse>(routes.admin.robotKeys())
    : null;
  // Someone who works on some categories only gets one of theirs, whatever the link said.
  const shown = page.category;

  const link = (over: Partial<Search>) => {
    const params = new URLSearchParams();
    const next: Search = {
      cat: shown,
      show,
      set,
      q,
      links: links === 'broken' ? 'broken' : undefined,
      ...over,
    };
    for (const [k, v] of Object.entries(next)) {
      if (
        !v ||
        (k === 'show' && v === 'todo') ||
        (k === 'set' && v === 'all') ||
        (k === 'limit' && v === String(PAGE))
      )
        continue;
      params.set(k, v);
    }
    const s = params.toString();
    return s ? `/bank?${s}` : '/bank';
  };

  const { total, approved, fix, rejected } = page.totals;
  const done = approved + fix + rejected;
  const pct = (n: number) => `${total ? (n / total) * 100 : 0}%`;
  const left = page.matching - page.items.length;
  const here = page.categories.find((c) => c.id === shown);
  // The filter buttons' counts, for this category.
  const counts: Record<BankShow, number> = {
    todo: here ? here.total - here.reviewed : 0,
    approved: here?.approved ?? 0,
    fix: here?.fix ?? 0,
    rejected: here?.rejected ?? 0,
    all: here?.total ?? 0,
  };

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Question bank</h1>
        <p className="small muted" data-testid="bank-count">
          <b>{done.toLocaleString('en-NG')}</b> of {total.toLocaleString('en-NG')} reviewed · {approved}{' '}
          approved · {fix} need a fix · {rejected} rejected
        </p>
      </div>
      <div className="bank-meter" aria-hidden="true">
        <i className="m-approved" style={{ width: pct(approved) }} />
        <i className="m-fix" style={{ width: pct(fix) }} />
        <i className="m-rejected" style={{ width: pct(rejected) }} />
      </div>
      <p className="small muted bank-intro">
        Only questions approved here go into the game. New ones arrive from the bank by themselves
        {page.synced_at ? ` (last copied ${watDateTime(page.synced_at)})` : ''}.
      </p>

      {page.can_send && page.waiting.add + page.waiting.change > 0 ? (
        <AddToGame add={page.waiting.add} change={page.waiting.change} />
      ) : null}

      <nav className="cat-chips" aria-label="Category">
        {page.categories.map((c) => (
          <Link
            key={c.id}
            href={link({ cat: c.id, limit: undefined })}
            aria-current={c.id === shown ? 'page' : undefined}
            data-testid={`bank-tab-${c.id}`}
          >
            {nameOf(categories, c.id)}{' '}
            <small>
              {c.reviewed}/{c.total}
            </small>
          </Link>
        ))}
      </nav>

      <div className="bank-filters">
        <nav className="seg seg-5" aria-label="Show">
          {SHOW.map((s) => (
            <Link
              key={s.value}
              href={link({ show: s.value, limit: undefined })}
              aria-current={s.value === show ? 'page' : undefined}
              data-testid={`bank-show-${s.value}`}
            >
              <span>{s.label}</span>
              <small>{counts[s.value].toLocaleString('en-NG')}</small>
            </Link>
          ))}
        </nav>
        <nav className="seg seg-3" aria-label="Which questions">
          {SETS.map((s) => (
            <Link
              key={s.value}
              href={link({ set: s.value, limit: undefined })}
              aria-current={s.value === set ? 'page' : undefined}
              data-testid={`bank-set-${s.value}`}
            >
              <span>{s.label}</span>
            </Link>
          ))}
        </nav>
        {here && (here.broken_links > 0 || links === 'broken') ? (
          <Link
            className={links === 'broken' ? 'chip warn' : 'chip'}
            href={link({ links: links === 'broken' ? undefined : 'broken', limit: undefined })}
            aria-current={links === 'broken' ? 'page' : undefined}
            data-testid="bank-broken-links"
          >
            🔗{' '}
            {links === 'broken'
              ? 'Showing broken links only: show all'
              : `${here.broken_links} with a broken link`}
          </Link>
        ) : null}
        <form action="/bank" className="bank-search" role="search">
          <input type="hidden" name="cat" value={shown} />
          {links === 'broken' ? <input type="hidden" name="links" value="broken" /> : null}
          {show !== 'todo' ? <input type="hidden" name="show" value={show} /> : null}
          {set !== 'all' ? <input type="hidden" name="set" value={set} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Search question, answer or ID"
            aria-label="Search question, answer or ID"
            data-testid="bank-search"
          />
          <button type="submit">Search</button>
        </form>
      </div>

      {page.items.length === 0 ? (
        <div className="card">
          <p className="muted" data-testid="bank-empty">
            {q
              ? `No questions match “${q}” here.`
              : show === 'todo'
                ? 'Nothing left to review here. Pick another category or filter.'
                : 'No questions match.'}
          </p>
        </div>
      ) : (
        <div className="qcards bank-list" data-testid="bank-list">
          {page.items.map((item) => (
            <BankCard key={item.ref} item={item} canWrite={page.can_write} canReview={page.can_review} />
          ))}
        </div>
      )}
      {left > 0 ? (
        <Link
          className="button bank-more"
          href={link({ limit: String(limit + PAGE) })}
          scroll={false}
          data-testid="bank-more"
        >
          Show {Math.min(PAGE, left)} more ({left} left)
        </Link>
      ) : null}
      {robot ? <RobotKeys keys={robot.keys} dailyLimit={robot.daily_limit} /> : null}
    </>
  );
}
