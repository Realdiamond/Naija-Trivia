'use client';
/**
 * Which question editors have changes that are not saved yet. The editor sets it; the workflow
 * buttons read it, because Approve and Publish act on the last saved version, not on what is in
 * the form.
 */
import { useSyncExternalStore } from 'react';

const unsaved = new Set<string>();
const listeners = new Set<() => void>();

export function setUnsaved(key: string, on: boolean): void {
  if (on === unsaved.has(key)) return;
  if (on) unsaved.add(key);
  else unsaved.delete(key);
  for (const listener of listeners) listener();
}

export function useUnsaved(key: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => unsaved.has(key),
    () => false,
  );
}

/**
 * While `on`, asks before the page is left: closing or reloading the tab, and following a link
 * inside the console.
 */
export function guardLeaving(on: boolean, question: string): () => void {
  if (!on) return () => undefined;
  const beforeUnload = (e: BeforeUnloadEvent) => {
    e.preventDefault();
    e.returnValue = '';
  };
  const click = (e: MouseEvent) => {
    const link = (e.target as Element | null)?.closest?.('a[href]');
    if (!link || link.getAttribute('target') === '_blank' || e.button !== 0) return;
    if (!window.confirm(question)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  window.addEventListener('beforeunload', beforeUnload);
  // Capture, so it runs before the link's own navigation.
  document.addEventListener('click', click, true);
  return () => {
    window.removeEventListener('beforeunload', beforeUnload);
    document.removeEventListener('click', click, true);
  };
}
