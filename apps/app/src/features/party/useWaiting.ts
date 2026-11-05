/**
 * A button that asks the room to move on (Start, Play again) and waits for it: busy from the tap
 * until the room answers with an error, or a few seconds pass with no answer, so it never spins
 * for ever (UX audit L23). When the room does move on, the screen with the button goes.
 */
import { useCallback, useEffect, useState } from 'react';

export function useWaiting(error: unknown, ms = 8000): [boolean, () => void] {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    setWaiting(false);
  }, [error]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaiting(false), ms);
    return () => clearTimeout(timer);
  }, [waiting, ms]);
  return [waiting, useCallback(() => setWaiting(true), [])];
}
