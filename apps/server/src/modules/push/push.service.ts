import { eq } from 'drizzle-orm';
import { sendNotification, setVapidDetails } from 'web-push';
import type { Ball } from '@krikbuzz/shared';
import type { Config } from '../../config';
import type { Db } from '../../db/client';
import { pushSubscriptions } from '../../db/schema';

const PUSH_BATCH = 50;

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/**
 * Wicket alerts over Web Push. Off unless VAPID keys are configured
 * (`npx web-push generate-vapid-keys`). Subscriptions that the push service
 * reports gone (404/410) are deleted.
 */
export function createPushService(db: Db, config: Pick<Config, 'VAPID_PUBLIC_KEY' | 'VAPID_PRIVATE_KEY' | 'VAPID_SUBJECT'>) {
  const enabled = Boolean(config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY);
  if (enabled) setVapidDetails(config.VAPID_SUBJECT, config.VAPID_PUBLIC_KEY!, config.VAPID_PRIVATE_KEY!);

  const remove = (endpoint: string) => db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));

  async function broadcast(payload: { title: string; body: string; url: string; tag: string }): Promise<void> {
    const subs = await db.select().from(pushSubscriptions);
    const data = JSON.stringify(payload);
    // In batches with a timeout, so a slow push service can't pile up sockets.
    for (let i = 0; i < subs.length; i += PUSH_BATCH) {
      await Promise.allSettled(
        subs.slice(i, i + PUSH_BATCH).map((s) =>
          sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, data, { TTL: 60, timeout: 5000 }).catch(
            async (err: { statusCode?: number }) => {
              if (err.statusCode === 404 || err.statusCode === 410) await remove(s.endpoint);
            },
          ),
        ),
      );
    }
  }

  return {
    publicKey: enabled ? config.VAPID_PUBLIC_KEY! : null,

    async subscribe(sub: PushSubscriptionInput): Promise<void> {
      const values = { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth };
      await db.insert(pushSubscriptions).values(values).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
    },

    async unsubscribe(endpoint: string): Promise<void> {
      await remove(endpoint);
    },

    /** Fire-and-forget from the simulator. */
    onWicket(ball: Ball, nameOf: (id: string) => string): void {
      if (!enabled || !ball.wicket) return;
      void broadcast({
        title: `WICKET · ${nameOf(ball.wicket.playerOut)} out`,
        body: `${ball.wicket.kind} · ${ball.score.runs}/${ball.score.wickets} after ${ball.score.overs} overs`,
        url: '/',
        tag: 'wicket',
      }).catch(() => undefined);
    },
  };
}

export type PushService = ReturnType<typeof createPushService>;
