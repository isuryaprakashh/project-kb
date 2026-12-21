import type { Push } from '../lib/push';

export function PushBell({ push }: { push: Push }) {
  if (!push.available) return null;
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label="Wicket alerts"
      aria-pressed={push.subscribed}
      disabled={push.busy}
      onClick={() => void push.toggle()}
    >
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill={push.subscribed ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0" />
      </svg>
    </button>
  );
}
