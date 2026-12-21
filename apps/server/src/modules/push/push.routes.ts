import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../../lib/context';
import { badRequest, parse, tooManyRequests } from '../../lib/errors';

// Only real browser push services: stops the server being used to POST to arbitrary hosts.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];
export const isPushEndpoint = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
};

const Subscription = z.object({
  subscription: z.object({
    endpoint: z.string().max(1000).refine(isPushEndpoint, 'endpoint must be a browser push service URL'),
    keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
  }),
});
const Unsubscribe = z.object({ endpoint: z.string().url().max(1000) });

export async function pushRoutes(app: FastifyInstance, { push, limiters }: AppContext): Promise<void> {
  app.get('/api/push/key', async () => ({ publicKey: push.publicKey }));

  app.post('/api/push/subscribe', async (req, reply) => {
    if (!push.publicKey) throw badRequest('Wicket alerts are not enabled on this server.');
    const wait = await limiters.subscribe.hit(req.ip);
    if (wait > 0) throw tooManyRequests(wait);
    await push.subscribe(parse(Subscription, req.body).subscription);
    return reply.code(201).send({ ok: true });
  });

  app.post('/api/push/unsubscribe', async (req) => {
    await push.unsubscribe(parse(Unsubscribe, req.body).endpoint);
    return { ok: true };
  });
}
