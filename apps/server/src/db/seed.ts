import { eq } from 'drizzle-orm';
import { DEMO_MATCH_ID } from '@krikbuzz/shared';
import { hashPassword } from '../lib/password';
import type { Config } from '../config';
import type { Db } from './client';
import { ALL_PLAYERS, TEAM_A, TEAM_B } from '../modules/simulator/squads';
import { matches, players, users } from './schema';

/** Idempotent: safe to run on every boot. */
export async function seed(db: Db, config: Pick<Config, 'ADMIN_EMAIL' | 'ADMIN_PASSWORD' | 'DEMO_OVERS'>): Promise<void> {
  await db
    .insert(matches)
    .values({
      id: DEMO_MATCH_ID,
      title: `${TEAM_A.name} vs ${TEAM_B.name}`,
      teamA: TEAM_A.name,
      teamB: TEAM_B.name,
      formatOvers: config.DEMO_OVERS,
      status: 'live',
    })
    .onConflictDoNothing();

  await db
    .insert(players)
    .values(
      // Team A's batting order, then team B's.
      ALL_PLAYERS.map((p, i) => ({ ...p, matchId: DEMO_MATCH_ID, battingPosition: i + 1 })),
    )
    .onConflictDoNothing();

  if (config.ADMIN_EMAIL && config.ADMIN_PASSWORD) {
    const email = config.ADMIN_EMAIL.toLowerCase();
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    // Env is the source of truth: an existing account with this email gets the
    // admin role *and* the env password, so nobody can pre-register it.
    const passwordHash = await hashPassword(config.ADMIN_PASSWORD);
    if (existing.length === 0) {
      await db.insert(users).values({ email, name: 'Admin', role: 'admin', passwordHash });
    } else {
      await db.update(users).set({ role: 'admin', passwordHash }).where(eq(users.email, email));
    }
  }
}
