import type { ConnectionStatus } from '../lib/useMatchFeed';

const LABEL: Record<ConnectionStatus, string> = {
  connecting: 'Connecting…',
  live: 'Connected',
  reconnecting: 'Reconnecting…',
  offline: 'Offline',
};

export function ConnectionPill({ status }: { status: ConnectionStatus }) {
  return (
    <span className={`conn__pill conn__pill--${status}`}>
      <span className="conn__dot" aria-hidden="true" />
      {LABEL[status]}
    </span>
  );
}
