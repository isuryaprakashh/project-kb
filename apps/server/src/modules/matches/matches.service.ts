import { and, asc, desc, eq, gt } from 'drizzle-orm';
import { liveStateAfter, type Ball, type LiveState, type MatchDetail, type MatchInfo } from '@krikbuzz/shared';
import type { Db } from '../../db/client';
import { balls, matches, players } from '../../db/schema';
import { notFound } from '../../lib/errors';

type MatchRow = typeof matches.$inferSelect;
type BallRow = typeof balls.$inferSelect;

const toMatch = (m: MatchRow): MatchInfo => ({
  id: m.id,
  title: m.title,
  teamA: m.teamA,
  teamB: m.teamB,
  formatOvers: m.formatOvers,
  status: m.status,
  edition: m.edition,
});

/** Database row → the `Ball` shape the API and WebSocket send. */
export const toBall = (r: BallRow): Ball => ({
  matchId: r.matchId,
  seq: r.seq,
  edition: r.edition,
  innings: r.innings,
  over: r.over,
  ballInOver: r.ballInOver,
  striker: r.striker,
  nonStriker: r.nonStriker,
  bowler: r.bowler,
  runsBat: r.runsBat,
  extra: r.extraType ? { type: r.extraType, runs: r.extraRuns } : null,
  wicket: r.wicket ?? null,
  isLegal: r.isLegal,
  score: r.score,
  commentary: r.commentary,
  ts: r.createdAt.toISOString(),
});

export function createMatchService(db: Db) {
  const get = async (id: string): Promise<MatchInfo> => {
    const [m] = await db.select().from(matches).where(eq(matches.id, id));
    if (!m) throw notFound('No match with this id.');
    return toMatch(m);
  };

  /** Where the match stands now, derived from its last stored ball. */
  const live = async (id: string): Promise<{ match: MatchInfo; live: LiveState }> => {
    const match = await get(id);
    const [last] = await db.select().from(balls).where(eq(balls.matchId, id)).orderBy(desc(balls.seq)).limit(1);
    return { match, live: liveStateAfter(match, last ? toBall(last) : null) };
  };

  return {
    get,
    live,

    async list(): Promise<MatchInfo[]> {
      const rows = await db.select().from(matches).orderBy(asc(matches.createdAt));
      return rows.map(toMatch);
    },

    async exists(id: string): Promise<boolean> {
      const rows = await db.select({ id: matches.id }).from(matches).where(eq(matches.id, id));
      return rows.length > 0;
    },

    async detail(id: string): Promise<MatchDetail> {
      const state = await live(id);
      const squad = await db.select().from(players).where(eq(players.matchId, id)).orderBy(asc(players.battingPosition));
      return { ...state, players: squad.map((p) => ({ id: p.id, name: p.name, team: p.team })) };
    },

    /**
     * Every ball with seq > since, in order (404 for an unknown match). Used by
     * the HTTP API and WebSocket replay. Older demo editions are pruned when the
     * demo restarts, which keeps this bounded without breaking `since`.
     */
    /** One edition's balls in order: what the facts sheet is built from. */
    async ballsOfEdition(matchId: string, edition: number): Promise<Ball[]> {
      const rows = await db
        .select()
        .from(balls)
        .where(and(eq(balls.matchId, matchId), eq(balls.edition, edition)))
        .orderBy(asc(balls.seq));
      return rows.map(toBall);
    },

    async ballsSince(matchId: string, since: number): Promise<Ball[]> {
      await get(matchId);
      const rows = await db
        .select()
        .from(balls)
        .where(and(eq(balls.matchId, matchId), gt(balls.seq, since)))
        .orderBy(asc(balls.seq));
      return rows.map(toBall);
    },
  };
}

export type MatchService = ReturnType<typeof createMatchService>;
