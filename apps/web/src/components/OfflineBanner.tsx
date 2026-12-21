import type { ConnectionStatus } from '../lib/useMatchFeed';

/** Shown while we can't reach the server: the numbers on screen are the last saved ones. */
export function OfflineBanner({ status, savedAt }: { status: ConnectionStatus; savedAt: number | null }) {
  if (status !== 'offline' && status !== 'reconnecting') return null;
  const time = savedAt && new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return <p className="banner banner--offline">You’re offline.{time && ` Scorecard saved at ${time}`}</p>;
}
