import type { Delivery, ScoreSummary } from './types';

/**
 * The scoreboard is a pure fold over an innings' deliveries: the server, the
 * simulator and the browser all run this same code, so every screen shows the
 * same score for the same list of balls.
 */

export const BALLS_PER_OVER = 6;

export interface BatterCard {
  id: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  dismissal?: string;
}

export interface BowlerCard {
  id: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  wides: number;
  noballs: number;
}

export interface FallOfWicket {
  wicket: number;
  runs: number;
  legalBalls: number;
  playerOut: string;
}

export interface InningsState {
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: { wide: number; noball: number; bye: number; legbye: number; total: number };
  batters: Record<string, BatterCard>;
  /** Batter ids in the order they came in. */
  battingOrder: string[];
  bowlers: Record<string, BowlerCard>;
  /** Runs scored in each over, index 0 = over 1. Includes extras. */
  overRuns: number[];
  fallOfWickets: FallOfWicket[];
  deliveries: number;
}

export function emptyInnings(): InningsState {
  return {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0, total: 0 },
    batters: {},
    battingOrder: [],
    bowlers: {},
    overRuns: [],
    fallOfWickets: [],
    deliveries: 0,
  };
}

export function isLegalDelivery(d: Pick<Delivery, 'extra'>): boolean {
  return d.extra?.type !== 'wide' && d.extra?.type !== 'noball';
}

export function totalRuns(d: Pick<Delivery, 'runsBat' | 'extra'>): number {
  return d.runsBat + (d.extra?.runs ?? 0);
}

/** Throws if the delivery breaks the laws the scoreboard relies on. */
export function validateDelivery(d: Delivery): void {
  const fail = (msg: string): never => {
    throw new Error(`Invalid delivery: ${msg}`);
  };
  if (!Number.isInteger(d.runsBat) || d.runsBat < 0 || d.runsBat > 7) fail('runsBat must be 0-7');
  if (d.striker === d.nonStriker) fail('striker and non-striker must differ');
  const e = d.extra;
  if (e) {
    if (!Number.isInteger(e.runs) || e.runs < 0) fail('extra runs must be a non-negative integer');
    if ((e.type === 'wide' || e.type === 'noball') && e.runs < 1) fail(`${e.type} carries at least 1 penalty run`);
    if ((e.type === 'wide' || e.type === 'bye' || e.type === 'legbye') && d.runsBat !== 0) {
      fail(`no bat runs on a ${e.type}`);
    }
    if ((e.type === 'bye' || e.type === 'legbye') && e.runs < 1) fail(`${e.type} needs at least 1 run`);
    if (e.type === 'noball' && d.runsBat > 0 && e.runs > 1) fail('a no-ball has bat runs or byes, not both');
  }
  const w = d.wicket;
  if (w) {
    if (w.playerOut !== d.striker && w.playerOut !== d.nonStriker) fail('playerOut must be at the crease');
    if (w.kind !== 'runout' && w.playerOut !== d.striker) fail('only a run out can dismiss the non-striker');
    if (e?.type === 'noball' && w.kind !== 'runout') fail('only a run out is possible off a no-ball');
    if (e?.type === 'wide' && !['runout', 'stumped', 'hitwicket'].includes(w.kind)) {
      fail('off a wide only run out, stumped or hit wicket');
    }
  }
}

function ensureBatter(s: InningsState, id: string): BatterCard {
  let b = s.batters[id];
  if (!b) {
    b = { id, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
    s.batters[id] = b;
    s.battingOrder.push(id);
  }
  return b;
}

function ensureBowler(s: InningsState, id: string): BowlerCard {
  let b = s.bowlers[id];
  if (!b) {
    b = { id, legalBalls: 0, runs: 0, wickets: 0, wides: 0, noballs: 0 };
    s.bowlers[id] = b;
  }
  return b;
}

/** Returns a new state with the delivery applied. Does not mutate `prev`. */
export function applyDelivery(prev: InningsState, d: Delivery): InningsState {
  validateDelivery(d);
  const s: InningsState = structuredClone(prev);
  const legal = isLegalDelivery(d);
  const runs = totalRuns(d);
  const overIndex = Math.floor(s.legalBalls / BALLS_PER_OVER);

  const striker = ensureBatter(s, d.striker);
  ensureBatter(s, d.nonStriker);
  const bowler = ensureBowler(s, d.bowler);

  s.runs += runs;
  s.deliveries += 1;
  s.overRuns[overIndex] = (s.overRuns[overIndex] ?? 0) + runs;

  // Batter: every delivery except a wide counts as a ball faced.
  striker.runs += d.runsBat;
  if (d.extra?.type !== 'wide') striker.balls += 1;
  // The simulator only produces 4 and 6 off the bat as boundaries.
  if (d.runsBat === 4) striker.fours += 1;
  if (d.runsBat === 6) striker.sixes += 1;

  // Extras breakdown.
  if (d.extra) {
    s.extras[d.extra.type] += d.extra.runs;
    s.extras.total += d.extra.runs;
  }

  // Bowler: byes and leg-byes are not charged to the bowler.
  const chargedExtras = d.extra && (d.extra.type === 'wide' || d.extra.type === 'noball') ? d.extra.runs : 0;
  bowler.runs += d.runsBat + chargedExtras;
  if (d.extra?.type === 'wide') bowler.wides += 1;
  if (d.extra?.type === 'noball') bowler.noballs += 1;
  if (legal) {
    bowler.legalBalls += 1;
    s.legalBalls += 1;
  }

  if (d.wicket) {
    s.wickets += 1;
    const out = ensureBatter(s, d.wicket.playerOut);
    out.out = true;
    out.dismissal = d.wicket.kind;
    if (d.wicket.kind !== 'runout') bowler.wickets += 1;
    s.fallOfWickets.push({ wicket: s.wickets, runs: s.runs, legalBalls: s.legalBalls, playerOut: d.wicket.playerOut });
  }

  return s;
}

export function foldInnings(deliveries: Delivery[]): InningsState {
  return deliveries.reduce(applyDelivery, emptyInnings());
}

/** "16.3" for 99 legal balls. */
export function oversNotation(legalBalls: number): string {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Runs per over, counting legal balls only. 0 before the first legal ball. */
export function runRate(runs: number, legalBalls: number): number {
  if (legalBalls === 0) return 0;
  return round2((runs * BALLS_PER_OVER) / legalBalls);
}

export function requiredRate(target: number, runs: number, legalBalls: number, maxOvers: number): number | undefined {
  const ballsLeft = maxOvers * BALLS_PER_OVER - legalBalls;
  const needed = target - runs;
  if (needed <= 0 || ballsLeft <= 0) return undefined;
  return round2((needed * BALLS_PER_OVER) / ballsLeft);
}

export function summarize(s: InningsState, opts: { maxOvers: number; target?: number }): ScoreSummary {
  const summary: ScoreSummary = {
    runs: s.runs,
    wickets: s.wickets,
    legalBalls: s.legalBalls,
    overs: oversNotation(s.legalBalls),
    runRate: runRate(s.runs, s.legalBalls),
  };
  if (opts.target !== undefined) {
    summary.target = opts.target;
    const rr = requiredRate(opts.target, s.runs, s.legalBalls, opts.maxOvers);
    if (rr !== undefined) summary.requiredRate = rr;
  }
  return summary;
}

/** Where the next delivery sits: 1-based over and ball number. */
export function nextPosition(legalBallsSoFar: number): { over: number; ballInOver: number } {
  return {
    over: Math.floor(legalBallsSoFar / BALLS_PER_OVER) + 1,
    ballInOver: (legalBallsSoFar % BALLS_PER_OVER) + 1,
  };
}

export function isInningsOver(
  s: InningsState,
  opts: { maxOvers: number; target?: number; maxWickets?: number },
): boolean {
  const maxWickets = opts.maxWickets ?? 10;
  if (s.wickets >= maxWickets) return true;
  if (s.legalBalls >= opts.maxOvers * BALLS_PER_OVER) return true;
  if (opts.target !== undefined && s.runs >= opts.target) return true;
  return false;
}

/**
 * Strike after a delivery, before any wicket replacement. Batters swap ends for
 * an odd number of runs actually run, and again when the over ends.
 */
export function rotateStrike(
  d: Delivery,
  overComplete: boolean,
): { striker: string; nonStriker: string } {
  let ran = d.runsBat;
  if (d.extra) {
    if (d.extra.type === 'wide' || d.extra.type === 'noball') ran += d.extra.runs - 1;
    else ran += d.extra.runs;
  }
  let striker = d.striker;
  let nonStriker = d.nonStriker;
  if (ran % 2 === 1) [striker, nonStriker] = [nonStriker, striker];
  if (overComplete) [striker, nonStriker] = [nonStriker, striker];
  return { striker, nonStriker };
}
