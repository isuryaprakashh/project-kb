import { Redis } from 'ioredis';

/**
 * Redis is optional: with one instance everything runs in memory. With
 * REDIS_URL set, instances share pub/sub (fan-out), rate limits and the
 * simulator leader lock. Pub/sub needs its own connection.
 */
export interface RedisClients {
  cmd: Redis;
  sub: Redis;
  close(): Promise<void>;
}

export function connectRedis(url: string | undefined, log: { warn(obj: unknown, msg?: string): void }): RedisClients | null {
  if (!url) return null;
  const options = { maxRetriesPerRequest: 2, lazyConnect: false };
  const cmd = new Redis(url, options);
  const sub = new Redis(url, options);
  // ioredis reconnects by itself; without listeners an outage would crash the process.
  cmd.on('error', (err) => log.warn(err, 'redis (commands) error'));
  sub.on('error', (err) => log.warn(err, 'redis (pub/sub) error'));
  return {
    cmd,
    sub,
    async close() {
      await Promise.allSettled([cmd.quit(), sub.quit()]);
    },
  };
}
