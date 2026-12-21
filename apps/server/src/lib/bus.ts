import type { ServerMessage } from '@krikbuzz/shared';
import type { RedisClients } from './redis';

/**
 * Where broadcasts travel. Locally a message goes straight to this instance's
 * sockets; with Redis it is published once and every instance (this one
 * included) delivers it to its own sockets. Redis keeps per-publisher order,
 * and only the simulator leader publishes balls, so balls stay in seq order.
 */
export interface Bus {
  readonly distributed: boolean;
  publish(matchId: string, message: ServerMessage): void;
  subscribe(handler: (matchId: string, message: ServerMessage) => void): void;
}

const CHANNEL = 'kb:events';

export function createBus(redis: RedisClients | null, log?: { warn(obj: unknown, msg?: string): void }): Bus {
  const handlers: ((matchId: string, message: ServerMessage) => void)[] = [];
  const deliver = (matchId: string, message: ServerMessage) => handlers.forEach((h) => h(matchId, message));

  if (!redis) {
    return { distributed: false, publish: deliver, subscribe: (h) => void handlers.push(h) };
  }

  // A lost message during a Redis blip is repaired by clients: they spot the seq gap and backfill.
  redis.sub.subscribe(CHANNEL).catch((err: unknown) => log?.warn(err, 'redis subscribe failed'));
  redis.sub.on('message', (_channel: string, raw: string) => {
    const { matchId, message } = JSON.parse(raw) as { matchId: string; message: ServerMessage };
    deliver(matchId, message);
  });
  return {
    distributed: true,
    publish: (matchId, message) => {
      redis.cmd.publish(CHANNEL, JSON.stringify({ matchId, message })).catch((err: unknown) => log?.warn(err, 'redis publish failed'));
    },
    subscribe: (h) => void handlers.push(h),
  };
}
