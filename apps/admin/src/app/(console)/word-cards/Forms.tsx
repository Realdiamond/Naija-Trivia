'use client';
/** The Word cards page's forms: add a card, change one, switch one off or back on. */
import { useActionState } from 'react';
import type { AdminWordCard } from '@sheyyousabi/shared-types';
import type { CategoryChoice } from '../../../lib/categories';
import { addWordCard, changeWordCard, type FormState } from './actions';

const initial: FormState = { done: null, error: null };

function Result({ state }: { state: FormState }) {
  if (state.error) return <p className="error">{state.error}</p>;
  if (state.done) return <p className="ok">{state.done}</p>;
  return null;
}

function BannedInputs({ values }: { values?: string[] }) {
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      {[1, 2, 3].map((n) => (
        <label key={n} style={{ flex: '1 1 140px' }}>
          Don&apos;t say {n}
          <input name={`banned${n}`} required maxLength={40} defaultValue={values?.[n - 1] ?? ''} />
        </label>
      ))}
    </div>
  );
}

export function AddForm({ categories, category }: { categories: CategoryChoice[]; category: string }) {
  const [state, action, pending] = useActionState(addWordCard, initial);
  return (
    <form action={action} className="stack" data-testid="add-word-card">
      <label>
        Category
        <select name="category_id" defaultValue={category}>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.active ? '' : ' (off)'}
            </option>
          ))}
        </select>
      </label>
      <label>
        Word or name
        <input name="word" required maxLength={40} placeholder="e.g. Danfo" data-testid="word-card-word" />
      </label>
      <BannedInputs />
      <button type="submit" className="primary" disabled={pending} data-testid="word-card-add">
        Add card
      </button>
      <Result state={state} />
    </form>
  );
}

export function SwitchForm({ card }: { card: AdminWordCard }) {
  const [state, action, pending] = useActionState(changeWordCard.bind(null, card.id), initial);
  const live = card.status === 'live';
  return (
    <form action={action} className="inline">
      <input type="hidden" name="status" value={live ? 'off' : 'live'} />
      <button type="submit" disabled={pending} data-testid={`switch-${card.id}`}>
        {live ? 'Switch off' : 'Switch on'}
      </button>
      <Result state={state} />
    </form>
  );
}

export function EditForm({ card }: { card: AdminWordCard }) {
  const [state, action, pending] = useActionState(changeWordCard.bind(null, card.id), initial);
  return (
    <details>
      <summary data-testid={`edit-${card.id}`}>Change</summary>
      <form action={action} className="stack">
        <label>
          Word or name
          <input name="word" required maxLength={40} defaultValue={card.word} />
        </label>
        <BannedInputs values={card.banned} />
        <button type="submit" disabled={pending}>
          Save
        </button>
        <Result state={state} />
      </form>
    </details>
  );
}
