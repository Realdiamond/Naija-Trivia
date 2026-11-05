'use client';
import { useActionState, useTransition, useState } from 'react';
import { AdminRole, PRIVILEGED_ROLES } from '@sheyyousabi/shared-types';
import { ROLE_INFO } from '../../../lib/roles';
import { addStaff, approveRole, grantRole, revokeRole, type StaffState } from './actions';

const initial: StaffState = { message: null, error: false };

function Message({ state }: { state: StaffState }) {
  if (!state.message) return null;
  return <p className={state.error ? 'error' : 'ok'}>{state.message}</p>;
}

export function AddStaffForm() {
  const [state, action, pending] = useActionState(addStaff, initial);
  return (
    <form action={action} className="inline">
      <label>
        Google account email
        <input name="email" type="email" required />
      </label>
      <label>
        Name
        <input name="name" required maxLength={100} />
      </label>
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
  const [state, action, pending] = useActionState(grantRole, initial);
  const [role, setRole] = useState('');
  const choices = AdminRole.options.filter((r) => !has.includes(r));
  return (
    <details className="grant">
      <summary>+ Give another role</summary>
      <form action={action} className="stack grant-form">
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

export function GrantActions({ id, role, canApprove }: { id: string; role: string; canApprove: boolean }) {
  const [state, setState] = useState<StaffState>(initial);
  const [pending, start] = useTransition();
  const act = (work: () => Promise<StaffState>) => start(async () => setState(await work()));
  return (
    <span className="row">
      {canApprove ? (
        <button type="button" disabled={pending} onClick={() => act(() => approveRole(id, role))}>
          Approve
        </button>
      ) : null}
      <button
        type="button"
        className="danger"
        disabled={pending}
        onClick={() => act(() => revokeRole(id, role))}
      >
        Remove
      </button>
      <Message state={state} />
    </span>
  );
}
