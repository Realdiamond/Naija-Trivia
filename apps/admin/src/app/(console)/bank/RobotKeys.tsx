'use client';
/**
 * The question robot's key (the owner's ask of 7 Nov 2026), for owners: make one, see it once to
 * put in the robot's environment, and revoke it. The key opens the robot's bank routes only: it
 * reads the bank's questions and adds drafts to check, nothing else.
 */
import { useActionState, useState } from 'react';
import type { AdminRobotKey } from '@sheyyousabi/shared-types';
import { watDateTime } from '../../../lib/format';
import { createRobotKey, revokeRobotKey, type RobotKeyState } from './robotActions';

const IDLE: RobotKeyState = { error: null, created: null, done: null };

export function RobotKeys({ keys, dailyLimit }: { keys: AdminRobotKey[]; dailyLimit: number }) {
  const [made, create, creating] = useActionState(createRobotKey, IDLE);
  const [copied, setCopied] = useState(false);
  const live = keys.filter((k) => !k.revoked_at);
  return (
    <section className="card stack" data-testid="robot-keys">
      <h2>🤖 Question robot</h2>
      <p className="muted small">
        Each day the robot researches questions for every category and adds them here, marked 🤖, to check
        like any other. Its key can only read the bank&apos;s questions and add new ones (at most {dailyLimit}{' '}
        a day): it can&apos;t approve, publish, change or delete anything, and opens nothing else.
      </p>
      {keys.length === 0 ? <p className="small">No key yet: the robot can&apos;t add anything.</p> : null}
      {keys.map((k) => (
        <article key={k.id} className="flag" data-testid={`robot-key-${k.id}`}>
          <div className="row spread">
            <div>
              <h3>
                {k.name} <span className="mono muted small">{k.prefix}…</span>
              </h3>
              <p className="muted small">
                Made by {k.created_by}, {watDateTime(k.created_at)} ·{' '}
                {k.last_used_at ? `last used ${watDateTime(k.last_used_at)}` : 'not used yet'} · added{' '}
                {k.added_today} today, {k.added_total} in all
              </p>
            </div>
            <span className={k.revoked_at ? 'badge off' : 'badge'}>
              {k.revoked_at ? `Revoked ${watDateTime(k.revoked_at)}` : 'Working'}
            </span>
          </div>
          {k.revoked_at ? null : <RevokeForm id={k.id} name={k.name} />}
        </article>
      ))}
      {made.created ? (
        <div className="stack robot-new-key" role="status" data-testid="robot-key-new">
          <b>Copy the key now: it is shown only this once.</b>
          <code className="mono" data-testid="robot-key-value">
            {made.created.key}
          </code>
          <div className="row">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(made.created!.key).then(() => setCopied(true));
              }}
              data-testid="robot-key-copy"
            >
              {copied ? 'Copied' : 'Copy the key'}
            </button>
          </div>
          <p className="small">
            Add it to the robot&apos;s cloud environment as a network secret for the game&apos;s server, as a
            Bearer token. Never paste it in a chat.
          </p>
        </div>
      ) : null}
      {made.error ? (
        <p className="error" role="alert">
          {made.error}
        </p>
      ) : null}
      {live.length === 0 || made.created ? null : (
        <p className="small muted">
          To change the key: make a new one, put it in the robot, then revoke the old one.
        </p>
      )}
      <details>
        <summary data-testid="robot-key-make">Make a key</summary>
        <form action={create} className="stack">
          <label>
            Name
            <input
              name="name"
              required
              minLength={2}
              maxLength={60}
              defaultValue="Daily robot"
              data-testid="robot-key-name"
            />
          </label>
          <label>
            Reason (goes in the audit log)
            <input name="reason" required minLength={3} maxLength={300} data-testid="robot-key-reason" />
          </label>
          <button className="primary" type="submit" disabled={creating} data-testid="robot-key-create">
            Make the key
          </button>
        </form>
      </details>
    </section>
  );
}

function RevokeForm({ id, name }: { id: string; name: string }) {
  const [state, revoke, pending] = useActionState(revokeRobotKey, IDLE);
  return (
    <details>
      <summary data-testid={`robot-key-revoke-${id}`}>Revoke</summary>
      <form action={revoke} className="stack">
        <input type="hidden" name="id" value={id} />
        <p className="small">The robot stops at once. What it added stays in the bank.</p>
        <label>
          Reason (goes in the audit log)
          <input
            name="reason"
            required
            minLength={3}
            maxLength={300}
            data-testid={`robot-key-revoke-reason-${id}`}
          />
        </label>
        <button className="danger" type="submit" disabled={pending} data-testid={`robot-key-revoke-go-${id}`}>
          Revoke {name}
        </button>
        {state.error ? (
          <p className="error" role="alert">
            {state.error}
          </p>
        ) : null}
      </form>
    </details>
  );
}
