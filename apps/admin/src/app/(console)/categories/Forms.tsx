'use client';
/** The Categories page's forms: switch on or off, change the look, add one. */
import { useActionState } from 'react';
import type { AdminCategory } from '@sheyyousabi/shared-types';
import { addCategory, changeCategory, type FormState } from './actions';

const initial: FormState = { done: null, error: null };

function Result({ state }: { state: FormState }) {
  if (state.error) return <p className="error">{state.error}</p>;
  if (state.done) return <p className="ok">{state.done}</p>;
  return null;
}

export function SwitchForm({ category, minLive }: { category: AdminCategory; minLive: number }) {
  const [state, action, pending] = useActionState(changeCategory.bind(null, category.id), initial);
  const turningOn = !category.active;
  const tooFew = turningOn && category.live_questions < minLive;
  return (
    <form action={action} className="inline" data-testid={`switch-${category.id}`}>
      <input type="hidden" name="switch" value={turningOn ? 'on' : 'off'} />
      <label>
        Reason
        <input name="reason" required minLength={3} maxLength={500} data-testid={`reason-${category.id}`} />
      </label>
      <button type="submit" disabled={pending || tooFew} data-testid={`toggle-${category.id}`}>
        {turningOn ? 'Switch on' : 'Switch off'}
      </button>
      {tooFew ? <span className="muted small">Needs {minLive} live questions first.</span> : null}
      <Result state={state} />
    </form>
  );
}

export function EditForm({ category }: { category: AdminCategory }) {
  const [state, action, pending] = useActionState(changeCategory.bind(null, category.id), initial);
  return (
    <details>
      <summary data-testid={`edit-${category.id}`}>Change name, emoji or colour</summary>
      <form action={action} className="stack">
        <label>
          Name (English)
          <input name="name_en" defaultValue={category.name_en} required minLength={2} maxLength={30} />
        </label>
        <label>
          Name (Pidgin)
          <input name="name_pcm" defaultValue={category.name_pcm ?? ''} maxLength={30} />
        </label>
        <label>
          Emoji
          <input name="emoji" defaultValue={category.emoji ?? ''} required maxLength={8} />
        </label>
        <label>
          Colour
          <input name="color_hex" type="color" defaultValue={category.color_hex ?? '#5A6660'} />
        </label>
        <label>
          Reason
          <input name="reason" required minLength={3} maxLength={500} />
        </label>
        <button type="submit" disabled={pending}>
          Save
        </button>
        <Result state={state} />
      </form>
    </details>
  );
}

export function AddForm() {
  const [state, action, pending] = useActionState(addCategory, initial);
  return (
    <form action={action} className="stack" data-testid="add-category">
      <label>
        Id (short, lowercase, never changes)
        <input
          name="id"
          required
          pattern="[a-z][a-z0-9_]{1,23}"
          placeholder="e.g. campus"
          data-testid="category-id"
        />
      </label>
      <label>
        Name (English)
        <input
          name="name_en"
          required
          minLength={2}
          maxLength={30}
          placeholder="e.g. Campus Life"
          data-testid="category-name"
        />
      </label>
      <label>
        Name (Pidgin, optional)
        <input name="name_pcm" maxLength={30} />
      </label>
      <label>
        Emoji
        <input name="emoji" required maxLength={8} placeholder="🎓" data-testid="category-emoji" />
      </label>
      <label>
        Colour
        <input name="color_hex" type="color" defaultValue="#2E86C1" data-testid="category-colour" />
      </label>
      <label>
        Reason
        <input name="reason" required minLength={3} maxLength={500} data-testid="category-reason" />
      </label>
      <button type="submit" disabled={pending} data-testid="category-add">
        Add category
      </button>
      <Result state={state} />
    </form>
  );
}
