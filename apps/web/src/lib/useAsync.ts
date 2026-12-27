import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';

export type Async<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T };

export const errorMessage = (err: unknown) => {
  if (!(err instanceof ApiError)) return 'Something went wrong.';
  if (err.code === 'validation_error' && Array.isArray(err.details)) {
    const messages = err.details
      .map((d: { message?: unknown }) => (typeof d?.message === 'string' ? d.message : ''))
      .filter(Boolean);
    if (messages.length > 0) return messages.join(' · ');
  }
  return err.message;
};

const JITTER_MS = 2000;

/** Spreads reloads triggered by a broadcast so every client doesn't hit the API at once. */
export const reloadSoon = (reload: () => void) => void setTimeout(reload, Math.random() * JITTER_MS);

/**
 * Runs `load` on mount (and when it changes). `reload` refreshes in place, without a
 * loading flash; only the latest request's result is applied. `set` replaces the data.
 */
export function useAsync<T>(load: () => Promise<T>) {
  const [result, setResult] = useState<Async<T>>({ state: 'loading' });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    try {
      const data = await load();
      if (id === latest.current) setResult({ state: 'ready', data });
    } catch (err) {
      if (id === latest.current) setResult({ state: 'error', message: errorMessage(err) });
    }
  }, [load]);

  const set = useCallback((data: T) => {
    latest.current += 1;
    setResult({ state: 'ready', data });
  }, []);

  useEffect(() => {
    setResult({ state: 'loading' });
    void reload();
  }, [reload]);

  return [result, reload, set] as const;
}
