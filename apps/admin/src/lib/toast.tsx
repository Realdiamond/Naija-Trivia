'use client';
/**
 * One short line at the bottom of the screen saying what an action did ("Approved: SLG-0020"),
 * with Undo when it can be undone. It lives in the console's layout, outside whatever changed,
 * so it stays when that thing leaves the page (a card leaving its tab, a removed role's row).
 */
import { createContext, useContext, useEffect, useState, useTransition, type ReactNode } from 'react';

interface Result {
  message: string | null;
  error: boolean;
}

export interface Toast {
  text: string;
  error?: boolean;
  /** Puts it back; `undone` is what to say once it has. */
  undo?: () => Promise<Result>;
  undone?: string;
}

const ToastContext = createContext<(toast: Toast) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [pending, start] = useTransition();

  // Long enough to read and to reach Undo; it never covers the page for good.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 12_000);
    return () => clearTimeout(timer);
  }, [toast]);

  const undo = (t: Toast) =>
    start(async () => {
      const result = await t.undo!();
      setToast(
        result.error
          ? { text: result.message ?? "Couldn't undo that.", error: true }
          : { text: t.undone ?? 'Undone.' },
      );
    });

  return (
    <ToastContext.Provider value={setToast}>
      {children}
      {toast ? (
        <div className="toast" role="status" data-testid="toast">
          <span className={toast.error ? 'toast-error' : undefined}>{toast.text}</span>
          {toast.undo ? (
            <button type="button" onClick={() => undo(toast)} disabled={pending} data-testid="toast-undo">
              Undo
            </button>
          ) : null}
          <button type="button" className="toast-close" aria-label="Close" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      ) : null}
    </ToastContext.Provider>
  );
}
