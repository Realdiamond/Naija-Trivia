'use client';
/**
 * Close a question's open reports. What was found (nothing wrong, or fixed after editing) is one
 * choice and one main button, which says when it also puts a suspended question back in the game;
 * retiring sits apart and asks first.
 */
import { useState, useTransition } from 'react';
import { resolveReports, type FormState } from '../questions/actions';

export function ResolveReports({ id, suspended }: { id: string; suspended: boolean }) {
  const [note, setNote] = useState('');
  const [found, setFound] = useState<'rejected' | 'fixed'>('rejected');
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<FormState>({ message: null, error: false });
  const [pending, start] = useTransition();
  const run = (resolution: 'fixed' | 'rejected' | 'retired') =>
    start(async () => {
      setConfirming(false);
      setState(await resolveReports(id, resolution, note));
    });
  return (
    <div className="stack">
      <fieldset className="choices">
        <legend>What did you find?</legend>
        <label>
          <input
            type="radio"
            name={`found-${id}`}
            checked={found === 'rejected'}
            onChange={() => setFound('rejected')}
          />
          Nothing wrong with it
        </label>
        <label>
          <input
            type="radio"
            name={`found-${id}`}
            checked={found === 'fixed'}
            onChange={() => setFound('fixed')}
          />
          It was wrong, and I fixed it
        </label>
      </fieldset>
      <label>
        Note for the history (optional)
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={pending}
          onClick={() => run(found)}
          data-testid={`keep-${id}`}
        >
          {suspended ? 'Close the reports and put it back in the game' : 'Close the reports'}
        </button>
      </div>
      <div className="out-of-game">
        <div className="row">
          <button
            type="button"
            className="danger"
            disabled={pending || confirming}
            onClick={() => setConfirming(true)}
            data-testid={`retire-${id}`}
          >
            Retire it
          </button>
        </div>
        {confirming ? (
          <div className="confirm" role="alertdialog" aria-label="Retire this question?">
            <p>Retire it? It leaves the game for good; using it again means a new review.</p>
            <div className="row">
              <button type="button" className="danger" disabled={pending} onClick={() => run('retired')}>
                Retire it
              </button>
              <button type="button" onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </div>
          </div>
        ) : null}
      </div>
      {state.message ? <p className={state.error ? 'error' : 'ok'}>{state.message}</p> : null}
    </div>
  );
}
