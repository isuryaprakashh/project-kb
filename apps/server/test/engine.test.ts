import { describe, expect, it } from 'vitest';
import { foldInnings, summarize, type Delivery } from '@krikbuzz/shared';
import { advance, bowlerFor, createRng, newMatch, planDelivery, type MatchState } from '../src/modules/simulator/engine';

function playMatch(seed: number, overs = 20) {
  const rng = createRng(seed);
  let state: MatchState = newMatch(1, overs);
  const log: { d: Delivery; innings: number; over: number; ballInOver: number; isLegal: boolean }[] = [];
  let endScores: number[] = [];
  while (!state.finished) {
    const d = planDelivery(state, rng);
    const r = advance(state, d); // applyDelivery inside validates every delivery
    log.push({ d, innings: r.innings, over: r.over, ballInOver: r.ballInOver, isLegal: r.isLegal });
    if (r.inningsEnded) endScores.push(r.score.runs);
    state = r.state;
    if (log.length > 1000) throw new Error('match never ended');
  }
  return { log, endScores };
}

describe('match engine', () => {
  it('plays complete, valid T20 matches for many seeds', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { log, endScores } = playMatch(seed);
      expect(endScores).toHaveLength(2);
      for (const inn of [1, 2]) {
        const balls = log.filter((b) => b.innings === inn);
        expect(balls.every((b) => b.over >= 1 && b.over <= 20)).toBe(true);
        expect(balls.filter((b) => b.isLegal).length).toBeLessThanOrEqual(120);
      }
    }
  });

  it('chases the right target: innings 2 stops once it is reached', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { log, endScores } = playMatch(seed);
      const second = foldInnings(log.filter((b) => b.innings === 2).map((b) => b.d));
      const target = endScores[0]! + 1;
      if (second.runs >= target) {
        // The winning run was the last ball: nothing bowled after the target.
        const beforeLast = foldInnings(log.filter((b) => b.innings === 2).slice(0, -1).map((b) => b.d));
        expect(beforeLast.runs).toBeLessThan(target);
      }
    }
  });

  it('rotates five bowlers: never two overs in a row, at most 4 overs each', () => {
    const counts = new Map<string, number>();
    for (let over = 1; over <= 20; over++) {
      const b = bowlerFor(1, over);
      expect(b).not.toBe(bowlerFor(1, over + 1));
      counts.set(b, (counts.get(b) ?? 0) + 1);
    }
    expect([...counts.values()].every((n) => n === 4)).toBe(true);
  });

  it('numbers balls like a scorecard and is reproducible from a seed', () => {
    const a = playMatch(99);
    const b = playMatch(99);
    expect(a.log).toEqual(b.log);
    const legal = a.log.filter((x) => x.innings === 1 && x.isLegal);
    expect(legal.slice(0, 7).map((x) => [x.over, x.ballInOver])).toEqual([[1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [2, 1]]);
  });

  it('reports the score the shared scoreboard computes', () => {
    const rng = createRng(5);
    let s = newMatch(1, 20);
    const ds: Delivery[] = [];
    for (let i = 0; i < 40; i++) {
      const d = planDelivery(s, rng);
      ds.push(d);
      const r = advance(s, d);
      expect(r.score).toEqual(summarize(foldInnings(ds), { maxOvers: 20 }));
      s = r.state;
      if (r.inningsEnded) break;
    }
  });
});
