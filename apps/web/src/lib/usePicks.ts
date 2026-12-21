import { useCallback } from 'react';
import type { PublicUser } from '@krikbuzz/shared';
import { api } from './api';
import { reloadSoon, useAsync } from './useAsync';
import { useOnMessage, useOnReconnect, type Subscribe } from './useMatchFeed';

/** The signed-in user's predictions, refreshed after each scored over and after a reconnect. */
export function usePicks(user: PublicUser | null, subscribe: Subscribe) {
  const userId = user?.id;
  const load = useCallback(async () => (userId ? (await api.myPredictions()).predictions : []), [userId]);
  const [picks, reload] = useAsync(load);
  useOnMessage(subscribe, 'leaderboard', () => reloadSoon(() => void reload()));
  useOnReconnect(subscribe, () => void reload());
  return [picks, reload] as const;
}
