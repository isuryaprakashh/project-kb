import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  BUCKETS,
  POINTS_EXACT,
  liveStateAfter,
  scorePrediction,
  type Bucket,
  type LeaderboardEntry,
  type PredictionView,
} from '@krikbuzz/shared';
import type { Db, Executor } from '../../db/client';
import { balls, matches as matchesTable, overs, predictions, users } from '../../db/schema';
import { badRequest, conflict, isUniqueViolation, notFound } from '../../lib/errors';
import { toBall, type MatchService } from '../matches/matches.service';

/** Identifies one over of one innings of one edition of a match. */
export interface OverKey {
  matchId: string;
  edition: number;
  innings: number;
  over: number;
}

const whereOver = (k: OverKey) =>
  and(eq(overs.matchId, k.matchId), eq(overs.edition, k.edition), eq(overs.innings, k.innings), eq(overs.over, k.over));

const wherePredictionsFor = (k: OverKey) =>
  and(
    eq(predictions.matchId, k.matchId),
    eq(predictions.edition, k.edition),
    eq(predictions.innings, k.innings),
    eq(predictions.over, k.over),
  );

/**
 * Locks an over when a delivery of it is bowled. The upsert takes the row lock
 * that a concurrent prediction waits on, so no prediction can land after the
 * over's first ball.
 */
export async function lockOver(tx: Executor, k: OverKey): Promise<void> {
  await tx
    .insert(overs)
    .values({ ...k, status: 'locked', lockedAt: new Date() })
    .onConflictDoUpdate({
      target: [overs.matchId, overs.edition, overs.innings, overs.over],
      set: { status: 'locked', lockedAt: new Date() },
      setWhere: eq(overs.status, 'open'),
    });
}

/** Scores every prediction for a completed over (idempotent: only unscored rows change). */
export async function scoreOver(tx: Executor, k: OverKey, runs: number): Promise<void> {
  for (const bucket of BUCKETS) {
    await tx
      .update(predictions)
      .set({ points: scorePrediction(bucket, runs) })
      .where(and(wherePredictionsFor(k), eq(predictions.bucket, bucket), isNull(predictions.points)));
  }
  await tx.update(overs).set({ status: 'scored', runs, scoredAt: new Date() }).where(whereOver(k));
}

/** When an innings ends, overs that never finished (or never started) are void: no points either way. */
export async function voidUnfinishedOvers(tx: Executor, k: Omit<OverKey, 'over'>): Promise<void> {
  await tx
    .update(overs)
    .set({ status: 'void' })
    .where(
      and(
        eq(overs.matchId, k.matchId),
        eq(overs.edition, k.edition),
        eq(overs.innings, k.innings),
        inArray(overs.status, ['open', 'locked']),
      ),
    );
}

const pointsSum = sql<number>`coalesce(sum(${predictions.points}), 0)::int`;
const exactCount = sql<number>`(count(*) filter (where ${predictions.points} = ${POINTS_EXACT}))::int`;

/** The leaderboard changes once per over, so a 2-second cache absorbs any read burst. */
const LEADERBOARD_TTL_MS = 2000;

export function createPredictionService(db: Db, matches: MatchService) {
  const boardCache = new Map<string, { at: number; entries: LeaderboardEntry[] }>();

  return {
    /** One prediction per fan per over, accepted only until that over's first ball. */
    async predict(userId: string, matchId: string, input: { innings: number; over: number; bucket: Bucket }): Promise<PredictionView> {
      try {
        return await db.transaction(async (tx) => {
          // A shared lock on the match row waits for any ball being recorded
          // (that transaction updates this row first), so the live state read
          // below can't be overtaken by an innings or edition ending.
          const [match] = await tx.select().from(matchesTable).where(eq(matchesTable.id, matchId)).for('share');
          if (!match) throw notFound('No match with this id.');
          const [last] = await tx.select().from(balls).where(eq(balls.matchId, matchId)).orderBy(desc(balls.seq)).limit(1);
          const live = liveStateAfter(match, last ? toBall(last) : null);
          if (input.over > match.formatOvers) throw badRequest(`This match has ${match.formatOvers} overs.`);
          if (input.innings !== live.innings || input.over < live.nextOver) {
            throw conflict('prediction_locked', `Predictions are open for innings ${live.innings}, over ${live.nextOver} onwards.`);
          }
          const key: OverKey = { matchId, edition: live.edition, innings: input.innings, over: input.over };

          await tx.insert(overs).values({ ...key, status: 'open' }).onConflictDoNothing();
          const [row] = await tx.select({ status: overs.status }).from(overs).where(whereOver(key)).for('update');
          if (row?.status !== 'open') throw conflict('prediction_locked', `Over ${input.over} has already started.`);
          const [created] = await tx.insert(predictions).values({ ...key, userId, bucket: input.bucket }).returning();
          return {
            id: created!.id,
            edition: key.edition,
            innings: key.innings,
            over: key.over,
            bucket: input.bucket,
            points: null,
            status: 'open',
            runs: null,
          };
        });
      } catch (err) {
        if (isUniqueViolation(err)) throw conflict('already_predicted', `You have already predicted over ${input.over}.`);
        throw err;
      }
    },

    /** The fan's predictions in the current edition, newest first. */
    async mine(userId: string, matchId: string): Promise<PredictionView[]> {
      const { match } = await matches.live(matchId);
      const rows = await db
        .select({ p: predictions, status: overs.status, runs: overs.runs })
        .from(predictions)
        .leftJoin(
          overs,
          and(
            eq(overs.matchId, predictions.matchId),
            eq(overs.edition, predictions.edition),
            eq(overs.innings, predictions.innings),
            eq(overs.over, predictions.over),
          ),
        )
        .where(and(eq(predictions.matchId, matchId), eq(predictions.userId, userId), eq(predictions.edition, match.edition)))
        .orderBy(desc(predictions.innings), desc(predictions.over));
      return rows.map(({ p, status, runs }) => ({
        id: p.id,
        edition: p.edition,
        innings: p.innings,
        over: p.over,
        bucket: p.bucket,
        points: p.points,
        status: status ?? 'open',
        runs,
      }));
    },

    /** Cumulative points for the match across every demo edition. `fresh` skips the cache (after an over is scored). */
    async leaderboard(matchId: string, limit = 50, fresh = false): Promise<LeaderboardEntry[]> {
      const cacheKey = `${matchId}:${limit}`;
      const hit = boardCache.get(cacheKey);
      if (!fresh && hit && Date.now() - hit.at < LEADERBOARD_TTL_MS) return hit.entries;
      await matches.get(matchId);
      const rows = await db
        .select({
          userId: predictions.userId,
          name: users.name,
          points: pointsSum,
          exact: exactCount,
          predictions: sql<number>`count(*)::int`,
        })
        .from(predictions)
        .innerJoin(users, eq(users.id, predictions.userId))
        .where(eq(predictions.matchId, matchId))
        .groupBy(predictions.userId, users.name)
        .orderBy(desc(pointsSum), desc(exactCount), asc(users.name))
        .limit(limit);
      const entries = rows.map((r, i) => ({ rank: i + 1, ...r }));
      boardCache.set(cacheKey, { at: Date.now(), entries });
      return entries;
    },
  };
}

export type PredictionService = ReturnType<typeof createPredictionService>;
