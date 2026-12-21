import { useEffect, useMemo, useRef, useState } from 'react';
import { BALLS_PER_OVER, totalRuns, type Ball } from '@krikbuzz/shared';
import { headline, overBall, plural, teamCode, type NameOf } from '../lib/format';
import { BallChip } from './BallChip';
import { Card, Empty } from './StateViews';

const VISIBLE_BALLS = 60;

type Row = { kind: 'ball'; ball: Ball; text: string } | { kind: 'over'; key: string; text: string };

type Filter = 'all' | 'boundaries' | 'wickets';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All balls' },
  { id: 'boundaries', label: 'Boundaries' },
  { id: 'wickets', label: 'Wickets' },
];
const matches: Record<Exclude<Filter, 'all'>, (b: Ball) => boolean> = {
  boundaries: (b) => b.runsBat === 4 || b.runsBat === 6,
  wickets: (b) => Boolean(b.wicket),
};

const isNotable = (b: Ball) => Boolean(b.wicket) || b.runsBat === 4 || b.runsBat === 6;

/** Newest first, with an "End of over" row above the ball that completed each over. */
function buildRows(balls: Ball[], teams: [string, string], nameOf: NameOf): Row[] {
  const overRuns = new Map<string, number>();
  for (const b of balls) {
    const key = `${b.innings}-${b.over}`;
    overRuns.set(key, (overRuns.get(key) ?? 0) + totalRuns(b));
  }
  const rows: Row[] = [];
  for (const ball of balls.slice(-VISIBLE_BALLS)) {
    rows.push({ kind: 'ball', ball, text: headline(ball, nameOf) });
    if (ball.isLegal && ball.ballInOver === BALLS_PER_OVER) {
      const runs = overRuns.get(`${ball.innings}-${ball.over}`) ?? 0;
      const score = `${teamCode(teams[ball.innings - 1] ?? '')} ${ball.score.runs}/${ball.score.wickets}`;
      rows.push({ kind: 'over', key: `over-${ball.seq}`, text: `End of over ${ball.over} · ${plural(runs, 'run')} · ${score}` });
    }
  }
  return rows.reverse();
}

interface Props {
  balls: Ball[];
  teams: [string, string];
  nameOf: NameOf;
  /** Show the All / Boundaries / Wickets pills. */
  filters?: boolean;
}

export function BallFeed({ balls, teams, nameOf, filters }: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const allRows = useMemo(() => buildRows(balls, teams, nameOf), [balls, teams, nameOf]);
  const rows = useMemo(
    () => (filter === 'all' ? allRows : allRows.filter((r) => r.kind === 'ball' && matches[filter](r.ball))),
    [allRows, filter],
  );
  const announced = useRef(balls.at(-1)?.seq);
  const [announcement, setAnnouncement] = useState('');

  // Screen readers hear wickets, boundaries and over summaries only.
  useEffect(() => {
    const last = balls.at(-1);
    if (!last || last.seq === announced.current) return;
    announced.current = last.seq;
    const newest = allRows.slice(0, allRows.findIndex((r) => r.kind === 'ball') + 1);
    setAnnouncement(
      newest
        .filter((r) => r.kind === 'over' || isNotable(r.ball))
        .map((r) => (r.kind === 'ball' ? `${overBall(r.ball)} ${r.text}` : r.text))
        .join('. '),
    );
  }, [balls, allRows]);

  return (
    <Card title="Ball by ball" aside="AI lines written from ball data">
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
      {filters && (
        <div className="filters" role="group" aria-label="Filter balls">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" className="filter" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
      )}
      {rows.length === 0 ? (
        <Empty title={filter === 'all' ? 'NO BALLS BOWLED YET' : 'NOTHING HERE YET'}>
          {filter === 'all' ? 'Live balls arrive here the second they’re bowled.' : 'No matching balls in the latest 60.'}
        </Empty>
      ) : (
        <ol className="feed">
          {rows.map((r) =>
            r.kind === 'over' ? (
              <li key={r.key} className="feed__over">
                {r.text}
              </li>
            ) : (
              <li key={r.ball.seq} className="feed__ball">
                <span className="feed__num">{overBall(r.ball)}</span>
                <BallChip ball={r.ball} />
                <div className="feed__body">
                  <strong>{r.text}</strong>
                  {r.ball.commentary && <p>{r.ball.commentary}</p>}
                </div>
              </li>
            ),
          )}
        </ol>
      )}
    </Card>
  );
}
