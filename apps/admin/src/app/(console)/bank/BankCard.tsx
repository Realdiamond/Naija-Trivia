'use client';
/**
 * One question in the bank, as on the old question review page: the right answer marked, the
 * wrong ones under it, the fact and the source, and Approve, Needs fix and Reject. Tapping the
 * decision that is already on takes it back. "Edit or add a note" opens the wording, the answers,
 * the fact and a note; saving a change marks it "needs fix" until someone approves it.
 */
import Link from 'next/link';
import { useState, useTransition } from 'react';
import type { AdminBankItem, BankDecision } from '@sheyyousabi/shared-types';
import { watDateTime, watDay } from '../../../lib/format';
import { useToast } from '../../../lib/toast';
import { clearBank, decideBank, restoreBank, saveBankEdits, type BankResult } from './actions';

const DECISIONS: { value: BankDecision; label: string }[] = [
  { value: 'approved', label: 'Approve' },
  { value: 'fix', label: 'Needs fix' },
  { value: 'rejected', label: 'Reject' },
];
const PILL: Record<BankDecision, string> = { approved: 'Approved', fix: 'Needs fix', rejected: 'Rejected' };

/** Where the question is in the game, in words. */
function placeLabel(item: AdminBankItem): { text: string; live: boolean } {
  switch (item.in_game?.status) {
    case undefined:
      return { text: 'New draft', live: false };
    case 'live':
      return { text: 'Live now', live: true };
    case 'suspended':
      return { text: 'Suspended in the game', live: false };
    case 'retired':
      return { text: 'Retired in the game', live: false };
    default:
      return { text: 'In the game’s review queue', live: false };
  }
}

export function BankCard({
  item,
  canWrite,
  canReview,
}: {
  item: AdminBankItem;
  canWrite: boolean;
  canReview: boolean;
}) {
  const [state, setState] = useState<BankResult>({ message: null, error: false });
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const toast = useToast();

  const review = item.review;
  const decision = review?.decision ?? null;
  const e = review?.edits ?? {};
  const text = e.q || item.text;
  const right = e.right || item.right;
  const wrong = item.wrong.map((w, i) => e.wrong?.[i] || w);
  const fact = e.fact !== undefined ? e.fact : (item.fact ?? '');
  const edited =
    (Boolean(e.q) && e.q !== item.text) ||
    (Boolean(e.right) && e.right !== item.right) ||
    (e.fact !== undefined && e.fact !== (item.fact ?? '')) ||
    wrong.some((w, i) => w !== item.wrong[i]);
  const firm = decision === 'approved' || decision === 'rejected';
  // Writers can't undo an approval or a rejection; the server says so too.
  const canChange = canWrite && !item.locked && (canReview || !firm);
  const place = placeLabel(item);
  const closest = item.type === 'closest_number';
  const ref = item.ref;

  const finish = (result: BankResult, undo?: () => Promise<BankResult>) => {
    if (result.error) {
      setState(result);
      return;
    }
    setState({ message: null, error: false });
    if (result.message)
      toast({ text: result.message, ...(undo ? { undo, undone: `${ref} is as it was.` } : {}) });
  };

  const decide = (value: BankDecision) => {
    const next = decision === value ? null : value;
    const before = review ? { decision: review.decision, note: review.note } : null;
    start(async () => finish(await decideBank(ref, next), () => restoreBank(ref, before)));
  };

  const save = (form: HTMLFormElement) => {
    const data = new FormData(form);
    const value = (k: string) => String(data.get(k) ?? '').trim();
    start(async () => {
      const result = await saveBankEdits(ref, {
        q: value('q'),
        right: value('right'),
        wrong: item.wrong.map((_, i) => value(`w${i}`)),
        fact: value('fact'),
        note: value('note'),
      });
      finish(result);
      if (!result.error) setOpen(false);
    });
  };

  const clear = () => start(async () => finish(await clearBank(ref)));

  return (
    <article className={`qcard bank-card${decision ? ` d-${decision}` : ''}`} data-testid={`bank-${ref}`}>
      <div className="qcard-meta">
        <span className="mono">{ref}</span>
        <span className={`chip${place.live ? ' live' : ''}`}>{place.text}</span>
        <span className="difficulty">Difficulty {item.difficulty}/5</span>
        {item.by_robot ? (
          <span className="chip" title="Researched by the question robot" data-testid={`bank-robot-${ref}`}>
            🤖 Robot
          </span>
        ) : null}
        {item.link && item.link.status !== 'ok' ? (
          <span
            className="chip warn"
            title={`Checked ${item.link.checked_at.slice(0, 10)}`}
            data-testid={`bank-link-${ref}`}
          >
            {item.link.status === 'broken'
              ? `🔗 Link broken: ${item.link.detail}`
              : `🔗 Link not checked: ${item.link.detail}`}
          </span>
        ) : null}
        {item.region_tag ? <span className="chip">{item.region_tag}</span> : null}
        {item.valid_until ? <span className="chip">until {watDay(item.valid_until)}</span> : null}
        {decision ? (
          <span className={`pill d-${decision}`} data-testid={`bank-pill-${ref}`}>
            {PILL[decision]}
          </span>
        ) : null}
      </div>
      <h3 className="qcard-text">{text}</h3>
      {e.q && e.q !== item.text ? <p className="bank-was">{item.text}</p> : null}
      <ul className="qcard-opts">
        {closest ? (
          <>
            <li className="right">
              <span className="k">Answer</span>
              <span>{right || '—'}</span>
            </li>
            <li>
              <span className="k">How</span>
              <span>Players type a number; the closest wins</span>
            </li>
          </>
        ) : (
          <>
            <li className="right">
              <span className="k">Right</span>
              <span>{right}</span>
            </li>
            {wrong.map((w, i) => (
              <li key={i}>
                <span className="k">Wrong</span>
                <span>{w}</span>
              </li>
            ))}
          </>
        )}
      </ul>
      {fact ? (
        <p className="qcard-fact">
          <b>Did you know?</b> {fact}
        </p>
      ) : null}
      {item.sources.length > 0 ? (
        <div className="bank-sources">
          {item.sources.map((s) => (
            <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">
              Source: {s.title || s.url}
            </a>
          ))}
        </div>
      ) : (
        <span className="muted small">No source yet</span>
      )}
      {edited ? <p className="bank-edited">Edited on this page</p> : null}
      {review?.note ? (
        <p className="qcard-fact">
          <b>Note:</b> {review.note}
        </p>
      ) : null}
      {item.changed_since_review ? (
        <p className="bank-warn">The bank’s copy changed after this decision. Check it again.</p>
      ) : null}
      {review?.send_error ? (
        <p className="error" data-testid={`bank-error-${ref}`}>
          Not added to the game: {review.send_error}
        </p>
      ) : null}
      {item.waiting ? (
        <p className="bank-waiting" data-testid={`bank-waiting-${ref}`}>
          {item.in_game ? 'Changes the game’s copy' : 'Goes into the game'} with the next “Add to the game”.
        </p>
      ) : null}
      {item.locked ? (
        <p className="muted small">
          Retired in the game. To work on it again, reopen it on the{' '}
          <Link href={`/questions/${item.in_game!.id}`}>Questions page</Link>.
        </p>
      ) : null}

      <div className="bank-actions" role="group" aria-label={`Decision on ${ref}`}>
        {DECISIONS.map((d) => (
          <button
            key={d.value}
            type="button"
            className={`bank-act a-${d.value}`}
            aria-pressed={decision === d.value}
            disabled={
              pending || !canChange || ((d.value === 'approved' || d.value === 'rejected') && !canReview)
            }
            onClick={() => decide(d.value)}
            data-testid={`bank-${d.value}-${ref}`}
          >
            {d.label}
          </button>
        ))}
      </div>

      <details className="bank-edit" open={open} onToggle={(ev) => setOpen(ev.currentTarget.open)}>
        <summary data-testid={`bank-edit-${ref}`}>Edit or add a note</summary>
        {/* Remounted after each save, so the fields show what was saved. */}
        <form
          key={review?.at ?? 'none'}
          className="bank-form"
          onSubmit={(ev) => {
            ev.preventDefault();
            save(ev.currentTarget);
          }}
        >
          <label>
            Question
            <textarea name="q" rows={2} maxLength={160} defaultValue={text} disabled={!canChange} />
          </label>
          <label>
            {closest ? 'Answer (a number)' : 'Right answer'}
            <input name="right" maxLength={60} defaultValue={right} disabled={!canChange} />
          </label>
          {closest
            ? null
            : wrong.map((w, i) => (
                <label key={i}>
                  Wrong {i + 1}
                  <input name={`w${i}`} maxLength={60} defaultValue={w} disabled={!canChange} />
                </label>
              ))}
          <label>
            Did you know (fact)
            <textarea name="fact" rows={2} maxLength={200} defaultValue={fact} disabled={!canChange} />
          </label>
          <label>
            Note
            <textarea
              name="note"
              rows={2}
              maxLength={1000}
              defaultValue={review?.note ?? ''}
              placeholder="What is wrong, or anything to check"
              disabled={!canChange}
            />
          </label>
          <div className="row">
            <button
              type="submit"
              className="primary"
              disabled={pending || !canChange}
              data-testid={`bank-save-${ref}`}
            >
              Save changes
            </button>
            {review ? (
              <button
                type="button"
                disabled={pending || !canChange}
                onClick={clear}
                data-testid={`bank-clear-${ref}`}
              >
                Clear my decision
              </button>
            ) : null}
          </div>
          {canWrite && !canChange && !item.locked ? (
            <p className="muted small">
              Only a fact-checker or an editor can change it once it is {PILL[decision!].toLowerCase()}.
            </p>
          ) : null}
        </form>
      </details>

      <div className="qcard-foot">
        <span className="muted">
          {review?.by && review.decision
            ? `${PILL[review.decision]} by ${review.by} · ${watDateTime(review.at)}`
            : ''}
          {!review?.decision && item.added_on ? `Written ${watDay(item.added_on)}` : ''}
        </span>
        {item.in_game ? <Link href={`/questions/${item.in_game.id}`}>Open in Questions</Link> : null}
      </div>
      {state.message ? <p className={state.error ? 'error' : 'ok'}>{state.message}</p> : null}
    </article>
  );
}
