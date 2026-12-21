import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  emptyInnings,
  foldInnings,
  isInningsOver,
  nextPosition,
  oversNotation,
  requiredRate,
  rotateStrike,
  runRate,
  summarize,
  validateDelivery,
} from '../src/scoreboard';
import type { Delivery } from '../src/types';

const ball = (over: Partial<Delivery> = {}): Delivery => ({
  striker: 'A',
  nonStriker: 'B',
  bowler: 'X',
  runsBat: 0,
  extra: null,
  wicket: null,
  ...over,
});

describe('legal balls, overs and run rate', () => {
  it('counts only legal balls towards overs', () => {
    const s = foldInnings([
      ball({ runsBat: 1 }),
      ball({ extra: { type: 'wide', runs: 1 } }),
      ball({ runsBat: 4 }),
      ball({ extra: { type: 'noball', runs: 1 }, runsBat: 2 }),
      ball(),
    ]);
    expect(s.legalBalls).toBe(3);
    expect(oversNotation(s.legalBalls)).toBe('0.3');
    expect(s.runs).toBe(1 + 1 + 4 + 3 + 0);
    expect(s.deliveries).toBe(5);
  });

  it('formats overs in cricket notation', () => {
    expect(oversNotation(0)).toBe('0.0');
    expect(oversNotation(6)).toBe('1.0');
    expect(oversNotation(99)).toBe('16.3');
    expect(oversNotation(120)).toBe('20.0');
  });

  it('computes run rate from legal balls, rounded to 2 dp', () => {
    expect(runRate(0, 0)).toBe(0);
    expect(runRate(142, 99)).toBe(8.61);
    expect(runRate(6, 6)).toBe(6);
  });

  it('computes required rate and hides it when the chase is done', () => {
    expect(requiredRate(160, 100, 60, 20)).toBe(6);
    expect(requiredRate(160, 160, 60, 20)).toBeUndefined();
    expect(requiredRate(160, 100, 120, 20)).toBeUndefined();
  });

  it('summarizes the innings', () => {
    const s = foldInnings([ball({ runsBat: 4 }), ball({ runsBat: 2 })]);
    expect(summarize(s, { maxOvers: 20 })).toEqual({ runs: 6, wickets: 0, legalBalls: 2, overs: '0.2', runRate: 18 });
    // 44 needed off 118 balls.
    expect(summarize(s, { maxOvers: 20, target: 50 }).requiredRate).toBe(2.24);
  });
});

describe('extras', () => {
  it('a wide is not a ball faced and is charged to the bowler', () => {
    const s = applyDelivery(emptyInnings(), ball({ extra: { type: 'wide', runs: 5 } }));
    expect(s.batters.A?.balls).toBe(0);
    expect(s.bowlers.X).toMatchObject({ runs: 5, wides: 1, legalBalls: 0 });
    expect(s.extras).toMatchObject({ wide: 5, total: 5 });
  });

  it('no-ball bat runs go to the batter, the ball is faced but not legal', () => {
    const s = applyDelivery(emptyInnings(), ball({ extra: { type: 'noball', runs: 1 }, runsBat: 6 }));
    expect(s.batters.A).toMatchObject({ runs: 6, balls: 1, sixes: 1 });
    expect(s.bowlers.X).toMatchObject({ runs: 7, noballs: 1, legalBalls: 0 });
    expect(s.legalBalls).toBe(0);
    expect(s.runs).toBe(7);
  });

  it('byes and leg-byes are legal, go to extras and are not charged to the bowler', () => {
    const s = foldInnings([ball({ extra: { type: 'bye', runs: 2 } }), ball({ extra: { type: 'legbye', runs: 1 } })]);
    expect(s.legalBalls).toBe(2);
    expect(s.extras).toMatchObject({ bye: 2, legbye: 1, total: 3 });
    expect(s.bowlers.X?.runs).toBe(0);
    expect(s.batters.A).toMatchObject({ runs: 0, balls: 2 });
  });
});

describe('wickets', () => {
  it('credits the bowler for a catch and records the fall of wicket', () => {
    const s = foldInnings([
      ball({ runsBat: 3 }),
      ball({ wicket: { kind: 'caught', playerOut: 'A', fielder: 'F' } }),
    ]);
    expect(s.wickets).toBe(1);
    expect(s.bowlers.X?.wickets).toBe(1);
    expect(s.batters.A).toMatchObject({ out: true, dismissal: 'caught' });
    expect(s.fallOfWickets).toEqual([{ wicket: 1, runs: 3, legalBalls: 2, playerOut: 'A' }]);
  });

  it('does not credit the bowler for a run out, which can dismiss the non-striker', () => {
    const s = applyDelivery(emptyInnings(), ball({ runsBat: 1, wicket: { kind: 'runout', playerOut: 'B' } }));
    expect(s.bowlers.X?.wickets).toBe(0);
    expect(s.batters.B?.out).toBe(true);
  });

  it('allows a run out off a no-ball but not a catch', () => {
    expect(() => validateDelivery(ball({ extra: { type: 'noball', runs: 1 }, wicket: { kind: 'runout', playerOut: 'A' } }))).not.toThrow();
    expect(() => validateDelivery(ball({ extra: { type: 'noball', runs: 1 }, wicket: { kind: 'caught', playerOut: 'A' } }))).toThrow();
  });

  it('allows stumped off a wide but not bowled', () => {
    expect(() => validateDelivery(ball({ extra: { type: 'wide', runs: 1 }, wicket: { kind: 'stumped', playerOut: 'A' } }))).not.toThrow();
    expect(() => validateDelivery(ball({ extra: { type: 'wide', runs: 1 }, wicket: { kind: 'bowled', playerOut: 'A' } }))).toThrow();
  });

  it('rejects impossible deliveries', () => {
    expect(() => validateDelivery(ball({ runsBat: 2, extra: { type: 'wide', runs: 1 } }))).toThrow();
    expect(() => validateDelivery(ball({ extra: { type: 'wide', runs: 0 } }))).toThrow();
    expect(() => validateDelivery(ball({ wicket: { kind: 'bowled', playerOut: 'B' } }))).toThrow();
    expect(() => validateDelivery(ball({ striker: 'A', nonStriker: 'A' }))).toThrow();
  });
});

describe('over bookkeeping', () => {
  it('tracks runs per over including extras', () => {
    const six = Array.from({ length: 6 }, () => ball({ runsBat: 1 }));
    const s = foldInnings([...six, ball({ extra: { type: 'wide', runs: 1 } }), ball({ runsBat: 4 })]);
    expect(s.overRuns).toEqual([6, 5]);
  });

  it('numbers the next ball, with illegal deliveries keeping the upcoming number', () => {
    expect(nextPosition(0)).toEqual({ over: 1, ballInOver: 1 });
    expect(nextPosition(5)).toEqual({ over: 1, ballInOver: 6 });
    expect(nextPosition(6)).toEqual({ over: 2, ballInOver: 1 });
    expect(nextPosition(98)).toEqual({ over: 17, ballInOver: 3 });
  });

  it('ends the innings on all out, overs used up or target reached', () => {
    const s = emptyInnings();
    expect(isInningsOver({ ...s, wickets: 10 }, { maxOvers: 20 })).toBe(true);
    expect(isInningsOver({ ...s, legalBalls: 120 }, { maxOvers: 20 })).toBe(true);
    expect(isInningsOver({ ...s, runs: 150 }, { maxOvers: 20, target: 150 })).toBe(true);
    expect(isInningsOver({ ...s, runs: 149, legalBalls: 119, wickets: 9 }, { maxOvers: 20, target: 150 })).toBe(false);
  });

  it('does not mutate the previous state', () => {
    const s0 = emptyInnings();
    applyDelivery(s0, ball({ runsBat: 4 }));
    expect(s0.runs).toBe(0);
  });
});

describe('strike rotation', () => {
  it('swaps on odd runs run and at the end of the over', () => {
    expect(rotateStrike(ball({ runsBat: 1 }), false)).toEqual({ striker: 'B', nonStriker: 'A' });
    expect(rotateStrike(ball({ runsBat: 2 }), false)).toEqual({ striker: 'A', nonStriker: 'B' });
    expect(rotateStrike(ball({ runsBat: 1 }), true)).toEqual({ striker: 'A', nonStriker: 'B' });
    expect(rotateStrike(ball(), true)).toEqual({ striker: 'B', nonStriker: 'A' });
  });

  it('counts runs run off wides, no-balls and byes but not the penalty run', () => {
    expect(rotateStrike(ball({ extra: { type: 'wide', runs: 1 } }), false).striker).toBe('A');
    expect(rotateStrike(ball({ extra: { type: 'wide', runs: 2 } }), false).striker).toBe('B');
    expect(rotateStrike(ball({ extra: { type: 'legbye', runs: 1 } }), false).striker).toBe('B');
    expect(rotateStrike(ball({ extra: { type: 'noball', runs: 1 }, runsBat: 1 }), false).striker).toBe('B');
  });
});
