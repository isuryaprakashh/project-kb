import type { MatchInfo, PublicUser } from '@krikbuzz/shared';
import { usePush } from '../lib/push';
import type { Scorecard } from '../lib/scorecard';
import type { ConnectionStatus, useMatchFeed } from '../lib/useMatchFeed';
import { ConnectionPill } from './ConnectionPill';
import { CreaseTable } from './CreaseTable';
import { PushBell } from './PushBell';
import { Scoreboard } from './Scoreboard';
import { ErrorAlert } from './StateViews';
import { ThisOver } from './ThisOver';

interface Props {
  user: PublicUser | null;
  load: ReturnType<typeof useMatchFeed>['load'];
  status: ConnectionStatus;
  match?: MatchInfo;
  card: Scorecard | null;
  onRetry: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

/** The night band: brand row, then the score, crease table and this-over strip. */
export function MatchHeader({ user, load, status, match, card, onRetry, onSignIn, onSignOut }: Props) {
  const push = usePush();
  return (
    <>
      <header className="scoreboard">
        <div className="scoreboard__top">
          <div className="brand">
            <span className="wordmark">KRIKBUZZ</span>
            <span className="live-badge">LIVE</span>
          </div>
          <ConnectionPill status={status} />
          <PushBell push={push} />
          <button type="button" className="ghost-btn" onClick={user ? onSignOut : onSignIn}>
            {user ? 'Sign out' : 'Sign in'}
          </button>
        </div>
        {load.state === 'loading' && (
          <div className="skeleton" role="status">
            <span className="visually-hidden">Loading match</span>
            <span className="skeleton__line skeleton__line--sm" />
            <span className="skeleton__line skeleton__line--lg" />
          </div>
        )}
        {load.state === 'error' && <ErrorAlert message={load.message} onRetry={onRetry} />}
        {card && match && (
          <div className="scoreboard__body">
            <Scoreboard card={card} formatOvers={match.formatOvers} />
            <div className="scoreboard__side">
              <CreaseTable card={card} />
              <ThisOver thisOver={card.thisOver} />
            </div>
          </div>
        )}
      </header>
      {push.error && (
        <p className="banner banner--offline" role="alert">
          {push.error}
        </p>
      )}
    </>
  );
}
