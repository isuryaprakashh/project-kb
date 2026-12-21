import { and, eq } from 'drizzle-orm';
import type { Ball } from '@krikbuzz/shared';
import type { Db } from '../../db/client';
import { balls } from '../../db/schema';
import type { Llm } from '../../lib/llm';
import type { Hub } from '../../ws/hub';
import { ballLabel, outcomeText } from './facts';
import { isGrounded } from './grounding';

const SYSTEM = `You are a live cricket commentator. Write ONE vivid line (at most 20 words) about this delivery.
Use only the data given: no statistics, totals, milestones, records or names that are not in it. Plain text, no quotes, no emoji.`;

/**
 * AI commentary, never blocking the feed: each ball is stored and broadcast
 * with a template line first; this then asks the LLM for a better line and, if
 * it passes the number check, replaces the text and pushes a `commentary` message.
 */
export function createCommentator(deps: { db: Db; hub: Hub; llm: Llm; nameOf: (id: string) => string; distributed: boolean }) {
  const { db, hub, llm, nameOf } = deps;
  let inFlight = 0;
  const MAX_IN_FLIGHT = 2; // if the LLM is slow, skip balls rather than fall behind the match

  async function generate(ball: Ball): Promise<void> {
    const data = {
      ball: ballLabel(ball),
      bowler: nameOf(ball.bowler),
      batter: nameOf(ball.striker),
      outcome: outcomeText(ball),
      ...(ball.wicket ? { out: nameOf(ball.wicket.playerOut), ...(ball.wicket.fielder ? { fielder: nameOf(ball.wicket.fielder) } : {}) } : {}),
      scoreAfter: `${ball.score.runs}/${ball.score.wickets} after ${ball.score.overs} overs`,
      ...(ball.score.target !== undefined ? { target: ball.score.target } : {}),
    };
    const line = (await llm.complete({ system: SYSTEM, user: JSON.stringify(data), tier: 'fast', timeoutMs: 3000, maxTokens: 60 }))
      ?.replace(/^["']|["']$/g, '')
      .trim();
    if (!line || line.length > 200 || !isGrounded(line, data)) return; // keep the template line

    const updated = await db
      .update(balls)
      .set({ commentary: line })
      .where(and(eq(balls.matchId, ball.matchId), eq(balls.seq, ball.seq)))
      .returning({ seq: balls.seq });
    if (updated.length === 0) return; // ball pruned meanwhile
    hub.broadcast(ball.matchId, { type: 'commentary', matchId: ball.matchId, ballSeq: ball.seq, text: line });
  }

  return {
    onBall(ball: Ball): void {
      // Save the free-tier quota: only when someone is watching (always, across instances).
      const watched = deps.distributed || hub.watchers(ball.matchId) > 0;
      if (!llm.enabled || !watched || inFlight >= MAX_IN_FLIGHT) return;
      inFlight += 1;
      generate(ball)
        .catch(() => undefined)
        .finally(() => (inFlight -= 1));
    },
  };
}
