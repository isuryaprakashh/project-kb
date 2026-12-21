import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { RunningServer } from '../src/server';
import { startTestServer } from './helpers';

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

function upgradeStatus(url: string): Promise<number> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
    ws.once('open', () => {
      ws.close();
      resolve(101);
    });
    ws.once('error', () => undefined);
  });
}

describe('/ws', () => {
  it('accepts a fan for a known match', async () => {
    expect(await upgradeStatus(`${base}/ws?matchId=demo&since=0`)).toBe(101);
  });

  it('refuses an unknown match with 404 and a bad since with 400', async () => {
    expect(await upgradeStatus(`${base}/ws?matchId=nope`)).toBe(404);
    expect(await upgradeStatus(`${base}/ws?matchId=demo&since=-3`)).toBe(400);
  });

  it('broadcasts to every fan of the match', async () => {
    const sockets = await Promise.all(
      Array.from({ length: 5 }, () => new Promise<WebSocket>((resolve) => {
        const ws = new WebSocket(`${base}/ws?matchId=demo`);
        ws.once('open', () => resolve(ws));
      })),
    );
    const received = sockets.map((ws) => new Promise((resolve) => ws.once('message', (d) => resolve(JSON.parse(d.toString())))));
    srv.ctx.hub.broadcast('demo', { type: 'commentary', matchId: 'demo', ballSeq: 1, text: 'test' });
    const all = await Promise.all(received);
    expect(all).toHaveLength(5);
    for (const m of all) expect(m).toMatchObject({ type: 'commentary', ballSeq: 1 });
    for (const ws of sockets) ws.close();
  });
});
