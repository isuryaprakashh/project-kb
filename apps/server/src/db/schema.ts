import { BUCKETS, type ExtraType, type ScoreSummary, type Wicket } from '@krikbuzz/shared';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

export const roleEnum = pgEnum('role', ['fan', 'admin']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Always stored lower-cased. */
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  role: roleEnum('role').notNull().default('fan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const matches = pgTable('matches', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  teamA: text('team_a').notNull(),
  teamB: text('team_b').notNull(),
  formatOvers: integer('format_overs').notNull().default(20),
  /** `paused` stops the demo simulator on whichever instance leads it. */
  status: text('status', { enum: ['scheduled', 'live', 'paused', 'finished'] }).notNull().default('scheduled'),
  /** Goes up by one each time the always-live demo match restarts. */
  edition: integer('edition').notNull().default(1),
  /** Last ball seq handed out: `UPDATE … SET last_seq = last_seq + 1 RETURNING` allocates the next one atomically. */
  lastSeq: integer('last_seq').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const players = pgTable('players', {
  id: text('id').primaryKey(),
  matchId: text('match_id')
    .notNull()
    .references(() => matches.id),
  team: text('team').notNull(),
  name: text('name').notNull(),
  battingPosition: integer('batting_position').notNull(),
});

/**
 * Every delivery, sequenced per match. `seq` never resets, so a client's
 * `since` stays valid across innings and demo restarts.
 */
export const balls = pgTable(
  'balls',
  {
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id),
    seq: integer('seq').notNull(),
    edition: integer('edition').notNull(),
    innings: integer('innings').notNull(),
    over: integer('over').notNull(),
    ballInOver: integer('ball_in_over').notNull(),
    striker: text('striker').notNull(),
    nonStriker: text('non_striker').notNull(),
    bowler: text('bowler').notNull(),
    runsBat: integer('runs_bat').notNull().default(0),
    extraType: text('extra_type').$type<ExtraType>(),
    extraRuns: integer('extra_runs').notNull().default(0),
    wicket: jsonb('wicket').$type<Wicket | null>(),
    isLegal: boolean('is_legal').notNull(),
    /** Score after this ball, so a client never has to recompute it. */
    score: jsonb('score').$type<ScoreSummary>().notNull(),
    commentary: text('commentary'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.seq] })],
);

/** One row per over: locked when its first ball is bowled, scored when it ends. */
export const overs = pgTable(
  'overs',
  {
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id),
    edition: integer('edition').notNull(),
    innings: integer('innings').notNull(),
    over: integer('over').notNull(),
    status: text('status', { enum: ['open', 'locked', 'scored', 'void'] }).notNull().default('open'),
    runs: integer('runs'),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    scoredAt: timestamp('scored_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.edition, t.innings, t.over] })],
);

export const predictions = pgTable(
  'predictions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id),
    edition: integer('edition').notNull(),
    innings: integer('innings').notNull(),
    over: integer('over').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    bucket: text('bucket', { enum: BUCKETS }).notNull(),
    points: integer('points'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One prediction per fan per over, enforced by the database.
    unique('predictions_one_per_over').on(t.matchId, t.edition, t.innings, t.over, t.userId),
    index('predictions_match_user_idx').on(t.matchId, t.userId),
  ],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    text: text('text').notNull(),
    status: text('status', { enum: ['allowed', 'blocked'] }).notNull(),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('chat_match_created_idx').on(t.matchId, t.createdAt)],
);

/** AI (or template) summary written when an innings ends. */
export const inningsSummaries = pgTable(
  'innings_summaries',
  {
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id),
    edition: integer('edition').notNull(),
    innings: integer('innings').notNull(),
    summary: text('summary').notNull(),
    highlights: jsonb('highlights').$type<{ seq: number | null; text: string }[]>().notNull(),
    source: text('source', { enum: ['llm', 'template'] }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.edition, t.innings] })],
);

/** Browsers that asked for wicket alerts (Web Push). */
export const pushSubscriptions = pgTable('push_subscriptions', {
  endpoint: text('endpoint').primaryKey(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
