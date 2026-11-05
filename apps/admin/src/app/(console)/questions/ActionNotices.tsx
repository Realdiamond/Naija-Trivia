'use client';
/**
 * The line that says what the last card action did ("Approved: SLG-0020"). It sits outside the
 * cards, so it stays when the card leaves this tab, and a suspension can be undone from it.
 */
import { createContext, useContext, useEffect, useState, useTransition, type ReactNode } from 'react';
import type { QuestionAction } from '@sheyyousabi/shared-types';
import { DONE_LABEL } from '../../../lib/content';
import { moveQuestion } from './actions';

export interface Notice {
  id: string;
  ref: string;
  action: QuestionAction;
}

const NotifyContext = createContext<(notice: Notice) => void>(() => undefined);
export const useNotify = () => useContext(NotifyContext);

export function ActionNotices({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = useTransition();

  // Long enough to read and to reach Undo; it never covers the page for good.
  useEffect(() => {
    if (!notice && !message) return;
    const timer = setTimeout(() => {
      setNotice(null);
      setMessage(null);
    }, 12_000);
    return () => clearTimeout(timer);
  }, [notice, message]);

  const undo = (n: Notice) =>
    start(async () => {
      const result = await moveQuestion(n.id, 'restore', '');
      setNotice(null);
      setMessage(
        result.error
          ? { text: result.message ?? "Couldn't undo that.", error: true }
          : { text: `${n.ref} is back live.`, error: false },
      );
    });

  return (
    <NotifyContext.Provider
      value={(n) => {
        setNotice(n);
        setMessage(null);
      }}
    >
      {children}
      {notice || message ? (
        <div className="toast" role="status" data-testid="question-notice">
          {notice ? (
            <span>
              {DONE_LABEL[notice.action]}: <span className="mono">{notice.ref}</span>
            </span>
          ) : (
            <span className={message?.error ? 'toast-error' : undefined}>{message?.text}</span>
          )}
          {notice?.action === 'suspend' ? (
            <button type="button" onClick={() => undo(notice)} disabled={pending} data-testid="notice-undo">
              Undo
            </button>
          ) : null}
          <button
            type="button"
            className="toast-close"
            aria-label="Close"
            onClick={() => {
              setNotice(null);
              setMessage(null);
            }}
          >
            ×
          </button>
        </div>
      ) : null}
    </NotifyContext.Provider>
  );
}
