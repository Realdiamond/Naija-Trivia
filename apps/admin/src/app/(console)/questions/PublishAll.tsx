'use client';
/**
 * On the Approved tab: publish every approved question on this page in one go. It puts up to 50
 * questions in front of players at once, so it asks first, and the result shows in the notice.
 */
import { useState, useTransition } from 'react';
import { useToast } from '../../../lib/toast';
import { publishMany, type FormState } from './actions';

export function PublishAll({ ids }: { ids: string[] }) {
  const [state, setState] = useState<FormState>({ message: null, error: false });
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const publish = () =>
    start(async () => {
      const result = await publishMany(ids);
      setConfirming(false);
      if (result.error) setState(result);
      else toast({ text: result.message ?? 'Published.' });
    });
  return (
    <div className="stack">
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={pending || ids.length === 0 || confirming}
          onClick={() => setConfirming(true)}
          data-testid="publish-all"
        >
          Publish all {ids.length} on this page
        </button>
        {state.message ? <span className={state.error ? 'error' : 'ok'}>{state.message}</span> : null}
      </div>
      {confirming ? (
        <div className="confirm" role="alertdialog" aria-label={`Publish ${ids.length} questions?`}>
          <p>
            Publish {ids.length} {ids.length === 1 ? 'question' : 'questions'} to players now? Each one can be
            suspended later, one at a time.
          </p>
          <div className="row">
            <button
              type="button"
              className="primary"
              disabled={pending}
              onClick={publish}
              data-testid="publish-all-confirm"
            >
              Publish {ids.length}
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Not now
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
