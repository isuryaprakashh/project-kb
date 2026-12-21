import {
  foldInnings,
  oversNotation,
  requiredRate,
  rotateStrike,
  runRate,
  totalRuns,
  BALLS_PER_OVER,
  type Ball,
  type LiveState,
  type MatchInfo,
} from '@krikbuzz/shared';
import type { NameOf } from './format';

export interface Scorecard {
  team: string;
  otherTeam: string;
  innings: number;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  target?: number;
  requiredRate?: number;
  batters: { id: string; name: string; runs: number; balls: number; striker: boolean }[];
  bowler: { name: string; overs: string; runs: number; wickets: number } | null;
  thisOver: { over: number; balls: Ball[]; slotsLeft: number; runs: number } | null;
  /** Every ball of the current edition (both innings), oldest first. */
  editionBalls: Ball[];
}

/** Everything the Live tab and the header show, folded from the stored balls. */
export function deriveScorecard(match: MatchInfo, live: LiveState, balls: Ball[], nameOf: NameOf): Scorecard {
  const editionBalls = balls.filter((b) => b.edition === match.edition);
  const inningsBalls = editionBalls.filter((b) => b.innings === live.innings);
  const last = inningsBalls.at(-1);
  const state = foldInnings(inningsBalls);

  const firstInningsEnd = live.innings === 2 ? editionBalls.filter((b) => b.innings === 1).at(-1) : undefined;
  const target = firstInningsEnd ? firstInningsEnd.score.runs + 1 : undefined;

  // Who faces the next ball: rotate after the last one. A new batter after a wicket
  // isn't known yet, so then nobody is marked unless the survivor is on strike.
  const onStrike = last ? rotateStrike(last, last.isLegal && last.ballInOver === BALLS_PER_OVER).striker : undefined;

  const bowlerCard = last && state.bowlers[last.bowler];
  const overBalls = last ? inningsBalls.filter((b) => b.over === last.over) : [];
  const legalInOver = overBalls.filter((b) => b.isLegal).length;

  return {
    team: live.battingTeam,
    otherTeam: live.battingTeam === match.teamA ? match.teamB : match.teamA,
    innings: live.innings,
    runs: state.runs,
    wickets: state.wickets,
    overs: oversNotation(state.legalBalls),
    runRate: runRate(state.runs, state.legalBalls),
    target,
    requiredRate: target ? requiredRate(target, state.runs, state.legalBalls, match.formatOvers) : undefined,
    batters: state.battingOrder.flatMap((id) => {
      const b = state.batters[id];
      return b && !b.out ? [{ id, name: nameOf(id), runs: b.runs, balls: b.balls, striker: id === onStrike }] : [];
    }),
    bowler: bowlerCard
      ? { name: nameOf(bowlerCard.id), overs: oversNotation(bowlerCard.legalBalls), runs: bowlerCard.runs, wickets: bowlerCard.wickets }
      : null,
    thisOver: last ? { over: last.over, balls: overBalls, slotsLeft: BALLS_PER_OVER - legalInOver, runs: overBalls.reduce((n, b) => n + totalRuns(b), 0) } : null,
    editionBalls,
  };
}
