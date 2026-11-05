'use client';
/**
 * A form that keeps what was typed when the server refuses it (UX audit H6, M54). React resets a
 * form whose action is a function after every submit, even a refused one, which wiped notes,
 * reasons and amounts. This sends the form from onSubmit instead, and clears it only once the
 * server has said yes.
 *
 *   const { state, pending, form } = useForm(addNote, IDLE);
 *   <form {...form}>…</form>
 */
import { startTransition, useActionState, useEffect, useRef, type FormEvent } from 'react';

export function useForm<S extends { error: unknown }>(
  action: (state: Awaited<S>, data: FormData) => S | Promise<S>,
  initial: Awaited<S>,
) {
  const [state, dispatch, pending] = useActionState(action, initial);
  const ref = useRef<HTMLFormElement>(null);
  const seen = useRef(state);

  useEffect(() => {
    if (state === seen.current) return;
    seen.current = state;
    if (!state.error) ref.current?.reset();
  }, [state]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => dispatch(data));
  };

  return { state, pending, form: { ref, onSubmit } };
}
