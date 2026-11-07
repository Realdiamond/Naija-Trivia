'use client';
import { useTransition, useState } from 'react';
import { useForm } from '../../../lib/useForm';
import { AdminRole, PRIVILEGED_ROLES } from '@sheyyousabi/shared-types';
import { nameOf, type CategoryChoice } from '../../../lib/categoryNames';
import { ROLE_INFO } from '../../../lib/roles';
import { useToast } from '../../../lib/toast';
import { addStaff, approveRole, grantRole, revokeRole, setCategories, type StaffState } from './actions';

const initial: StaffState = { message: null, error: false };

function Message({ state }: { state: StaffState }) {
  if (!state.message) return null;
  return <p className={state.error ? 'error' : 'ok'}>{state.message}</p>;
}

/**
 * Which question categories someone works on: all of them, or only the ones ticked. It limits the
 * Questions and Question bank pages, the import and the reports; their other work doesn't change.
 */
function CategoryPicker({
  current,
  testid,
  categories,
}: {
  current: string[] | null;
  testid: string;
  categories: CategoryChoice[];
}) {
  const [some, setSome] = useState(current !== null);
  return (
    <fieldset className="cat-picker" data-testid={testid}>
      <legend>Question categories they work on</legend>
      <div className="cat-picker-mode">
        <label className="pick">
          <input
            type="radio"
            name="categories_mode"
            value="all"
            checked={!some}
            onChange={() => setSome(false)}
          />
          All categories
        </label>
        <label className="pick">
          <input
            type="radio"
            name="categories_mode"
            value="some"
            checked={some}
            onChange={() => setSome(true)}
            data-testid={`${testid}-some`}
          />
          Only some
        </label>
      </div>
      {some ? (
        <div className="cat-picker-list">
          {categories.map((c) => (
            <label key={c.id} className="pick">
              <input
                type="checkbox"
                name="category"
                value={c.id}
                defaultChecked={current?.includes(c.id) ?? false}
                data-testid={`${testid}-${c.id}`}
              />
              {c.name}
            </label>
          ))}
        </div>
      ) : null}
    </fieldset>
  );
}

/** "Works on: Sport, Music", with the picker folded under "Change". */
export function CategoriesForm({
  id,
  current,
  categories,
}: {
  id: string;
  current: string[] | null;
  categories: CategoryChoice[];
}) {
  const { state, pending, form } = useForm(setCategories, initial);
  return (
    <div className="stack">
      <h3 className="small-heading">Question categories</h3>
      <p className="small" data-testid={`categories-${id}`}>
        {current ? current.map((c) => nameOf(categories, c)).join(', ') : 'All categories'}
      </p>
      <details className="grant">
        <summary data-testid={`categories-change-${id}`}>Change categories</summary>
        <form {...form} className="stack grant-form">
          <input type="hidden" name="id" value={id} />
          <CategoryPicker current={current} testid={`cat-${id}`} categories={categories} />
          <div className="row">
            <button
              className="primary"
              type="submit"
              disabled={pending}
              data-testid={`categories-save-${id}`}
            >
              Save categories
            </button>
          </div>
          <Message state={state} />
        </form>
      </details>
    </div>
  );
}

export function AddStaffForm({ categories }: { categories: CategoryChoice[] }) {
  const { state, pending, form } = useForm(addStaff, initial);
  return (
    <form {...form} className="inline">
      <label>
        Google account email
        <input name="email" type="email" required />
      </label>
      <label>
        Name
        <input name="name" required maxLength={100} />
      </label>
      <CategoryPicker current={null} testid="add-categories" categories={categories} />
      <button className="primary" type="submit" disabled={pending}>
        Add to staff
      </button>
      <Message state={state} />
    </form>
  );
}

/**
 * Giving someone another role, folded away under a button so it is never mistaken for the roles
 * they already have. The role list starts empty, and each choice says what it can do.
 */
export function GrantRoleForm({ id, has }: { id: string; has: string[] }) {
  const { state, pending, form } = useForm(grantRole, initial);
  const [role, setRole] = useState('');
  const choices = AdminRole.options.filter((r) => !has.includes(r));
  return (
    <details className="grant">
      <summary>+ Give another role</summary>
      <form {...form} className="stack grant-form">
        <input type="hidden" name="id" value={id} />
        <label>
          Role to give
          <select name="role" required value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="" disabled>
              Choose a role…
            </option>
            {choices.map((r) => (
              <option key={r} value={r}>
                {ROLE_INFO[r].name}
                {PRIVILEGED_ROLES.includes(r) ? ' (needs a second owner)' : ''}
              </option>
            ))}
          </select>
        </label>
        {role ? <p className="muted small">{ROLE_INFO[role as AdminRole].does}.</p> : null}
        <label>
          Reason
          <input
            name="reason"
            required
            minLength={5}
            maxLength={500}
            placeholder="Why they need it, e.g. helps check questions"
          />
        </label>
        <label>
          Ends (optional)
          <input name="expires" type="date" />
        </label>
        <div className="row">
          <button className="primary" type="submit" disabled={pending || !role}>
            Give this role
          </button>
        </div>
        <Message state={state} />
      </form>
    </details>
  );
}

/**
 * Approve (a second owner) and Remove for one role. Removing takes effect at once and the row
 * goes with it, so it asks first, naming the person and the role, and the result shows in the
 * notice at the bottom rather than in the row.
 */
export function GrantActions({
  id,
  name,
  role,
  roleName,
  privileged,
  canApprove,
}: {
  id: string;
  name: string;
  role: string;
  roleName: string;
  privileged: boolean;
  canApprove: boolean;
}) {
  const [state, setState] = useState<StaffState>(initial);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const act = (work: () => Promise<StaffState>, done: string) =>
    start(async () => {
      const result = await work();
      setConfirming(false);
      if (result.error) setState(result);
      else toast({ text: done });
    });
  return (
    <div className="stack">
      <span className="row">
        {canApprove ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => act(() => approveRole(id, role), `${roleName} approved for ${name}.`)}
          >
            Approve
          </button>
        ) : null}
        <button
          type="button"
          className="danger"
          disabled={pending || confirming}
          onClick={() => setConfirming(true)}
          data-testid={`remove-${role}`}
        >
          Remove
        </button>
      </span>
      {confirming ? (
        <div className="confirm" role="alertdialog" aria-label={`Take ${roleName} away from ${name}?`}>
          <p>
            Take <strong>{roleName}</strong> away from <strong>{name}</strong>? They lose what it lets them do
            at once.
            {privileged ? ' Giving it back needs a second owner.' : ''}
          </p>
          <div className="row">
            <button
              type="button"
              className="danger"
              disabled={pending}
              onClick={() => act(() => revokeRole(id, role), `${roleName} taken away from ${name}.`)}
              data-testid={`remove-${role}-confirm`}
            >
              Take it away
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : null}
      <Message state={state} />
    </div>
  );
}
