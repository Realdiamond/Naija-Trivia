'use client';
/**
 * The question editor (doc 04 §2): the Question Bible's limits as live counters, the right answer
 * marked beside its option. Saving checks everything again on the server.
 */
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import type { AdminQuestionInput } from '@sheyyousabi/shared-types';
import { CATEGORY_NAME, DIFFICULTY_LABEL } from '../../../lib/content';
import { saveQuestion, type FormState } from './actions';
import { guardLeaving, setUnsaved } from './unsaved';

const LIMITS = { text: 120, option: 30, fact: 160 };
const REGIONS = ['ALL', 'SW', 'SE', 'SS', 'N', 'NC'] as const;
const LETTERS = ['A', 'B', 'C', 'D'] as const;

const EMPTY: AdminQuestionInput = {
  category_id: 'slang',
  subcategory: null,
  type: 'mcq4',
  text: '',
  options: ['', '', '', ''],
  correct_index: 0,
  numeric_answer: null,
  fact: null,
  difficulty: 2,
  family_safe: true,
  region_tag: 'ALL',
  valid_until: null,
  source_url: null,
  trending: false,
};

/** Every field the form sends, held here so a refused save never resets what was typed. */
interface Values {
  category_id: string;
  difficulty: string;
  numeric: string;
  correct: number;
  source_url: string;
  region_tag: string;
  subcategory: string;
  valid_until: string;
  family_safe: boolean;
  trending: boolean;
}

function valuesFrom(q: AdminQuestionInput): Values {
  return {
    category_id: q.category_id,
    difficulty: String(q.difficulty),
    numeric: q.numeric_answer === null ? '' : String(q.numeric_answer),
    correct: q.correct_index ?? 0,
    source_url: q.source_url ?? '',
    region_tag: q.region_tag ?? '',
    subcategory: q.subcategory ?? '',
    valid_until: q.valid_until ?? '',
    family_safe: q.family_safe,
    trending: q.trending,
  };
}

function Count({ value, limit }: { value: string; limit: number }) {
  return (
    <span className={value.length > limit ? 'count over' : 'count'}>
      {value.length} / {limit}
    </span>
  );
}

export function QuestionForm({ id, initial }: { id?: string; initial?: AdminQuestionInput }) {
  const start = initial ?? EMPTY;
  const [state, action, pending] = useActionState<FormState, FormData>(saveQuestion, {
    message: null,
    error: false,
  });
  const [type, setType] = useState(start.type);
  const [questionText, setQuestionText] = useState(start.text);
  const [fact, setFact] = useState(start.fact ?? '');
  const [options, setOptions] = useState<string[]>(() => {
    const filled = [...start.options];
    while (filled.length < 4) filled.push('');
    return filled;
  });
  // Every field is held in state, and the form is sent from onSubmit rather than as its action:
  // React resets an action form after every save, even a refused one, which put a new
  // question's category and right answer back to the first choice.
  const [values, setValues] = useState<Values>(() => valuesFrom(start));
  const set = <K extends keyof Values>(key: K, value: Values[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  const shown = type === 'mcq4' ? 4 : type === 'true_false' ? 2 : 0;

  // Changes not saved yet: the workflow buttons wait for a save (they act on the saved version),
  // and leaving the page asks first.
  const key = id ?? 'new';
  const snapshot = JSON.stringify([type, questionText, fact, options, values]);
  const [baseline, setBaseline] = useState(snapshot);
  const submitted = useRef(snapshot);
  const changed = snapshot !== baseline;
  useEffect(() => {
    if (state.message && !state.error) setBaseline(submitted.current);
  }, [state]);
  useEffect(() => setUnsaved(key, changed), [key, changed]);
  useEffect(() => () => setUnsaved(key, false), [key]);
  useEffect(
    () => guardLeaving(changed, 'Your changes to this question are not saved. Leave without saving?'),
    [changed],
  );

  const changeType = (next: AdminQuestionInput['type']) => {
    setType(next);
    if (next === 'true_false' && !options[0] && !options[1]) setOptions(['True', 'False', '', '']);
    if (next === 'true_false' && values.correct > 1) set('correct', 0);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        submitted.current = snapshot;
        startTransition(() => action(data));
      }}
      className="card stack"
      data-testid="question-form"
    >
      {id ? <input type="hidden" name="id" value={id} /> : null}
      {/* One field under another, top to bottom, on every screen (UX audit L45). */}
      <label>
        Category
        <select
          name="category_id"
          value={values.category_id}
          onChange={(e) => set('category_id', e.target.value)}
          data-testid="field-category"
        >
          {Object.entries(CATEGORY_NAME).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Type
        <select
          name="type"
          value={type}
          onChange={(e) => changeType(e.target.value as AdminQuestionInput['type'])}
        >
          <option value="mcq4">Four options</option>
          <option value="true_false">True or false</option>
          <option value="closest_number">Closest number (duel tie-break)</option>
        </select>
      </label>
      <label>
        Difficulty
        <select
          name="difficulty"
          value={values.difficulty}
          onChange={(e) => set('difficulty', e.target.value)}
        >
          {[1, 2, 3, 4, 5].map((d) => (
            <option key={d} value={d}>
              {DIFFICULTY_LABEL[d]}
            </option>
          ))}
        </select>
      </label>

      <label>
        Question
        <textarea
          name="text"
          rows={2}
          required
          value={questionText}
          onChange={(e) => setQuestionText(e.target.value)}
          data-testid="field-text"
        />
        <Count value={questionText} limit={LIMITS.text} />
      </label>

      {type === 'closest_number' ? (
        <label>
          The number that answers it
          <input
            name="numeric"
            type="number"
            step="any"
            required
            value={values.numeric}
            onChange={(e) => set('numeric', e.target.value)}
          />
        </label>
      ) : (
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small muted" style={{ marginBottom: 8 }}>
            Options: mark the right one. The game shuffles them for each player.
          </legend>
          {options.slice(0, shown).map((value, i) => (
            <div className="option" key={i}>
              {/* A 44 px box with the word, so it's easy to hit on a phone. */}
              <label className="pick">
                <input
                  type="radio"
                  name="correct"
                  value={i}
                  checked={values.correct === i}
                  onChange={() => set('correct', i)}
                  aria-label={`Option ${LETTERS[i]} is right`}
                  data-testid={`field-correct${i}`}
                />
                Right
              </label>
              <label style={{ fontWeight: 600 }}>
                {/* A visible name for each box, not only a hidden one (UX audit L45). */}
                Option {LETTERS[i]}
                <input
                  name={`option${i}`}
                  value={value}
                  required
                  // The visible name only: the label also holds the letter count.
                  aria-label={`Option ${LETTERS[i]}`}
                  onChange={(e) => setOptions(options.map((o, j) => (j === i ? e.target.value : o)))}
                  data-testid={`field-option${i}`}
                />
                <Count value={value} limit={LIMITS.option} />
              </label>
            </div>
          ))}
        </fieldset>
      )}

      <label>
        &quot;Did you know?&quot; fact
        <textarea name="fact" rows={2} value={fact} onChange={(e) => setFact(e.target.value)} />
        <Count value={fact} limit={LIMITS.fact} />
      </label>

      <label>
        Source link (the page that confirms the fact)
        <input
          name="source_url"
          type="url"
          value={values.source_url}
          onChange={(e) => set('source_url', e.target.value)}
          placeholder="https://…"
          data-testid="field-source"
        />
      </label>

      <label>
        Region
        <select
          name="region_tag"
          value={values.region_tag}
          onChange={(e) => set('region_tag', e.target.value)}
        >
          <option value="">Not set</option>
          {REGIONS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </label>
      <label>
        Subcategory (optional)
        <input
          name="subcategory"
          value={values.subcategory}
          onChange={(e) => set('subcategory', e.target.value)}
          maxLength={40}
        />
      </label>
      <label>
        Valid until (for facts that change)
        <input
          name="valid_until"
          type="date"
          value={values.valid_until}
          onChange={(e) => set('valid_until', e.target.value)}
        />
      </label>

      <label className="check">
        <input
          type="checkbox"
          name="family_safe"
          checked={values.family_safe}
          onChange={(e) => set('family_safe', e.target.checked)}
        />{' '}
        Family-safe (13–17s can get it)
      </label>
      <label className="check">
        <input
          type="checkbox"
          name="trending"
          checked={values.trending}
          onChange={(e) => set('trending', e.target.checked)}
          data-testid="trending"
        />{' '}
        Trending: it leaves the game 90 days after it goes live, unless an editor renews it
      </label>

      <div className="row">
        <button className="primary" type="submit" disabled={pending} data-testid="save-question">
          {id ? 'Save changes' : 'Save draft'}
        </button>
        {state.message ? <span className={state.error ? 'error' : 'ok'}>{state.message}</span> : null}
      </div>
    </form>
  );
}
