'use client';
/** On the Approved tab: publish every approved question on this page in one go. */
import { useState, useTransition } from 'react';
import { publishMany, type FormState } from './actions';

export function PublishAll({ ids }: { ids: string[] }) {
  const [state, setState] = useState<FormState>({ message: null, error: false });
  const [pending, start] = useTransition();
  return (
    <div className="row">
      <button
        type="button"
        className="primary"
        disabled={pending || ids.length === 0}
        onClick={() => start(async () => setState(await publishMany(ids)))}
        data-testid="publish-all"
      >
        Publish all {ids.length} on this page
      </button>
      {state.message ? <span className={state.error ? 'error' : 'ok'}>{state.message}</span> : null}
    </div>
  );
}
