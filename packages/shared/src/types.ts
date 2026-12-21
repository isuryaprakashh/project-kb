/**
 * Domain types shared by the server, the simulator and the web client.
 *
 * Conventions (see ARCHITECTURE.md):
 * - `over` is 1-based: the 5th over is `over: 5`.
 * - `ballInOver` is the ball's position in its over (1-6). An illegal delivery
 *   (wide / no-ball) carries the number of the ball still to come, the way
 *   scorecards print "16.3 wd" followed by "16.3".
 * - `seq` is a per-match integer that only ever goes up, across innings and
 *   across demo-match restarts (editions).
 */

/** The always-live demo match the simulator drives. */
export const DEMO_MATCH_ID = 'demo';

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';

export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'runout' | 'stumped' | 'hitwicket';

export interface Extra {
  type: ExtraType;
  /**
   * Total runs credited to extras on this delivery.
   * wide: 1 penalty + any runs run or boundary (a wide to the rope is 5).
   * noball: 1 penalty + any byes / leg-byes run off it (bat runs go in runsBat).
   * bye / legbye: the runs run.
   */
  runs: number;
}

export interface Wicket {
  kind: WicketKind;
  playerOut: string;
  fielder?: string;
}

/** What happened on one delivery, before any derived numbering. */
export interface Delivery {
  striker: string;
  nonStriker: string;
  bowler: string;
  runsBat: number;
  extra: Extra | null;
  wicket: Wicket | null;
}

export interface ScoreSummary {
  runs: number;
  wickets: number;
  legalBalls: number;
  /** Cricket notation, e.g. "16.3" = 16 overs and 3 balls. */
  overs: string;
  runRate: number;
  target?: number;
  requiredRate?: number;
}

/** A stored, numbered delivery: what the API returns and the WebSocket sends. */
export interface Ball extends Delivery {
  matchId: string;
  seq: number;
  edition: number;
  innings: number;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  score: ScoreSummary;
  commentary: string | null;
  ts: string;
}

export type Role = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface MatchInfo {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  formatOvers: number;
  status: 'scheduled' | 'live' | 'paused' | 'finished';
  edition: number;
}

export interface Player {
  id: string;
  name: string;
  team: string;
}

/** Where the match stands, derived from the last stored ball. */
export interface LiveState {
  edition: number;
  /** Innings the next delivery belongs to (1 or 2). */
  innings: number;
  /** The first over of that innings that has not started: the one fans can predict. */
  nextOver: number;
  battingTeam: string;
  score: ScoreSummary | null;
}

export interface MatchDetail {
  match: MatchInfo;
  players: Player[];
  live: LiveState;
}

export type PredictionStatus = 'open' | 'locked' | 'scored' | 'void';

export interface PredictionView {
  id: string;
  edition: number;
  innings: number;
  over: number;
  bucket: '0-5' | '6-10' | '11+';
  points: number | null;
  status: PredictionStatus;
  /** Runs scored in the over once it is complete. */
  runs: number | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exact: number;
  predictions: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  user: { id: string; name: string };
  text: string;
  ts: string;
}

export interface AskResponse {
  answer: string;
  /** False when the stored data can't answer the question: `answer` is then a refusal. */
  answerable: boolean;
  /** `llm` = model answer checked against the facts; `rules` = computed without a model. */
  source: 'llm' | 'rules';
}

export interface InningsSummary {
  matchId: string;
  edition: number;
  innings: number;
  summary: string;
  /** Exactly three. `seq` points at the ball the highlight is about, when there is one. */
  highlights: { seq: number | null; text: string }[];
  source: 'llm' | 'template';
  ts: string;
}

/** Messages on /ws. Only `ball` messages carry a `seq` field. */
export type ServerMessage =
  | ({ type: 'ball' } & Ball)
  | { type: 'commentary'; matchId: string; ballSeq: number; text: string }
  | ({ type: 'chat' } & ChatMessage)
  | { type: 'leaderboard'; matchId: string; entries: LeaderboardEntry[] }
  | ({ type: 'innings_summary' } & InningsSummary);
