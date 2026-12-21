import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

/**
 * Exactly one instance runs the simulator. Without Redis this instance is the
 * leader. With Redis, instances race for a key with a TTL; the holder renews
 * it, and if it dies the key expires and another instance takes over.
 */
export interface Leadership {
  isLeader(): boolean;
  stop(): Promise<void>;
}

const KEY = 'kb:simulator-leader';
const RENEW = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('PEXPIRE', KEYS[1], ARGV[2]) else return 0 end`;
const RELEASE = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end`;

export function electLeader(
  redis: Redis | null,
  onChange: (leader: boolean) => void,
  { ttlMs = 10_000, renewMs = 3_000 } = {},
): Leadership {
  if (!redis) {
    onChange(true);
    return { isLeader: () => true, stop: async () => undefined };
  }

  const id = randomUUID();
  let leader = false;
  const set = (next: boolean) => {
    if (next !== leader) {
      leader = next;
      onChange(next);
    }
  };

  const tick = async () => {
    try {
      if (leader) set((await redis.eval(RENEW, 1, KEY, id, ttlMs)) === 1);
      else set((await redis.set(KEY, id, 'PX', ttlMs, 'NX')) === 'OK');
    } catch {
      set(false); // can't prove we hold the lock: stand down
    }
  };
  // Chained, never overlapping: a slow Redis call can't make two ticks disagree.
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const loop = async () => {
    await tick();
    if (!stopped) {
      timer = setTimeout(() => void loop(), renewMs);
      timer.unref();
    }
  };
  void loop();

  return {
    isLeader: () => leader,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      if (leader) await redis.eval(RELEASE, 1, KEY, id).catch(() => undefined);
      set(false);
    },
  };
}
