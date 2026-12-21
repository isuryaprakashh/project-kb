import { eq } from 'drizzle-orm';
import type { PublicUser } from '@krikbuzz/shared';
import type { Db } from '../../db/client';
import { users } from '../../db/schema';
import { conflict, isUniqueViolation, unauthorized } from '../../lib/errors';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../../lib/password';
import type { TokenService } from '../../lib/tokens';

type UserRow = typeof users.$inferSelect;

export interface AuthResult {
  token: string;
  user: PublicUser;
}

export const INVALID_CREDENTIALS = 'invalid_credentials';

const toPublicUser = (u: UserRow): PublicUser => ({ id: u.id, email: u.email, name: u.name, role: u.role });

export function createAuthService(db: Db, tokens: TokenService) {
  const issue = async (u: UserRow): Promise<AuthResult> => ({
    token: await tokens.sign({ sub: u.id, role: u.role, name: u.name }),
    user: toPublicUser(u),
  });

  return {
    /** Always creates a fan: the admin role is only ever seeded from env. */
    async signup(input: { email: string; password: string; name: string }): Promise<AuthResult> {
      try {
        const [created] = await db
          .insert(users)
          .values({ email: input.email, name: input.name, role: 'fan', passwordHash: await hashPassword(input.password) })
          .returning();
        return issue(created!);
      } catch (err) {
        if (isUniqueViolation(err)) throw conflict('email_taken', 'An account with this email already exists.');
        throw err;
      }
    },

    /** Same error and same timing whether the email or the password is wrong. */
    async login(input: { email: string; password: string }): Promise<AuthResult> {
      const [user] = await db.select().from(users).where(eq(users.email, input.email));
      const ok = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || !ok) throw unauthorized('Email or password is wrong.', INVALID_CREDENTIALS);
      return issue(user);
    },

    async getUser(id: string): Promise<PublicUser> {
      const [user] = await db.select().from(users).where(eq(users.id, id));
      if (!user) throw unauthorized('Account no longer exists.');
      return toPublicUser(user);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
