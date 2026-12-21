import { useMemo } from 'react';
import type { PublicUser } from '@krikbuzz/shared';
import { useMediaQuery } from '../lib/browser';
import { nameLookup } from '../lib/format';
import { deriveScorecard } from '../lib/scorecard';
import { useMatchFeed } from '../lib/useMatchFeed';
import { MatchBody } from './MatchBody';
import { MatchHeader } from './MatchHeader';
import { OfflineBanner } from './OfflineBanner';
import { Skeleton } from './StateViews';

interface Props {
  user: PublicUser | null;
  onSignOut: () => void;
  onSignIn: () => void;
}

export function MatchCentre({ user, onSignOut, onSignIn }: Props) {
  const feed = useMatchFeed();
  const wide = useMediaQuery('(min-width: 960px)');
  const { match, live, players, balls } = feed;

  const nameOf = useMemo(() => nameLookup(players), [players]);
  const teams = useMemo<[string, string]>(() => [match?.teamA ?? '', match?.teamB ?? ''], [match?.teamA, match?.teamB]);
  const card = useMemo(() => (match && live ? deriveScorecard(match, live, balls, nameOf) : null), [match, live, balls, nameOf]);

  // One always-mounted live region, so screen readers hear connection changes exactly once.
  const announcement =
    feed.caughtUp > 0
      ? `Caught up on ${feed.caughtUp} balls`
      : feed.status === 'offline'
        ? 'You’re offline'
        : feed.status === 'reconnecting'
          ? 'Reconnecting'
          : '';

  return (
    <div className={`shell${wide ? ' shell--wide' : ''}`}>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      <MatchHeader
        user={user}
        load={feed.load}
        status={feed.status}
        match={match}
        card={card}
        onRetry={feed.retry}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
      />
      <OfflineBanner status={feed.status} savedAt={feed.dataAt} />
      {feed.caughtUp > 0 && <p className="banner">Caught up on {feed.caughtUp} balls</p>}
      {card && match && live ? (
        <MatchBody feed={feed} match={match} live={live} card={card} nameOf={nameOf} teams={teams} user={user} wide={wide} onSignIn={onSignIn} />
      ) : (
        feed.load.state === 'loading' && (
          <main className="content">
            <Skeleton rows={5} />
          </main>
        )
      )}
    </div>
  );
}
