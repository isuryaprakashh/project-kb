import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import type { ServerMessage } from '@krikbuzz/shared';
import { createBus } from '../src/lib/bus';
import { electLeader } from '../src/lib/leader';
import type { RedisClients } from '../src/lib/redis';

/** Just enough of Redis for the bus and the leader lock, shared by "instances". */
function fakeRedis() {
  const store = new Map<string, string>();
  const broker = new EventEmitter();
  const client = () => {
    const sub = Object.assign(new EventEmitter(), {
      subscribe: async (channel: string) => void broker.on(channel, (raw: string) => sub.emit('message', channel, raw)),
    });
    const cmd = {
      publish: async (channel: string, raw: string) => void broker.emit(channel, raw),
      set: async (key: string, value: string, _px: string, _ttl: number, _nx: string) => {
        if (store.has(key)) return null;
        store.set(key, value);
        return 'OK';
      },
      eval: async (script: string, _n: number, key: string, id: string) => {
        if (store.get(key) !== id) return 0;
        if (script.includes("'DEL'")) store.delete(key);
        return 1;
      },
    };
    return { cmd, sub, close: async () => undefined } as unknown as RedisClients;
  };
  return { client };
}

describe('G1: two instances', () => {
  it('a message published on one instance reaches sockets on both', () => {
    const redis = fakeRedis();
    const a = createBus(redis.client());
    const b = createBus(redis.client());
    const got: string[] = [];
    a.subscribe((m) => got.push(`a:${m}`));
    b.subscribe((m) => got.push(`b:${m}`));
    const msg = { type: 'commentary', matchId: 'demo', ballSeq: 1, text: 'hi' } as ServerMessage;
    a.publish('demo', msg);
    expect(got.sort()).toEqual(['a:demo', 'b:demo']);
  });

  it('exactly one instance leads the simulator, and another takes over when it stops', async () => {
    const redis = fakeRedis();
    const states = { a: false, b: false };
    const a = electLeader(redis.client().cmd, (l) => (states.a = l), { renewMs: 20 });
    await new Promise((r) => setTimeout(r, 10));
    const b = electLeader(redis.client().cmd, (l) => (states.b = l), { renewMs: 20 });
    await new Promise((r) => setTimeout(r, 50));
    expect(states).toEqual({ a: true, b: false });
    await a.stop();
    await new Promise((r) => setTimeout(r, 60));
    expect(states).toEqual({ a: false, b: true });
    await b.stop();
  });

  it('without Redis the single instance is the leader and the bus is local', () => {
    let leader = false;
    electLeader(null, (l) => (leader = l));
    expect(leader).toBe(true);
    expect(createBus(null).distributed).toBe(false);
  });
});
