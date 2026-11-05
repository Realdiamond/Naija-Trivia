'use client';
/** The Daily scheduler's forms (step 2.7f): plan the next 30 days, and use another question. */
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { planDailies, swapQuestion, type FormState } from './actions';
import { useForm } from '../../../lib/useForm';

const IDLE: FormState = { done: null, error: null };

function Outcome({ state, testId }: { state: FormState; testId: string }) {
  if (state.error) {
    return (
      <span className="error" role="alert" data-testid={`${testId}-error`}>
        {state.error}
      </span>
    );
  }
  return state.done ? (
    <span className="ok" role="status" data-testid={`${testId}-done`}>
      {state.done}
    </span>
  ) : null;
}

/**
 * Plans the days with no Daily yet, and says how many (UX audit L48). With none left it says so
 * instead; it stays in place, so the line saying what was just planned stays too.
 */
export function PlanForm({ missing }: { missing: number }) {
  const { state, pending, form } = useForm(planDailies, IDLE);
  if (missing === 0) {
    return (
      <div className="row" data-testid="plan-form">
        <span className="muted">Every day of the next 30 has its Daily.</span>
        <Outcome state={state} testId="plan" />
      </div>
    );
  }
  return (
    <form {...form} className="inline" data-testid="plan-form">
      <label>
        Reason
        <input
          name="reason"
          required
          minLength={3}
          maxLength={300}
          placeholder="e.g. Plan March"
          data-testid="plan-reason"
        />
      </label>
      <button className="primary" type="submit" disabled={pending} data-testid="plan">
        {missing === 1 ? 'Plan the 1 empty day' : `Plan the ${missing} empty days`}
      </button>
      <Outcome state={state} testId="plan" />
    </form>
  );
}

/** A calendar row that opens its day from anywhere on it; the date stays the link for keyboards. */
export function DayRow({
  href,
  testId,
  children,
}: {
  href: string | null;
  testId: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <tr
      className={href ? 'row-link' : undefined}
      onClick={href ? () => router.push(href) : undefined}
      data-testid={testId}
    >
      {children}
    </tr>
  );
}

export function UseInstead({ date, slot, questionId }: { date: string; slot: number; questionId: string }) {
  const { state, pending, form } = useForm(swapQuestion.bind(null, date, slot, questionId), IDLE);
  return (
    <form {...form} className="inline" data-testid={`use-${questionId}`}>
      <input
        name="reason"
        required
        minLength={3}
        maxLength={300}
        placeholder="Why swap?"
        aria-label="Why swap?"
        data-testid={`use-reason-${questionId}`}
      />
      <button type="submit" disabled={pending} data-testid={`use-confirm-${questionId}`}>
        Use this one
      </button>
      <Outcome state={state} testId={`use-${questionId}`} />
    </form>
  );
}
