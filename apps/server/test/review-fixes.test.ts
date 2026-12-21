import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { foldInnings, summarize, type Ball, type ServerMessage } from '@krikbuzz/shared';
import type { Bus } from '../src/lib/bus';
import { createBus } from '../src/lib/bus';
import { createRateLimiter } from '../src/lib/rateLimit';
import type { RedisClients } from '../src/lib/redis';
import { answerByRules } from '../src/modules/ai/ask.service';
import { buildFacts } from '../src/modules/ai/facts';
import { isGrounded } from '../src/modules/ai/grounding';
import { createSummaryService } from '../src/modules/ai/summaries.service';
import { isPushEndpoint } from '../src/modules/push/push.routes';
import { createSimulator } from '../src/modules/simulator/simulator';
import type { RunningServer } from '../src/server';
import { attachHub } from '../src/ws/hub';
import { fakeLlm, startTestServer } from './helpers';

let srv: RunningServer;
beforeAll(async () => {
  srv = await startTestServer();
  for (let i = 0; i < 20; i++) await srv.ctx.simulator.bowl();
});
afterAll(async () => {
  await srv.stop();
});

const fakeBall = (seq: number) => ({ type: 'ball', seq, matchId: 'demo' }) as unknown as Ball;

describe('WebSocket never sends a seq twice', () => {
  it('drops a live copy of a ball the replay already sent (bus delivery after the DB read)', async () => {
    const handlers: ((m: string, msg: ServerMessage) => void)[] = [];
    const bus: Bus = { distributed: true, publish: () => undefined, subscribe: (h) => void handlers.push(h) };
    const http = createHttpServer();
    const hub = attachHub(http, { bus, matchExists: async () => true, ballsSince: async () => [fakeBall(2), fakeBall(3)] });
    await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
    const port = (http.address() as AddressInfo).port;

    const seqs: number[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=1`);
    ws.on('message', (raw) => seqs.push(JSON.parse(raw.toString()).seq));
    await new Promise((r) => ws.on('open', r));
    await new Promise((r) => setTimeout(r, 50)); // replay done, socket live
    handlers.forEach((h) => h('demo', { ...fakeBall(3), type: 'ball' } as ServerMessage)); // late duplicate from Redis
    handlers.forEach((h) => h('demo', { ...fakeBall(4), type: 'ball' } as ServerMessage));
    await new Promise((r) => setTimeout(r, 50));
    expect(seqs).toEqual([2, 3, 4]);
    ws.close();
    await hub.close();
    http.close();
  });
});

describe('two writers (e.g. admin call on the non-leader instance)', () => {
  it('keeps seq contiguous and every stored score consistent', async () => {
    const other = createSimulator({ db: srv.ctx.db, hub: srv.ctx.hub, predictions: srv.ctx.predictions, config: srv.ctx.config, log: { error: () => undefined } });
    await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? other : srv.ctx.simulator).bowl()));
    const all: Ball[] = await srv.ctx.matches.ballsSince('demo', 0);
    expect(all.map((b) => b.seq)).toEqual(all.map((_, i) => i + 1));
    for (let i = 0; i < all.length; i++) {
      const b = all[i]!;
      const sameInnings = all.slice(0, i + 1).filter((x) => x.edition === b.edition && x.innings === b.innings);
      expect(b.score.runs).toBe(summarize(foldInnings(sameInnings), { maxOvers: 20, target: b.score.target }).runs);
    }
  });
});

describe('AI guardrails', () => {
  it('catches number words, non-ASCII digits and empty answers; the question is no source', () => {
    const facts = { runs: 58, balls: 37 };
    expect(isGrounded('He brought up his fifty', facts)).toBe(false);
    expect(isGrounded('A century for Mehta', facts)).toBe(false);
    expect(isGrounded('Mehta has ９９９ runs', facts)).toBe(false);
    expect(isGrounded('Mehta has ٥٨ runs', facts)).toBe(false);
    expect(isGrounded('   ', facts)).toBe(false);
    expect(isGrounded('Mehta hit a four and a six', facts)).toBe(true); // cricket nouns, not counts
    expect(isGrounded('Mehta has 58 off 37', facts)).toBe(true);
  });

  it('rules refuse questions they would otherwise answer wrongly', async () => {
    const { match, players } = await srv.ctx.matches.detail('demo');
    const facts = buildFacts(match, players, await srv.ctx.matches.ballsOfEdition('demo', match.edition));
    for (const q of [
      'What was the score after four overs?',
      'Who has the most wickets in IPL history?',
      'How many sixes will be hit in the next over?',
      'What happened in the sixth over?',
      `How many fours did ${players[0]!.name.split(' ')[1]} hit?`,
    ]) {
      expect(answerByRules(q, facts), q).toBeNull();
    }
  });

  it('a malformed LLM summary falls back to the template instead of losing it', async () => {
    const { match } = await srv.ctx.matches.detail('demo');
    const svc = createSummaryService({
      db: srv.ctx.db,
      matches: srv.ctx.matches,
      hub: srv.ctx.hub,
      llm: fakeLlm(() => JSON.stringify({ summary: 'ok', highlights: [null, null, null] })),
    });
    const out = await svc.generate('demo', match.edition, 1);
    expect(out!.source).toBe('template');
    expect(out!.highlights).toHaveLength(3);
  });
});

describe('push endpoint allowlist', () => {
  it('accepts browser push services only (no SSRF to arbitrary hosts)', () => {
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(isPushEndpoint('https://10.0.0.5:6379/')).toBe(false);
    expect(isPushEndpoint('http://fcm.googleapis.com/x')).toBe(false);
    expect(isPushEndpoint('https://fcm.googleapis.com.evil.com/x')).toBe(false);
  });
});

describe('Redis outage', () => {
  it('publishing and rate limiting keep working when Redis calls fail', async () => {
    const down = { cmd: { publish: async () => { throw new Error('down'); }, eval: async () => { throw new Error('down'); } }, sub: { subscribe: async () => { throw new Error('down'); }, on: () => undefined } } as unknown as RedisClients;
    const bus = createBus(down, { warn: () => undefined });
    expect(() => bus.publish('demo', { type: 'commentary', matchId: 'demo', ballSeq: 1, text: 'x' })).not.toThrow();
    const limiter = createRateLimiter(1, 10_000, down.cmd);
    expect(await limiter.hit('k')).toBe(0); // falls back to memory
    expect(await limiter.hit('k')).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 20)); // no unhandled rejection
  });
});
