import { foldInnings, inningsComplete, oversNotation, runRate, type Ball, type MatchInfo, type Player, type Wicket } from '@krikbuzz/shared';

/**
 * The facts sheet: everything the AI may say about a match, computed in code
 * from stored balls. The model only ever sees this, and every number in its
 * answer is checked against it (see grounding.ts).
 */

export interface BatterLine {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  status: string;
}

export interface BowlerLine {
  name: string;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
  wides: number;
  noballs: number;
}

export interface InningsFacts {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  status: 'in progress' | 'complete';
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  target?: number;
  requiredRate?: number;
  extras: { wides: number; noballs: number; byes: number; legbyes: number; total: number };
  fours: number;
  sixes: number;
  batting: BatterLine[];
  bowling: BowlerLine[];
  fallOfWickets: { wicket: number; score: string; over: string; batter: string }[];
  runsPerOver: { over: number; runs: number }[];
  biggestOver?: { over: number; runs: number; lastBallSeq: number };
  currentPartnership?: { runs: number; balls: number; batters: string[] };
  topScorer?: BatterLine;
  bestBowling?: BowlerLine;
}

export interface MatchFacts {
  match: string;
  format: string;
  edition: number;
  teams: [string, string];
  innings: InningsFacts[];
  result?: string;
  lastBall?: { over: string; bowler: string; batter: string; outcome: string };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function dismissalText(w: Wicket, bowler: string, name: (id: string) => string): string {
  const f = w.fielder ? name(w.fielder) : 'fielder';
  switch (w.kind) {
    case 'caught':
      return `c ${f} b ${name(bowler)}`;
    case 'bowled':
      return `b ${name(bowler)}`;
    case 'lbw':
      return `lbw b ${name(bowler)}`;
    case 'stumped':
      return `st ${f} b ${name(bowler)}`;
    case 'runout':
      return `run out (${f})`;
    default:
      return `hit wicket b ${name(bowler)}`;
  }
}

export function outcomeText(b: Ball): string {
  if (b.wicket) return `OUT (${b.wicket.kind})`;
  if (b.extra?.type === 'wide') return `wide, ${b.extra.runs} extra`;
  if (b.extra?.type === 'noball') return `no-ball, ${b.runsBat} off the bat`;
  if (b.extra) return `${b.extra.runs} ${b.extra.type === 'bye' ? 'bye' : 'leg-bye'}`;
  if (b.runsBat === 4) return 'FOUR';
  if (b.runsBat === 6) return 'SIX';
  return b.runsBat === 0 ? 'no run' : `${b.runsBat} run${b.runsBat > 1 ? 's' : ''}`;
}

export const ballLabel = (b: Pick<Ball, 'over' | 'ballInOver'>) => `${b.over - 1}.${b.ballInOver}`;

function inningsFacts(match: MatchInfo, innings: number, balls: Ball[], name: (id: string) => string): InningsFacts {
  const s = foldInnings(balls);
  const last = balls.at(-1)!;
  const battingTeam = innings === 1 ? match.teamA : match.teamB;
  const bowlingTeam = innings === 1 ? match.teamB : match.teamA;

  const dismissals = new Map(balls.filter((b) => b.wicket).map((b) => [b.wicket!.playerOut, dismissalText(b.wicket!, b.bowler, name)]));
  const batting: BatterLine[] = s.battingOrder.map((id) => {
    const c = s.batters[id]!;
    return {
      name: name(id),
      runs: c.runs,
      balls: c.balls,
      fours: c.fours,
      sixes: c.sixes,
      strikeRate: c.balls ? round1((c.runs * 100) / c.balls) : 0,
      status: dismissals.get(id) ?? 'not out',
    };
  });
  const bowling: BowlerLine[] = Object.values(s.bowlers).map((b) => ({
    name: name(b.id),
    overs: oversNotation(b.legalBalls),
    runs: b.runs,
    wickets: b.wickets,
    economy: runRate(b.runs, b.legalBalls),
    wides: b.wides,
    noballs: b.noballs,
  }));

  const runsPerOver = s.overRuns.map((runs, i) => ({ over: i + 1, runs }));
  const biggest = runsPerOver.reduce<(typeof runsPerOver)[number] | undefined>((m, o) => (!m || o.runs > m.runs ? o : m), undefined);
  const lastWicketIdx = balls.map((b) => Boolean(b.wicket)).lastIndexOf(true);
  const stand = foldInnings(balls.slice(lastWicketIdx + 1));
  const complete = inningsComplete(last.score, match.formatOvers);

  return {
    innings,
    battingTeam,
    bowlingTeam,
    status: complete ? 'complete' : 'in progress',
    runs: s.runs,
    wickets: s.wickets,
    overs: oversNotation(s.legalBalls),
    runRate: runRate(s.runs, s.legalBalls),
    ...(last.score.target !== undefined ? { target: last.score.target } : {}),
    ...(last.score.requiredRate !== undefined && !complete ? { requiredRate: last.score.requiredRate } : {}),
    extras: { wides: s.extras.wide, noballs: s.extras.noball, byes: s.extras.bye, legbyes: s.extras.legbye, total: s.extras.total },
    fours: batting.reduce((n, b) => n + b.fours, 0),
    sixes: batting.reduce((n, b) => n + b.sixes, 0),
    batting,
    bowling,
    fallOfWickets: s.fallOfWickets.map((f) => ({ wicket: f.wicket, score: `${f.runs}/${f.wicket}`, over: oversNotation(f.legalBalls), batter: name(f.playerOut) })),
    runsPerOver,
    ...(biggest
      ? { biggestOver: { ...biggest, lastBallSeq: balls.filter((b) => b.over === biggest.over).at(-1)!.seq } }
      : {}),
    ...(complete ? {} : { currentPartnership: { runs: stand.runs, balls: stand.legalBalls, batters: [name(last.striker), name(last.nonStriker)] } }),
    topScorer: [...batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0],
    bestBowling: [...bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0],
  };
}

function resultText(match: MatchInfo, second: InningsFacts): string | undefined {
  if (second.status !== 'complete' || second.target === undefined) return undefined;
  if (second.runs >= second.target) return `${match.teamB} won by ${10 - second.wickets} wickets`;
  if (second.runs === second.target - 1) return 'Match tied';
  return `${match.teamA} won by ${second.target - 1 - second.runs} runs`;
}

/** `balls` = the current edition's balls in seq order. */
export function buildFacts(match: MatchInfo, players: Player[], balls: Ball[]): MatchFacts {
  const names = new Map(players.map((p) => [p.id, p.name]));
  const name = (id: string) => names.get(id) ?? id;
  const innings = [1, 2]
    .map((n) => balls.filter((b) => b.innings === n))
    .filter((list) => list.length > 0)
    .map((list) => inningsFacts(match, list[0]!.innings, list, name));
  const last = balls.at(-1);
  const result = innings[1] ? resultText(match, innings[1]) : undefined;
  return {
    match: match.title,
    format: `T${match.formatOvers}`,
    edition: match.edition,
    teams: [match.teamA, match.teamB],
    innings,
    ...(result ? { result } : {}),
    ...(last ? { lastBall: { over: ballLabel(last), bowler: name(last.bowler), batter: name(last.striker), outcome: outcomeText(last) } } : {}),
  };
}
