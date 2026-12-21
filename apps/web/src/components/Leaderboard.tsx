import { useCallback } from 'react';
import type { LeaderboardEntry } from '@krikbuzz/shared';
import { api } from '../lib/api';
import { initials } from '../lib/format';
import { reloadSoon, useAsync } from '../lib/useAsync';
import { useOnMessage, useOnReconnect, type Subscribe } from '../lib/useMatchFeed';
import { Badge } from './Badge';
import { Card, Empty, Loadable } from './StateViews';

interface Props {
  subscribe: Subscribe;
  userId?: string;
  /** Overs completed so far, for the subtitle. */
  afterOver?: number;
  /** `full` = podium + table + pinned "you" bar; otherwise a short list. */
  limit?: number;
  title?: string;
}

function Podium({ entries }: { entries: LeaderboardEntry[] }) {
  // Visual order: 2nd, 1st, 3rd, with the winner tallest.
  const order = [entries[1], entries[0], entries[2]];
  return (
    <ol className="podium">
      {order.map(
        (e) =>
          e && (
            <li key={e.userId} className={`podium__slot podium__slot--${e.rank}`}>
              <Badge label={initials(e.name)} seed={e.name} size={40} />
              <span className="podium__name">{e.name}</span>
              <span className="podium__pts">{e.points} pts</span>
              <span className="podium__rank">{e.rank}</span>
            </li>
          ),
      )}
    </ol>
  );
}

function YouBar({ entry }: { entry?: LeaderboardEntry }) {
  return (
    <div className="youbar">
      {entry ? (
        <>
          <span className="youbar__rank">{entry.rank}</span>
          <span className="youbar__name">You</span>
          <span>{entry.points} pts</span>
        </>
      ) : (
        <span>You’re not on the board yet. Predict an over!</span>
      )}
    </div>
  );
}

export function Leaderboard({ subscribe, userId, afterOver, limit, title = 'Leaderboard' }: Props) {
  const load = useCallback(async () => (await api.leaderboard()).leaderboard, []);
  const [result, reload, set] = useAsync(load);
  const full = limit === undefined;
  // The short list is exactly what the broadcast carries; the full board refetches, spread out.
  useOnMessage(subscribe, 'leaderboard', (msg) => (full ? reloadSoon(() => void reload()) : set(msg.entries)));
  useOnReconnect(subscribe, () => void reload());

  return (
    <Card title={title} aside={full && result.state === 'ready' ? `${afterOver ? `After over ${afterOver} · ` : ''}${result.data.length} players` : undefined}>
      <Loadable result={result} onRetry={() => void reload()}>
        {(entries) => {
          if (entries.length === 0) return <Empty title="NO PREDICTIONS YET">Be the first to call an over.</Empty>;
          const rest = full ? entries.slice(3) : entries.slice(0, limit);
          return (
            <>
              {full && <Podium entries={entries.slice(0, 3)} />}
              <ol className="rows" start={full ? 4 : 1}>
                {rest.map((e) => (
                  <li key={e.userId} className={`rows__item${e.userId === userId ? ' rows__item--me' : ''}`} aria-current={e.userId === userId ? 'true' : undefined}>
                    <span className="rows__rank">{e.rank}</span>
                    <span className="rows__name">
                      {e.name}
                      {e.userId === userId && <span className="rows__muted"> (you)</span>}
                      <span className="rows__muted"> · {e.exact} exact</span>
                    </span>
                    <span className="rows__figure">{e.points} pts</span>
                  </li>
                ))}
              </ol>
              {full && userId && <YouBar entry={entries.find((e) => e.userId === userId)} />}
            </>
          );
        }}
      </Loadable>
    </Card>
  );
}
