import { BALLS_PER_OVER } from './scoreboard';
import type { Ball, LiveState, ScoreSummary } from './types';

/** An innings is over when all out, overs used up, or the target is reached. */
export function inningsComplete(score: ScoreSummary, formatOvers: number, maxWickets = 10): boolean {
  if (score.wickets >= maxWickets) return true;
  if (score.legalBalls >= formatOvers * BALLS_PER_OVER) return true;
  return score.target !== undefined && score.runs >= score.target;
}

/**
 * Where the match stands after `lastBall` (null = nothing bowled yet in this
 * edition). The over fans can predict is always the one after the last ball's
 * over: either the current over is in progress (locked) or it just finished.
 */
export function liveStateAfter(
  match: { edition: number; formatOvers: number; teamA: string; teamB: string },
  lastBall: Pick<Ball, 'edition' | 'innings' | 'over' | 'score'> | null,
): LiveState {
  const fresh: LiveState = { edition: match.edition, innings: 1, nextOver: 1, battingTeam: match.teamA, score: null };
  if (!lastBall || lastBall.edition !== match.edition) return fresh;
  if (inningsComplete(lastBall.score, match.formatOvers)) {
    // Innings 1 just ended: innings 2 starts at over 1. After innings 2 the
    // simulator starts a new edition, which bumps match.edition.
    return lastBall.innings === 1
      ? { edition: match.edition, innings: 2, nextOver: 1, battingTeam: match.teamB, score: null }
      : { ...fresh, innings: 2, nextOver: match.formatOvers + 1, battingTeam: match.teamB, score: lastBall.score };
  }
  return {
    edition: match.edition,
    innings: lastBall.innings,
    nextOver: lastBall.over + 1,
    battingTeam: lastBall.innings === 1 ? match.teamA : match.teamB,
    score: lastBall.score,
  };
}
