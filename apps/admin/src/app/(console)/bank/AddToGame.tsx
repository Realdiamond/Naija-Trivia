'use client';
/**
 * "Add N approved to the game", for editors: everything decided since the last time goes in at
 * once. It puts questions in front of players, so it asks first; what was left out stays on its
 * card with the reason.
 */
import { useState, useTransition } from 'react';
import { useToast } from '../../../lib/toast';
import { sendBank, type BankResult } from './actions';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function AddToGame({ add, change }: { add: number; change: number }) {
  const [state, setState] = useState<BankResult>({ message: null, error: false });
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const total = add + change;
  const label = add > 0 ? `Add ${add} approved to the game` : `Apply ${plural(change, 'change')} to the game`;

  const go = () =>
    start(async () => {
      const result = await sendBank();
      setConfirming(false);
      if (result.error) setState(result);
      else {
        setState({ message: null, error: false });
        toast({ text: result.message ?? 'Done.' });
      }
    });

  return (
    <div className="bank-send card" data-testid="bank-send">
      <p>
        {add > 0 ? <b>{plural(add, 'approved question')} ready to go into the game.</b> : null}
        {add > 0 && change > 0 ? ' ' : null}
        {change > 0 ? (
          <span>
            {plural(change, 'decision')} on questions already in the game to apply (edits, “needs fix”
            suspends, “reject” retires).
          </span>
        ) : null}
      </p>
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={pending || total === 0 || confirming}
          onClick={() => setConfirming(true)}
          data-testid="bank-send-open"
        >
          {label}
        </button>
        {state.message ? <span className={state.error ? 'error' : 'ok'}>{state.message}</span> : null}
      </div>
      {confirming ? (
        <div className="confirm" role="alertdialog" aria-label={label}>
          <p>
            {add > 0 ? `${plural(add, 'new question')} will be live for players straight away. ` : ''}
            {change > 0 ? `${plural(change, 'question')} already in the game will change. ` : ''}
            Each one is checked against the Question Bible first; any that fail stay here with the reason.
          </p>
          <div className="row">
            <button
              type="button"
              className="primary"
              disabled={pending}
              onClick={go}
              data-testid="bank-send-confirm"
            >
              {pending ? 'Adding…' : 'Yes, add them'}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={pending}>
              Not now
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
