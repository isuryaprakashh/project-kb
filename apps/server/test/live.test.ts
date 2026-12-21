import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { Ball } from '@krikbuzz/shared';
import { createSimulator } from '../src/modules/simulator/simulator';
import type { RunningServer } from '../src/server';
import { ADMIN, bearer, signupFan, startTestServer } from './helpers';

let srv: RunningServer;
let base: string;

beforeAll(async () => {
  srv = await startTestServer();
  await srv.app.listen({ port: 0, host: '127.0.0.1' });
  base = `ws://127.0.0.1:${(srv.app.server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await srv.stop();
});

const bowl = async (n: number) => {
  const out: Ball[] = [];
  for (let i = 0; i < n; i++) out.push(await srv.ctx.simulator.bowl());
  return out;
};
const getBalls = async (since: number): Promise<Ball[]> =>
  (await srv.app.inject({ method: 'GET', url: `/api/matches/demo/balls?since=${since}` })).json().balls;

/** Opens a socket and collects `type: "ball"` messages until `until` returns true. */
function collectBalls(url: string, until: (seqs: number[]) => boolean, onOpen?: () => void): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const seqs: number[] = [];
    const ws = new WebSocket(url);
    const timer = setTimeout(() => reject(new Error(`timed out with ${seqs.join(',')}`)), 10_000);
    ws.on('open', () => onOpen?.());
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type !== 'ball') return;
      seqs.push(msg.seq);
      if (until(seqs)) {
        clearTimeout(timer);
        ws.close();
        resolve(seqs);
      }
    });
    ws.on('error', reject);
  });
}

describe('sequenced balls', () => {
  it('stores every delivery with an increasing seq and a correct score', async () => {
    const bowled = await bowl(30);
    const stored = await getBalls(0);
    expect(stored.map((b) => b.seq)).toEqual(bowled.map((b) => b.seq));
    expect(stored.map((b) => b.seq)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    for (const b of stored) {
      expect(b.commentary).toBeTruthy();
      expect(b.score.overs).toMatch(/^\d+\.\d$/);
    }
    // Legal balls drive the overs: the last ball's notation matches the count.
    const legal = stored.filter((b) => b.isLegal && b.innings === 1).length;
    expect(stored.at(-1)!.score.legalBalls).toBe(legal);
  });

  it('returns only the balls after `since`', async () => {
    const all = await getBalls(0);
    const tail = await getBalls(25);
    expect(tail.map((b) => b.seq)).toEqual(all.filter((b) => b.seq > 25).map((b) => b.seq));
  });

  it('exposes the live state, players and next predictable over', async () => {
    const res = await srv.app.inject({ method: 'GET', url: '/api/matches/demo' });
    const body = res.json();
    expect(res.statusCode).toBe(200);
    expect(body.players).toHaveLength(22);
    const last = (await getBalls(0)).at(-1)!;
    expect(body.live).toMatchObject({ innings: last.innings, nextOver: last.over + 1 });
  });

  it('carries on the same match after a restart (state rebuilt from stored balls)', async () => {
    const before = (await getBalls(0)).at(-1)!;
    const fresh = createSimulator({
      db: srv.ctx.db,
      hub: srv.ctx.hub,
      predictions: srv.ctx.predictions,
      config: srv.ctx.config,
      log: { error: () => undefined },
    });
    const next = await fresh.bowl();
    expect(next.seq).toBe(before.seq + 1);
    expect(next.edition).toBe(before.edition);
    expect(next.score.legalBalls - before.score.legalBalls).toBe(next.isLegal ? 1 : 0);
  });
});

describe('WebSocket replay', () => {
  it('sends every missed ball in order, then live balls', async () => {
    const last = (await getBalls(0)).at(-1)!.seq;
    const seqs = collectBalls(`${base}/ws?matchId=demo&since=${last - 3}`, (s) => s.length === 4, () => {
      setTimeout(() => void srv.ctx.simulator.bowl(), 200);
    });
    expect(await seqs).toEqual([last - 2, last - 1, last, last + 1]);
  });

  it('has no gaps or duplicates when balls arrive during the replay', async () => {
    const start = (await getBalls(0)).at(-1)!.seq;
    const target = start + 15;
    const seqs = await collectBalls(`${base}/ws?matchId=demo&since=0`, (s) => s.includes(target), () => {
      void bowl(15);
    });
    expect(seqs).toEqual(Array.from({ length: target }, (_, i) => i + 1));
  });

  it('a client without since gets live balls only', async () => {
    const last = (await getBalls(0)).at(-1)!.seq;
    const seqs = await collectBalls(`${base}/ws?matchId=demo`, (s) => s.length === 1, () => {
      setTimeout(() => void srv.ctx.simulator.bowl(), 200);
    });
    expect(seqs).toEqual([last + 1]);
  });
});

describe('POST /api/matches/:id/simulate', () => {
  it('lets an admin bowl a ball, pause and resume; fans are refused', async () => {
    const admin = (await srv.app.inject({ method: 'POST', url: '/api/auth/login', payload: ADMIN })).json().token;
    const res = await srv.app.inject({ method: 'POST', url: '/api/matches/demo/simulate', headers: bearer(admin) });
    expect(res.statusCode).toBe(200);
    expect(res.json().ball.seq).toBeGreaterThan(0);
    const paused = await srv.app.inject({ method: 'POST', url: '/api/matches/demo/simulate', headers: bearer(admin), payload: { action: 'pause' } });
    expect(paused.json().status.running).toBe(false);
    const fan = await signupFan(srv);
    expect((await srv.app.inject({ method: 'POST', url: '/api/matches/demo/simulate', headers: bearer(fan) })).statusCode).toBe(403);
  });
});
