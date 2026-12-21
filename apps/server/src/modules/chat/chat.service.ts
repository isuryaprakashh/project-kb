import { and, desc, eq } from 'drizzle-orm';
import type { ChatMessage } from '@krikbuzz/shared';
import type { Db } from '../../db/client';
import { chatMessages, users } from '../../db/schema';
import { HttpError, tooManyRequests } from '../../lib/errors';
import type { RateLimiter } from '../../lib/rateLimit';
import type { Hub } from '../../ws/hub';
import type { MatchService } from '../matches/matches.service';
import type { Verdict } from './moderation';

export interface ChatDeps {
  db: Db;
  hub: Hub;
  matches: MatchService;
  limiter: RateLimiter;
  moderate: (text: string) => Promise<Verdict>;
}

export function createChatService({ db, hub, matches, limiter, moderate }: ChatDeps) {
  return {
    /**
     * Rate limit (every attempt counts, blocked ones too) → moderation → store
     * → broadcast. Blocked messages are stored for audit and answered with 422.
     */
    async send(user: { id: string; name: string }, matchId: string, text: string): Promise<ChatMessage> {
      await matches.get(matchId);
      const wait = await limiter.hit(`chat:${user.id}`);
      if (wait > 0) throw tooManyRequests(wait, `Slow down: 5 messages per 10 seconds. Try again in ${wait}s.`);

      const verdict = await moderate(text);
      const [row] = await db
        .insert(chatMessages)
        .values({ matchId, userId: user.id, text, status: verdict.allowed ? 'allowed' : 'blocked', reason: verdict.allowed ? null : verdict.reason })
        .returning();
      if (!verdict.allowed) {
        throw new HttpError(422, 'message_blocked', `Blocked by moderation: ${verdict.reason}.`, { reason: verdict.reason });
      }

      const message: ChatMessage = { id: row!.id, matchId, user, text, ts: row!.createdAt.toISOString() };
      hub.broadcast(matchId, { type: 'chat', ...message });
      return message;
    },

    /** The latest allowed messages, oldest first. */
    async recent(matchId: string, limit = 50): Promise<ChatMessage[]> {
      await matches.get(matchId);
      const rows = await db
        .select({ m: chatMessages, name: users.name })
        .from(chatMessages)
        .innerJoin(users, eq(users.id, chatMessages.userId))
        .where(and(eq(chatMessages.matchId, matchId), eq(chatMessages.status, 'allowed')))
        .orderBy(desc(chatMessages.createdAt))
        .limit(limit);
      return rows.reverse().map(({ m, name }) => ({
        id: m.id,
        matchId: m.matchId,
        user: { id: m.userId, name },
        text: m.text,
        ts: m.createdAt.toISOString(),
      }));
    },
  };
}
