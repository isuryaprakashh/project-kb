import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import { DEMO_MATCH_ID, type Ball, type Delivery } from '@krikbuzz/shared';
import type { Config } from '../../config';
import type { Db } from '../../db/client';
import { balls, matches, overs } from '../../db/schema';
import type { Hub } from '../../ws/hub';
import { toBall } from '../matches/matches.service';
import { lockOver, scoreOver, voidUnfinishedOvers, type PredictionService } from '../predictions/predictions.service';
import { templateCommentary } from './commentary';
import { advance, createRng, newMatch, planDelivery, type Advance, type MatchState } from './engine';
import { ALL_PLAYERS } from './squads';

export interface SimulatorStatus {
  /** False while an admin has paused the demo (stored on the match, so it holds across instances). */
  running: boolean;
  intervalMs: number;
  edition: number;
  lastSeq: number;
}

export interface Simulator {
  /** Bowls one ball now and returns it as stored and broadcast. */
  bowl(): Promise<Ball>;
  /** Starts this instance's timer (the leader's job). */
  start(): void;
  stop(): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
  /** Ends the current match and starts a new edition. */
  restart(): Promise<void>;
  status(): Promise<SimulatorStatus>;
}

export interface SimulatorDeps {
  db: Db;
  hub: Hub;
  predictions: PredictionService;
  config: Pick<Config, 'DEMO_BALL_INTERVAL_MS' | 'DEMO_OVERS' | 'DEMO_SEED'>;
  log: { error(obj: unknown, msg?: string): void };
  /** Runs after each ball is committed and broadcast (AI commentary, summaries, push). Must not block. */
  onBall?(ball: Ball, result: Advance): void;
}

type MatchRow = typeof matches.$inferSelect;

/** Thrown when the match moved on since our state was built: reload and retry. */
class StaleState extends Error {}
const MAX_STALE_RETRIES = 5;

const surname = new Map(ALL_PLAYERS.map((p) => [p.id, p.name.split(' ').at(-1) ?? p.name]));
const nameOf = (id: string) => surname.get(id) ?? id;

const toDelivery = (b: Ball): Delivery => ({
  striker: b.striker,
  nonStriker: b.nonStriker,
  bowler: b.bowler,
  runsBat: b.runsBat,
  extra: b.extra,
  wicket: b.wicket,
});

/**
 * Drives the always-live demo match: one ball every interval, forever. It is
 * the only writer of balls, and calls are serialised so the timer and the
 * admin endpoint never bowl at the same moment.
 */
export function createSimulator({ db, hub, predictions, config, log, onBall }: SimulatorDeps): Simulator {
  const matchId = DEMO_MATCH_ID;
  const rng = createRng(config.DEMO_SEED ?? Date.now());
  let state: MatchState | null = null;
  /** The seq of the last ball `state` includes: if the match moved on elsewhere, reload. */
  let stateSeq = -1;
  let timer: NodeJS.Timeout | null = null;
  let running = false;
  let chain: Promise<unknown> = Promise.resolve();

  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };

  const matchRow = async (): Promise<MatchRow> => {
    const [match] = await db.select().from(matches).where(eq(matches.id, matchId));
    if (!match) throw new Error('demo match missing: run the seed');
    return match;
  };

  /**
   * Rebuild the match by replaying the engine over the stored balls: after a
   * restart, a leader change, or a ball bowled by another instance.
   */
  async function load(match: MatchRow): Promise<MatchState> {
    const stored = await db
      .select()
      .from(balls)
      .where(and(eq(balls.matchId, matchId), eq(balls.edition, match.edition)))
      .orderBy(asc(balls.seq));
    stateSeq = match.lastSeq;
    return stored.map(toBall).reduce((s, b) => advance(s, toDelivery(b)).state, newMatch(match.edition, match.formatOvers));
  }

  /**
   * Next edition: void any over left unfinished (a restart mid-match), bump the
   * counter, and keep only the previous edition's balls for replay. Pause state
   * is left as it is.
   */
  async function startEdition(): Promise<MatchState> {
    const m = await db.transaction(async (tx) => {
      await tx
        .update(overs)
        .set({ status: 'void' })
        .where(and(eq(overs.matchId, matchId), inArray(overs.status, ['open', 'locked'])));
      const [row] = await tx
        .update(matches)
        .set({ edition: sql`${matches.edition} + 1`, formatOvers: config.DEMO_OVERS })
        .where(eq(matches.id, matchId))
        .returning({ edition: matches.edition, lastSeq: matches.lastSeq });
      await tx.delete(balls).where(and(eq(balls.matchId, matchId), lt(balls.edition, row!.edition - 1)));
      return row!;
    });
    stateSeq = m.lastSeq;
    return newMatch(m.edition, config.DEMO_OVERS);
  }

  /** Stores one ball and its prediction side effects in a single transaction. */
  async function record(s: MatchState, d: Delivery, r: Advance): Promise<Ball> {
    const key = { matchId, edition: s.edition, innings: r.innings };
    const row = await db.transaction(async (tx) => {
      // Compare-and-set seq allocation: only succeeds if nobody else (another
      // instance, an admin call, a new edition) moved the match since `s` was
      // built. The row lock on matches also serialises concurrent writers.
      const [m] = await tx
        .update(matches)
        .set({ lastSeq: sql`${matches.lastSeq} + 1` })
        .where(and(eq(matches.id, matchId), eq(matches.lastSeq, stateSeq), eq(matches.edition, s.edition)))
        .returning({ seq: matches.lastSeq });
      if (!m) throw new StaleState();
      const [inserted] = await tx
        .insert(balls)
        .values({
          ...key,
          seq: m.seq,
          over: r.over,
          ballInOver: r.ballInOver,
          striker: d.striker,
          nonStriker: d.nonStriker,
          bowler: d.bowler,
          runsBat: d.runsBat,
          extraType: d.extra?.type ?? null,
          extraRuns: d.extra?.runs ?? 0,
          wicket: d.wicket,
          isLegal: r.isLegal,
          score: r.score,
          commentary: templateCommentary(d, nameOf, m.seq),
        })
        .returning();
      await lockOver(tx, { ...key, over: r.over });
      if (r.overCompleted) await scoreOver(tx, { ...key, over: r.over }, r.overRuns);
      if (r.inningsEnded) await voidUnfinishedOvers(tx, key);
      return inserted!;
    });

    const ball = toBall(row);
    hub.broadcast(matchId, { type: 'ball', ...ball });
    return ball;
  }

  async function bowlOnce(preloaded?: MatchRow): Promise<Ball> {
    const match = preloaded ?? (await matchRow());
    if (!state || match.lastSeq !== stateSeq || match.edition !== state.edition) state = await load(match);
    if (state.finished) state = await startEdition();
    const delivery = planDelivery(state, rng);
    const result = advance(state, delivery);
    const ball = await record(state, delivery, result);
    state = result.state;
    stateSeq = ball.seq;
    // Follow-up work runs in the background: a failure there never loses the ball.
    onBall?.(ball, result);
    if (result.overCompleted) {
      predictions
        .leaderboard(matchId, 10, true)
        .then((entries) => hub.broadcast(matchId, { type: 'leaderboard', matchId, entries }))
        .catch((err) => log.error(err, 'leaderboard broadcast failed'));
    }
    return ball;
  }

  /** Bowls, reloading and retrying if another writer moved the match on meanwhile. */
  async function bowlNow(preloaded?: MatchRow): Promise<Ball> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await bowlOnce(attempt === 1 ? preloaded : undefined);
      } catch (err) {
        if (!(err instanceof StaleState) || attempt === MAX_STALE_RETRIES) throw err;
        state = null;
      }
    }
  }

  const bowl = () => serial(() => bowlNow());

  // Each start() begins a new generation; ticks from an older one stop at once.
  let generation = 0;

  function schedule(gen: number, delayMs: number): void {
    timer = setTimeout(async () => {
      if (!running || gen !== generation) return;
      const started = Date.now();
      try {
        await serial(async () => {
          if (!running || gen !== generation) return;
          const match = await matchRow();
          // Paused by an admin (possibly on another instance): skip this tick.
          if (match.status !== 'paused') await bowlNow(match);
        });
      } catch (err) {
        log.error(err, 'simulator failed to bowl');
      }
      if (running && gen === generation) schedule(gen, Math.max(0, config.DEMO_BALL_INTERVAL_MS - (Date.now() - started)));
    }, delayMs);
  }

  const setStatus = (status: 'live' | 'paused') =>
    db.update(matches).set({ status }).where(eq(matches.id, matchId)).then(() => undefined);

  const start = () => {
    if (running) return;
    running = true;
    generation += 1;
    schedule(generation, config.DEMO_BALL_INTERVAL_MS);
  };

  const stop = () => {
    running = false;
    generation += 1;
    if (timer) clearTimeout(timer);
    timer = null;
  };

  return {
    bowl,
    start,
    stop,
    pause: () => setStatus('paused'),
    resume: () => setStatus('live'),
    restart: () =>
      serial(async () => {
        state = await startEdition();
      }),
    async status() {
      const m = await matchRow();
      return { running: m.status !== 'paused', intervalMs: config.DEMO_BALL_INTERVAL_MS, edition: m.edition, lastSeq: m.lastSeq };
    },
  };
}
