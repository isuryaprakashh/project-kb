import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { errorMessage } from './useAsync';

const pushSupported = import.meta.env.PROD && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Registers /sw.js (idempotent) and waits until it is active. */
export async function registerServiceWorker() {
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

function keyToBytes(base64url: string) {
  const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '='));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/**
 * Wicket alerts. `available` is false (hide the bell) in dev builds, when the browser
 * can't do push, when notifications are blocked, or when the server has no VAPID key.
 */
export function usePush() {
  const [key, setKey] = useState<string | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [denied, setDenied] = useState(pushSupported && Notification.permission === 'denied');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!pushSupported) return;
    (async () => {
      const { publicKey } = await api.pushKey();
      if (!publicKey) return;
      const reg = await navigator.serviceWorker.getRegistration();
      setSubscribed(Boolean(await reg?.pushManager.getSubscription()));
      setKey(publicKey);
    })().catch(() => {});
  }, []);

  const toggle = useCallback(async () => {
    if (!key) return;
    setBusy(true);
    setError(null);
    try {
      const reg = await registerServiceWorker();
      const existing = await reg.pushManager.getSubscription();
      if (subscribed) {
        if (existing) {
          await api.pushUnsubscribe(existing.endpoint);
          await existing.unsubscribe();
        }
        setSubscribed(false);
      } else if ((await Notification.requestPermission()) === 'granted') {
        // A browser subscription that the server doesn't know about is simply re-sent.
        const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(key) }));
        try {
          await api.pushSubscribe(sub.toJSON());
        } catch (err) {
          await sub.unsubscribe();
          throw err;
        }
        setSubscribed(true);
      } else {
        setDenied(true);
        setError('Wicket alerts are blocked. Allow notifications for this site in your browser settings.');
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [key, subscribed]);

  return { available: key !== null && !denied, subscribed, busy, error, toggle };
}

export type Push = ReturnType<typeof usePush>;
