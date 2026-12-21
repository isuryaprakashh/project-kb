import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

const listen = (target: EventTarget, events: string[]) => (notify: () => void) => {
  events.forEach((e) => target.addEventListener(e, notify));
  return () => events.forEach((e) => target.removeEventListener(e, notify));
};

const subscribeOnline = listen(window, ['online', 'offline']);
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine);

export function useMediaQuery(query: string) {
  const mql = useMemo(() => window.matchMedia(query), [query]);
  return useSyncExternalStore(useMemo(() => listen(mql, ['change']), [mql]), () => mql.matches);
}

/** Whole seconds left until `until` (epoch ms); 0 when null or passed. */
export function useCountdown(until: number | null): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!until) return;
    setNow(Date.now());
    const id = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) clearInterval(id);
    }, 250);
    return () => clearInterval(id);
  }, [until]);
  return until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}
