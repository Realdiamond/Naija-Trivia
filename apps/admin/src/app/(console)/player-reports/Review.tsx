'use client';
/** Close all of a player's open reports, with a note: nothing in it, or acted on. */
import { useActionState } from 'react';
import { reviewReports, type ReviewState } from './actions';

export function Review({ userId }: { userId: string }) {
  const [state, action, pending] = useActionState<ReviewState, FormData>(reviewReports.bind(null, userId), {
    error: null,
  });
  return (
    <form action={action} className="inline" data-testid={`review-${userId}`}>
      <label>
        Note
        <input name="note" required minLength={3} maxLength={500} data-testid={`note-${userId}`} />
      </label>
      <button
        type="submit"
        name="decision"
        value="dismissed"
        disabled={pending}
        data-testid={`dismiss-${userId}`}
      >
        Nothing in it
      </button>
      <button
        type="submit"
        name="decision"
        value="actioned"
        disabled={pending}
        data-testid={`actioned-${userId}`}
      >
        Acted on
      </button>
      {state.error ? <span className="error">{state.error}</span> : null}
    </form>
  );
}
