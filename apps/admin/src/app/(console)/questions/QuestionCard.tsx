'use client';
/**
 * One question as a review card (like the question review page): the right answer marked, the
 * wrong ones under it, the fact and the source, and the workflow buttons this staff member may
 * use now. Sending back needs a note, so that button opens a note box first. Editing opens the
 * question's own page, which keeps its history.
 */
import Link from 'next/link';
import { useState, useTransition } from 'react';
import type { AdminQuestionRow, QuestionAction } from '@sheyyousabi/shared-types';
import { ACTION_LABEL, CATEGORY_NAME, percent, STATUS_LABEL } from '../../../lib/content';
import { moveQuestion, type FormState } from './actions';

const ORDER: readonly QuestionAction[] = [
  'approve',
  'publish',
  'submit',
  'restore',
  'reopen',
  'send_back',
  'suspend',
  'retire',
];
const DANGER: readonly QuestionAction[] = ['retire', 'suspend', 'send_back'];

export function QuestionCard({ q }: { q: AdminQuestionRow }) {
  const [state, setState] = useState<FormState>({ message: null, error: false });
  const [pending, start] = useTransition();
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState('');
  const actions = ORDER.filter((a) => q.allowed_actions.includes(a));
  const right = q.correct_index === null ? null : q.options[q.correct_index];
  const wrong = q.options.filter((_, i) => i !== q.correct_index);
  const dots = '●'.repeat(q.difficulty) + '○'.repeat(Math.max(0, 5 - q.difficulty));

  const run = (action: QuestionAction) => {
    if (action === 'send_back' && !noting) {
      setNoting(true);
      return;
    }
    if (action === 'send_back' && !note.trim()) {
      setState({ message: 'Write what needs fixing, then send it back.', error: true });
      return;
    }
    start(async () => {
      const result = await moveQuestion(q.id, action, action === 'send_back' ? note : '');
      setState(result.error ? result : { message: `${ACTION_LABEL[action]}: done.`, error: false });
      if (!result.error) {
        setNoting(false);
        setNote('');
      }
    });
  };

  return (
    <article className={`qcard s-${q.status}`} data-testid={`qcard-${q.external_ref ?? q.id}`}>
      <div className="qcard-meta">
        <span className="mono">{q.external_ref ?? q.id}</span>
        <span className="chip">{CATEGORY_NAME[q.category_id] ?? q.category_id}</span>
        <span className="dots" title={`Difficulty ${q.difficulty} of 5`}>
          {dots}
        </span>
        {q.region_tag ? <span className="chip">{q.region_tag}</span> : null}
        {q.valid_until ? <span className="chip">until {q.valid_until}</span> : null}
        {q.open_reports > 0 ? <span className="chip warn">{q.open_reports} reports</span> : null}
        <span className={`pill p-${q.status}`}>{STATUS_LABEL[q.status]}</span>
      </div>
      <h3 className="qcard-text">
        <Link href={`/questions/${q.id}`}>{q.text}</Link>
      </h3>
      <ul className="qcard-opts">
        {q.type === 'closest_number' ? (
          <>
            <li className="right">
              <span className="k">Answer</span>
              <span>{q.numeric_answer ?? '—'}</span>
            </li>
            <li>
              <span className="k">How</span>
              <span>Players type a number; the closest wins</span>
            </li>
          </>
        ) : (
          <>
            {right !== null ? (
              <li className="right">
                <span className="k">Right</span>
                <span>{right}</span>
              </li>
            ) : null}
            {wrong.map((w, i) => (
              <li key={i}>
                <span className="k">Wrong</span>
                <span>{w}</span>
              </li>
            ))}
          </>
        )}
      </ul>
      {q.fact ? (
        <p className="qcard-fact">
          <b>Did you know?</b> {q.fact}
        </p>
      ) : null}
      <div className="qcard-foot">
        {q.source_url ? (
          <a href={q.source_url} target="_blank" rel="noopener noreferrer">
            Source
          </a>
        ) : (
          <span className="muted">No source yet</span>
        )}
        <span className="muted">
          {q.plays > 0
            ? `${q.plays.toLocaleString('en-NG')} plays · ${percent(q.correct_rate)} right`
            : 'Not played yet'}
          {q.author ? ` · by ${q.author}` : ''}
        </span>
      </div>
      {noting ? (
        <label className="qcard-note">
          What needs fixing?
          <textarea
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            data-testid={`note-${q.id}`}
          />
        </label>
      ) : null}
      <div className="qcard-actions">
        {actions.map((action) => (
          <button
            key={action}
            type="button"
            className={
              DANGER.includes(action)
                ? 'danger'
                : action === 'approve' || action === 'publish'
                  ? 'primary'
                  : ''
            }
            disabled={pending}
            onClick={() => run(action)}
            data-testid={`card-${action}-${q.id}`}
          >
            {action === 'send_back' && noting ? 'Send back with this note' : ACTION_LABEL[action]}
          </button>
        ))}
        <Link className="button" href={`/questions/${q.id}`}>
          Edit or see history
        </Link>
      </div>
      {state.message ? <p className={state.error ? 'error' : 'ok'}>{state.message}</p> : null}
    </article>
  );
}
