import {
  applyDelivery,
  emptyInnings,
  isInningsOver,
  isLegalDelivery,
  nextPosition,
  rotateStrike,
  summarize,
  type Delivery,
  type InningsState,
  type ScoreSummary,
  type WicketKind,
} from '@krikbuzz/shared';
import { TEAM_A, TEAM_B, bowlersOf, type Squad } from './squads';

/**
 * A pure match engine: `planDelivery` picks what happens on the next ball and
 * `advance` applies it. The simulator rebuilds state after a restart by
 * replaying `advance` over the stored balls, so everything here must be
 * deterministic given the deliveries.
 */

export interface MatchState {
  edition: number;
  formatOvers: number;
  innings: 1 | 2;
  target?: number;
  inn: InningsState;
  striker: string;
  nonStriker: string;
  /** Index in the batting order of the next batter in. */
  nextBatter: number;
  finished: boolean;
}

export interface Advance {
  state: MatchState;
  innings: number;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  score: ScoreSummary;
  overCompleted: boolean;
  /** Runs in the over just completed (when overCompleted). */
  overRuns: number;
  inningsEnded: boolean;
  matchEnded: boolean;
}

export type Rng = () => number;

/** Small, fast, seedable PRNG (mulberry32). */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const battingSide = (innings: number): Squad => (innings === 1 ? TEAM_A : TEAM_B);
const bowlingSide = (innings: number): Squad => (innings === 1 ? TEAM_B : TEAM_A);

export function startInnings(base: Pick<MatchState, 'edition' | 'formatOvers'>, innings: 1 | 2, target?: number): MatchState {
  const order = battingSide(innings).players;
  return {
    ...base,
    innings,
    target,
    inn: emptyInnings(),
    striker: order[0]!.id,
    nonStriker: order[1]!.id,
    nextBatter: 2,
    finished: false,
  };
}

export const newMatch = (edition: number, formatOvers: number): MatchState => startInnings({ edition, formatOvers }, 1);

/** Five bowlers in rotation: nobody bowls two overs in a row, nobody bowls more than a fifth of the overs. */
export function bowlerFor(innings: number, over: number): string {
  const bowlers = bowlersOf(bowlingSide(innings));
  return bowlers[(over - 1) % bowlers.length]!.id;
}

function pick<T>(rng: Rng, weighted: [T, number][]): T {
  const total = weighted.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [value, w] of weighted) {
    r -= w;
    if (r < 0) return value;
  }
  return weighted[weighted.length - 1]![0];
}

type Phase = 'powerplay' | 'middle' | 'death';

function phaseOf(over: number, formatOvers: number): Phase {
  if (over <= Math.max(1, Math.round(formatOvers * 0.3))) return 'powerplay';
  if (over > formatOvers - Math.max(1, Math.round(formatOvers * 0.2))) return 'death';
  return 'middle';
}

const RUNS: Record<Phase, [number, number][]> = {
  powerplay: [[0, 36], [1, 30], [2, 8], [3, 1], [4, 16], [6, 4]],
  middle: [[0, 34], [1, 38], [2, 10], [3, 1], [4, 10], [6, 4]],
  death: [[0, 28], [1, 32], [2, 10], [3, 1], [4, 15], [6, 9]],
};

// Percent per ball. Tuned with the run weights for T20 totals of roughly 150-180.
const WICKET_CHANCE: Record<Phase, number> = { powerplay: 3.5, middle: 3.8, death: 6 };

const WICKET_KINDS: [WicketKind, number][] = [['caught', 52], ['bowled', 22], ['lbw', 14], ['runout', 8], ['stumped', 4]];

/** Decide the next ball. Uses `rng` only, never the clock, so a seed reproduces a match. */
export function planDelivery(s: MatchState, rng: Rng): Delivery {
  const { over } = nextPosition(s.inn.legalBalls);
  const phase = phaseOf(over, s.formatOvers);
  const base = { striker: s.striker, nonStriker: s.nonStriker, bowler: bowlerFor(s.innings, over) };
  const fielders = bowlingSide(s.innings).players;
  const fielder = () => fielders[Math.floor(rng() * fielders.length)]!.id;

  const kind = pick(rng, [
    ['runs', 100 - WICKET_CHANCE[phase] - 7] as ['runs', number],
    ['wicket', WICKET_CHANCE[phase]],
    ['wide', 3.5],
    ['noball', 1],
    ['legbye', 1.5],
    ['bye', 1],
  ]);

  switch (kind) {
    case 'wide':
      return { ...base, runsBat: 0, extra: { type: 'wide', runs: rng() < 0.05 ? 5 : 1 }, wicket: null };
    case 'noball':
      return { ...base, runsBat: pick(rng, RUNS[phase]), extra: { type: 'noball', runs: 1 }, wicket: null };
    case 'bye':
    case 'legbye':
      return { ...base, runsBat: 0, extra: { type: kind, runs: rng() < 0.8 ? 1 : 4 }, wicket: null };
    case 'wicket': {
      const how = pick(rng, WICKET_KINDS);
      if (how === 'runout') {
        const playerOut = rng() < 0.5 ? s.striker : s.nonStriker;
        return { ...base, runsBat: rng() < 0.5 ? 1 : 0, extra: null, wicket: { kind: how, playerOut, fielder: fielder() } };
      }
      const needsFielder = how === 'caught' || how === 'stumped';
      return {
        ...base,
        runsBat: 0,
        extra: null,
        wicket: { kind: how, playerOut: s.striker, ...(needsFielder ? { fielder: fielder() } : {}) },
      };
    }
    default:
      return { ...base, runsBat: pick(rng, RUNS[phase]), extra: null, wicket: null };
  }
}

/** Apply a delivery: score, strike, new batter, end of over / innings / match. */
export function advance(s: MatchState, d: Delivery): Advance {
  const { over, ballInOver } = nextPosition(s.inn.legalBalls);
  const inn = applyDelivery(s.inn, d);
  const isLegal = isLegalDelivery(d);
  const overCompleted = isLegal && inn.legalBalls % 6 === 0;
  const score = summarize(inn, { maxOvers: s.formatOvers, target: s.target });

  let { striker, nonStriker } = rotateStrike(d, false);
  let nextBatter = s.nextBatter;
  if (d.wicket && inn.wickets < 10) {
    const incoming = battingSide(s.innings).players[nextBatter]!.id;
    nextBatter += 1;
    if (striker === d.wicket.playerOut) striker = incoming;
    else nonStriker = incoming;
  }
  if (overCompleted) [striker, nonStriker] = [nonStriker, striker];

  const inningsEnded = isInningsOver(inn, { maxOvers: s.formatOvers, target: s.target });
  const base = {
    innings: s.innings,
    over,
    ballInOver,
    isLegal,
    score,
    overCompleted,
    overRuns: inn.overRuns[over - 1] ?? 0,
    inningsEnded,
  };

  if (!inningsEnded) {
    return { ...base, matchEnded: false, state: { ...s, inn, striker, nonStriker, nextBatter } };
  }
  if (s.innings === 1) {
    return { ...base, matchEnded: false, state: startInnings(s, 2, inn.runs + 1) };
  }
  return { ...base, matchEnded: true, state: { ...s, inn, striker, nonStriker, nextBatter, finished: true } };
}
