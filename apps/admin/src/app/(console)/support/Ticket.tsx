'use client';
/** One message to support (step 2.7p), with the answer form and the ready answers (macros) to start from. */
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { SUPPORT_MACROS, type AdminSupportTicket } from '@sheyyousabi/shared-types';
import { watDateTime } from '../../../lib/format';
import { useForm } from '../../../lib/useForm';
import { answerTicket, answeredByEmail, reopenTicket, type FormState } from './actions';

const IDLE: FormState = { done: null, error: null };

export const TOPIC_LABEL: Record<AdminSupportTicket['topic'], string> = {
  purchase: 'Coins or a purchase',
  streak: 'Daily streak',
  question: 'A question or answer',
  account: 'Account or username',
  sign_in: 'Signing in',
  ban: 'A ban or warning',
  other: 'Something else',
};

export function Ticket({
  ticket,
  canAnswer,
  showPlayer = true,
}: {
  ticket: AdminSupportTicket;
  canAnswer: boolean;
  showPlayer?: boolean;
}) {
  const { state, pending, form } = useForm(answerTicket.bind(null, ticket.id, ticket.user_id), IDLE);
  const [answer, setAnswer] = useState('');
  const [picked, setPicked] = useState('');
  // A ready answer waiting to replace words the staff member wrote themselves (UX audit L47).
  const [offered, setOffered] = useState<string | null>(null);
  // "Answered by email" and "Open again": busy while they work, and a failure is shown.
  const [other, setOther] = useState<FormState>(IDLE);
  const [working, start] = useTransition();
  const run = (work: () => Promise<FormState>) =>
    start(async () => {
      setOther(IDLE);
      setOther(await work());
    });
  const macros = SUPPORT_MACROS.filter((m) => m.topic === ticket.topic || m.topic === 'other');
  const readyTexts = macros.flatMap((m) => [m.en, m.pcm]);
  const pick = (value: string) => {
    setPicked(value);
    const [i, lang] = value.split(':');
    const macro = macros[Number(i)];
    if (!macro) return;
    const text = lang === 'pcm' ? macro.pcm : macro.en;
    // Their own words in the box: ask first. Another ready answer, untouched: just swap it.
    if (answer.trim() && !readyTexts.includes(answer)) setOffered(text);
    else setAnswer(text);
  };
  return (
    <article className="card stack" data-testid={`ticket-${ticket.id}`}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>{TOPIC_LABEL[ticket.topic]}</b>
        <span className={`badge ${ticket.status === 'open' ? 'warn' : ''}`}>
          {ticket.status === 'open' ? 'Open' : 'Answered'}
        </span>
      </div>
      <p style={{ whiteSpace: 'pre-wrap' }}>{ticket.message}</p>
      <p className="muted small">
        {showPlayer ? (
          <>
            <Link href={`/players/${ticket.user_id}?tab=support`}>{ticket.player ?? 'A guest'}</Link> ·{' '}
          </>
        ) : null}
        {watDateTime(ticket.created_at)} · {ticket.platform}
        {ticket.app_version ? ` ${ticket.app_version}` : ''}
        {ticket.device ? ` · ${ticket.device}` : ''} ·{' '}
        {ticket.email ? `Reply to ${ticket.email}` : 'No email'} ·{' '}
        {ticket.emailed ? 'In the helpdesk' : 'Not emailed'}
      </p>
      {ticket.status === 'answered' ? (
        <>
          {ticket.answer ? (
            <blockquote data-testid="ticket-answer">{ticket.answer}</blockquote>
          ) : (
            <p className="muted small">Answered by email.</p>
          )}
          <p className="muted small">
            {ticket.answered_by ?? 'Staff'} · {watDateTime(ticket.answered_at)}
          </p>
          {canAnswer ? (
            <div className="row">
              <button
                type="button"
                className="small"
                disabled={working}
                onClick={() => run(() => reopenTicket(ticket.id, ticket.user_id))}
                data-testid="reopen"
              >
                {working ? 'Opening…' : 'Open again'}
              </button>
            </div>
          ) : null}
          {other.error ? (
            <p className="error" role="alert">
              {other.error}
            </p>
          ) : null}
        </>
      ) : canAnswer ? (
        <form {...form} className="stack">
          <label>
            Start from a ready answer
            <select value={picked} onChange={(e) => pick(e.target.value)} data-testid="macro">
              <option value="">Choose…</option>
              {macros.flatMap((m, i) => [
                <option key={`${i}:en`} value={`${i}:en`}>
                  {m.title} (English)
                </option>,
                <option key={`${i}:pcm`} value={`${i}:pcm`}>
                  {m.title} (Pidgin)
                </option>,
              ])}
            </select>
          </label>
          {offered !== null ? (
            <div className="confirm" role="alertdialog" aria-label="Replace your answer?">
              <p>Replace what you have written with this ready answer?</p>
              <div className="row">
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    setAnswer(offered);
                    setOffered(null);
                  }}
                  data-testid="macro-replace"
                >
                  Replace it
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOffered(null);
                    setPicked('');
                  }}
                  data-testid="macro-keep"
                >
                  Keep mine
                </button>
              </div>
            </div>
          ) : null}
          <label>
            Answer (the player reads it in the app&apos;s Help screen)
            <textarea
              name="answer"
              rows={4}
              maxLength={2000}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              data-testid="answer"
            />
          </label>
          <div className="row">
            <button type="submit" className="primary" disabled={pending || working} data-testid="send-answer">
              Send the answer
            </button>
            <button
              type="button"
              className="small"
              disabled={pending || working}
              onClick={() => run(() => answeredByEmail(ticket.id, ticket.user_id))}
              data-testid="answered-by-email"
            >
              {working ? 'Saving…' : 'Answered by email'}
            </button>
          </div>
          {state.error || other.error ? (
            <p className="error" role="alert">
              {state.error ?? other.error}
            </p>
          ) : null}
        </form>
      ) : null}
    </article>
  );
}
