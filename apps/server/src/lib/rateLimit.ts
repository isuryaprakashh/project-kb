import type { Redis } from 'ioredis';

/**
 * Sliding-window limiter: at most `limit` hits per `windowMs` per key.
 * In memory for one instance; in Redis (same behaviour) when instances share it.
 */
export interface RateLimiter {
  /** Seconds until a hit would be allowed (0 = allowed now). Records nothing. */
  check(key: string): Promise<number>;
  /** Records a hit if allowed. Resolves 0 if recorded, else seconds to wait. */
  hit(key: string): Promise<number>;
}

export function createRateLimiter(limit: number, windowMs: number, redis?: Redis | null): RateLimiter {
  return redis ? redisLimiter(redis, limit, windowMs) : memoryLimiter(limit, windowMs);
}

export function memoryLimiter(limit: number, windowMs: number, clock: () => number = Date.now): RateLimiter {
  const hits = new Map<string, number[]>();
  const recent = (key: string, now: number) => (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  const waitFor = (times: number[], now: number) =>
    times.length < limit ? 0 : Math.max(1, Math.ceil((times[0]! + windowMs - now) / 1000));

  // Forget idle keys so the map doesn't grow with every visitor.
  const sweep = setInterval(() => {
    const now = clock();
    for (const [key, times] of hits) if (times.every((t) => now - t >= windowMs)) hits.delete(key);
  }, windowMs);
  sweep.unref();

  return {
    async check(key) {
      const now = clock();
      return waitFor(recent(key, now), now);
    },
    async hit(key) {
      const now = clock();
      const times = recent(key, now);
      const wait = waitFor(times, now);
      if (wait === 0) times.push(now);
      hits.set(key, times);
      return wait;
    },
  };
}

// One atomic step: drop old hits, count, optionally record. Returns seconds to wait.
const SLIDING_WINDOW = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, tonumber(ARGV[1]) - tonumber(ARGV[2]))
local n = redis.call('ZCARD', KEYS[1])
if n >= tonumber(ARGV[3]) then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return math.max(1, math.ceil((tonumber(oldest[2]) + tonumber(ARGV[2]) - tonumber(ARGV[1])) / 1000))
end
if ARGV[4] == '1' then
  redis.call('ZADD', KEYS[1], ARGV[1], ARGV[5])
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0`;

/** Shared across instances. If Redis is unreachable it falls back to this instance's memory, so requests never 500. */
function redisLimiter(redis: Redis, limit: number, windowMs: number): RateLimiter {
  const fallback = memoryLimiter(limit, windowMs);
  let counter = 0;
  const run = async (key: string, record: boolean) => {
    const now = Date.now();
    const member = `${now}-${process.pid}-${(counter += 1)}`;
    try {
      return Number(await redis.eval(SLIDING_WINDOW, 1, `kb:rl:${key}`, now, windowMs, limit, record ? '1' : '0', member));
    } catch {
      return record ? fallback.hit(key) : fallback.check(key);
    }
  };
  return { check: (key) => run(key, false), hit: (key) => run(key, true) };
}
