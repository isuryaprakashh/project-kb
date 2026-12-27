import { useMemo, useState, type ReactNode } from 'react';
import { BALLS_PER_OVER, type LiveState, type MatchInfo, type PublicUser } from '@krikbuzz/shared';
import type { NameOf } from '../lib/format';
import type { Scorecard } from '../lib/scorecard';
import type { useMatchFeed } from '../lib/useMatchFeed';
import { usePicks } from '../lib/usePicks';
import { AskPanel } from './AskPanel';
import { BallFeed } from './BallFeed';
import { ChatPanel } from './ChatPanel';
import { Leaderboard } from './Leaderboard';
import { MyPicks } from './MyPicks';
import { PredictCard } from './PredictCard';
import { PredictPromo } from './PredictPromo';
import { SimulatorCard } from './SimulatorCard';
import { Loadable } from './StateViews';
import { SummaryCard } from './SummaryCard';
import { TabBar, type Tab } from './TabBar';

interface Props {
  feed: ReturnType<typeof useMatchFeed>;
  match: MatchInfo;
  live: LiveState;
  card: Scorecard;
  nameOf: NameOf;
  teams: [string, string];
  user: PublicUser | null;
  wide: boolean;
  onSignIn: () => void;
}

/** One panel per tab. Inactive panels stay mounted (state survives tab switches) but hidden. */
function Panel({ tab, active, wide, children }: { tab: Tab; active: Tab; wide: boolean; children: ReactNode }) {
  return <div hidden={!wide && tab !== active}>{children}</div>;
}

/**
 * The same tree at every width: on phones the tab bar picks the visible panel, from 960px
 * up CSS lays the panels out as feed + side column, so resizing never remounts anything.
 */
export function MatchBody({ feed, match, live, card, nameOf, teams, user, wide, onSignIn }: Props) {
  const [tab, setTab] = useState<Tab>('live');
  const { subscribe } = feed;
  const [picks, reloadPicks] = usePicks(user, subscribe);
  const ballsBySeq = useMemo(() => new Map(card.editionBalls.map((b) => [b.seq, b])), [card.editionBalls]);

  const closed = live.nextOver > match.formatOvers;
  const existing =
    picks.state === 'ready' ? picks.data.find((p) => p.edition === live.edition && p.innings === live.innings && p.over === live.nextOver) : undefined;
  const panel = (id: Tab, children: ReactNode) => (
    <Panel tab={id} active={tab} wide={wide}>
      {children}
    </Panel>
  );

  return (
    <>
      <main className="layout">
        <div className="layout__main">
          {panel(
            'live',
            <>
              {!wide && user?.role === 'admin' && <SimulatorCard />}
              {!wide && !closed && <PredictPromo over={live.nextOver} onOpen={() => setTab('predict')} />}
              {feed.summaries.map((s) => (
                <SummaryCard key={s.innings} summary={s} balls={ballsBySeq} />
              ))}
              <BallFeed balls={card.editionBalls} teams={teams} nameOf={nameOf} filters />
            </>,
          )}
        </div>
        <aside className="layout__side">
          {wide && user?.role === 'admin' && <SimulatorCard />}
          {panel(
            'predict',
            <PredictCard
              key={`${live.edition}-${live.innings}-${live.nextOver}`}
              live={live}
              closed={closed}
              bowled={card.thisOver ? BALLS_PER_OVER - card.thisOver.slotsLeft : 0}
              signedIn={Boolean(user)}
              existing={existing}
              tone={wide ? 'lime' : 'white'}
              onSignIn={onSignIn}
              onPredicted={() => void reloadPicks()}
              onStale={feed.sync}
            />,
          )}
          {panel(
            'board',
            <Leaderboard subscribe={subscribe} userId={user?.id} afterOver={live.nextOver - 1} limit={wide ? 5 : undefined} title={wide ? 'Top 5' : 'Leaderboard'} />,
          )}
          {panel('chat', <ChatPanel user={user} subscribe={subscribe} onSignIn={onSignIn} />)}
          {panel('ask', <AskPanel />)}
          {user &&
            panel(
              'predict',
              <Loadable result={picks} onRetry={() => void reloadPicks()}>
                {(list) => <MyPicks picks={list} />}
              </Loadable>,
            )}
        </aside>
      </main>
      {!wide && <TabBar active={tab} onChange={setTab} />}
    </>
  );
}
