'use client';
/**
 * The workflow buttons this staff member may use now, with an optional note (required to send
 * back). Suspend and Retire sit in their own row, away from Approve and Publish: a suspension can
 * be undone straight away, and Retire asks first because using the question again means a new
 * review.
 */
import { useState, useTransition } from 'react';
import type { QuestionAction } from '@sheyyousabi/shared-types';
import { ACTION_LABEL, DONE_LABEL, leadAction } from '../../../lib/content';
import { moveQuestion, type FormState } from './actions';
import { useUnsaved } from './unsaved';

const OUT: readonly QuestionAction[] = ['suspend', 'retire'];

export function QuestionActions({ id, actions }: { id: string; actions: QuestionAction[] }) {
  const [note, setNote] = useState('');
  const [state, setState] = useState<FormState>({ message: null, error: false });
  const [confirming, setConfirming] = useState(false);
  const [undoable, setUndoable] = useState(false);
  const [pending, start] = useTransition();
  // They act on the saved version, so they wait while the editor has changes not saved yet.
  const unsaved = useUnsaved(id);
  if (actions.length === 0 && !undoable) {
    return <p className="muted small">Nothing for you to do on this question now.</p>;
  }
  const main = actions.filter((a) => !OUT.includes(a));
  const out = actions.filter((a) => OUT.includes(a));
  const lead = leadAction(main);

  const run = (action: QuestionAction) => {
    if (action === 'send_back' && !note.trim()) {
      setState({ message: 'Write a note saying what needs fixing.', error: true });
      return;
    }
    if (action === 'retire' && !confirming) {
      setConfirming(true);
      return;
    }
    start(async () => {
      const result = await moveQuestion(id, action, note);
      setConfirming(false);
      if (result.error) {
        setState(result);
        return;
      }
      setState({ message: `${DONE_LABEL[action]}.`, error: false });
      setNote('');
      setUndoable(action === 'suspend');
    });
  };

  const undo = () =>
    start(async () => {
      const result = await moveQuestion(id, 'restore', '');
      setUndoable(false);
      setState(result.error ? result : { message: `${DONE_LABEL.restore}.`, error: false });
    });

  return (
    <div className="stack">
      {actions.length > 0 ? (
        <label>
          Note (optional; needed to send back)
          <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      ) : null}
      {unsaved && actions.length > 0 ? (
        <p className="warn-note" data-testid="unsaved-note">
          Save your changes first: these buttons use the last saved version.
        </p>
      ) : null}
      {main.length > 0 ? (
        <div className="row">
          {main.map((action) => (
            <button
              key={action}
              type="button"
              className={action === 'send_back' ? 'danger' : action === lead ? 'primary' : undefined}
              disabled={pending || unsaved}
              onClick={() => run(action)}
              data-testid={`action-${action}`}
            >
              {ACTION_LABEL[action]}
            </button>
          ))}
        </div>
      ) : null}
      {out.length > 0 ? (
        <div className="out-of-game">
          <p className="small muted">Take it out of the game</p>
          <div className="row">
            {out.map((action) => (
              <button
                key={action}
                type="button"
                className="danger"
                disabled={pending || unsaved}
                onClick={() => run(action)}
                data-testid={`action-${action}`}
              >
                {ACTION_LABEL[action]}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {confirming ? (
        <div className="confirm" role="alertdialog" aria-label="Retire this question?">
          <p>
            Retire this question? It leaves the game for good; to use it again it has to go through review
            again.
          </p>
          <div className="row">
            <button
              type="button"
              className="danger"
              disabled={pending}
              onClick={() => run('retire')}
              data-testid="action-retire-confirm"
            >
              Retire it
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : null}
      {state.message ? (
        <p className={state.error ? 'error' : 'ok'} role="status">
          {state.message}{' '}
          {undoable ? (
            <button
              type="button"
              className="link"
              disabled={pending}
              onClick={undo}
              data-testid="action-undo"
            >
              Undo
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
