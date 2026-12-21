import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { Ball } from '@krikbuzz/shared';
import { REFUSAL, answerByRules, createAskService } from '../src/modules/ai/ask.service';
import { createCommentator } from '../src/modules/ai/commentator';
import { buildFacts } from '../src/modules/ai/facts';
import { isGrounded, numbersIn } from '../src/modules/ai/grounding';
import { createSummaryService } from '../src/modules/ai/summaries.service';
import type { RunningServer } from '../src/server';
import { fakeLlm, startTestServer } from './helpers';

let srv: RunningServer;
let base: string;
beforeAll(async () => {
  // A 2-over match so innings end quickly.
  srv = await startTestServer({ DEMO_OVERS: '2' });
  await srv.app.listen({ port: 0, host: '127.0.0.1' });
  base = `ws://127.0.0.1:${(srv.app.server.address() as AddressInfo).port}`;
  for (let i = 0; i < 6; i++) await srv.ctx.simulator.bowl();
});
afterAll(async () => {
  await srv.stop();
});

const ask = (question: string) => srv.app.inject({ method: 'POST', url: '/api/matches/demo/ask', payload: { question } });
const facts = async () => {
  const { match, players } = await srv.ctx.matches.detail('demo');
  const balls = (await srv.ctx.matches.ballsSince('demo', 0)).filter((b) => b.edition === match.edition);
  return buildFacts(match, players, balls);
};

describe('grounding', () => {
  it('accepts only numbers that appear in the sources', () => {
    expect(numbersIn('142/4 after 16.3, rate 8.60')).toEqual(new Set(['142', '4', '16.3', '8.6']));
    expect(isGrounded('Mehta has 58 off 37', { runs: 58, balls: 37 })).toBe(true);
    expect(isGrounded('Mehta has 58 off 37 with 9 fours', { runs: 58, balls: 37 })).toBe(false);
    expect(isGrounded('No numbers here', {})).toBe(true);
  });
});

describe('facts sheet', () => {
  it('is computed from stored balls and matches the live score', async () => {
    const f = await facts();
    const balls: Ball[] = await srv.ctx.matches.ballsSince('demo', 0);
    const last = balls.at(-1)!;
    const inn = f.innings.at(-1)!;
    expect(inn.runs).toBe(last.score.runs);
    expect(inn.wickets).toBe(last.score.wickets);
    expect(inn.overs).toBe(last.score.overs);
    expect(inn.batting.reduce((n, b) => n + b.runs, 0) + inn.extras.total).toBe(inn.runs);
  });
});

describe('POST /api/matches/:id/ask', () => {
  it('answers from the data without an LLM, never inventing numbers', async () => {
    const res = await ask('Who is the top scorer?');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ answerable: true, source: 'rules' });
    expect(isGrounded(body.answer, await facts())).toBe(true);
  });

  it('refuses what the data cannot answer', async () => {
    expect((await ask('Who will win the match?')).json()).toEqual({ answer: REFUSAL, answerable: false, source: 'rules' });
  });

  it('validates the question', async () => {
    expect((await ask('   ')).statusCode).toBe(400);
    expect((await ask('x'.repeat(301))).statusCode).toBe(400);
  });

  it('uses a grounded LLM answer, rejects one with an invented number, and honours refusals', async () => {
    const f = await facts();
    const top = f.innings.flatMap((i) => i.batting).sort((a, b) => b.runs - a.runs)[0]!;
    const good = createAskService(srv.ctx.matches, fakeLlm(() => JSON.stringify({ answerable: true, answer: `${top.name} leads with ${top.runs}.` })));
    expect(await good.ask('demo', 'top scorer?')).toMatchObject({ source: 'llm', answerable: true });

    const liar = createAskService(srv.ctx.matches, fakeLlm(() => JSON.stringify({ answerable: true, answer: `${top.name} has 987 runs.` })));
    // An answer that fails the number check is never shown, and never swapped for a keyword guess.
    expect(await liar.ask('demo', 'Who is the top scorer?')).toEqual({ answer: REFUSAL, answerable: false, source: 'llm' });

    const honest = createAskService(srv.ctx.matches, fakeLlm(() => JSON.stringify({ answerable: false, answer: 'unknown' })));
    expect(await honest.ask('demo', 'Weather in Mumbai?')).toEqual({ answer: REFUSAL, answerable: false, source: 'llm' });
  });

  it('rule answers cover the common questions', async () => {
    const f = await facts();
    for (const q of ['top scorer?', 'best bowling figures?', 'how many extras?', 'what is the run rate?', 'score?']) {
      const a = answerByRules(q, f);
      expect(a, q).toBeTruthy();
      expect(isGrounded(a!, f), q).toBe(true);
    }
  });
});

describe('AI commentary', () => {
  const lastBall = async () => (await srv.ctx.matches.ballsSince('demo', 0)).at(-1)!;

  it('replaces the template line with a grounded AI line and pushes it live', async () => {
    const ball = await lastBall();
    const commentator = createCommentator({ db: srv.ctx.db, hub: srv.ctx.hub, llm: fakeLlm(() => 'What a delivery, the crowd is on its feet!'), nameOf: (id) => id, distributed: true });
    const pushed = new Promise<Record<string, unknown>>((resolve) => {
      const ws = new WebSocket(`${base}/ws?matchId=demo`);
      ws.on('open', () => commentator.onBall(ball));
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'commentary') {
          ws.close();
          resolve(msg);
        }
      });
    });
    expect(await pushed).toMatchObject({ type: 'commentary', ballSeq: ball.seq, text: 'What a delivery, the crowd is on its feet!' });
    expect((await lastBall()).commentary).toBe('What a delivery, the crowd is on its feet!');
  });

  it('keeps the template line when the AI invents a number', async () => {
    const before = await srv.ctx.simulator.bowl();
    const commentator = createCommentator({ db: srv.ctx.db, hub: srv.ctx.hub, llm: fakeLlm(() => 'His 47th boundary of the season!'), nameOf: (id) => id, distributed: true });
    commentator.onBall(before);
    await new Promise((r) => setTimeout(r, 100));
    expect((await lastBall()).commentary).toBe(before.commentary);
  });
});

describe('innings summary (G2)', () => {
  it('writes a summary with exactly 3 highlights when an innings ends', async () => {
    for (let i = 0; i < 40; i++) {
      const b = await srv.ctx.simulator.bowl();
      if (b.innings === 2) break;
    }
    await new Promise((r) => setTimeout(r, 200)); // summary runs in the background
    const list = (await srv.app.inject({ method: 'GET', url: '/api/matches/demo/summaries' })).json().summaries;
    expect(list[0]).toMatchObject({ innings: 1, source: 'template' });
    expect(list[0].highlights).toHaveLength(3);
    expect(isGrounded(list[0].summary, await facts())).toBe(true);
  });

  it('uses the LLM summary only when it is grounded and cites real balls', async () => {
    const { match } = await srv.ctx.matches.detail('demo');
    const ok = createSummaryService({
      db: srv.ctx.db,
      matches: srv.ctx.matches,
      hub: srv.ctx.hub,
      llm: fakeLlm(() => JSON.stringify({ summary: 'A lively innings.', highlights: [{ seq: null, text: 'Fast start' }, { seq: null, text: 'Late wobble' }, { seq: null, text: 'Big finish' }] })),
    });
    expect(await ok.generate('demo', match.edition, 1)).toMatchObject({ source: 'llm', summary: 'A lively innings.' });
    const bad = createSummaryService({
      db: srv.ctx.db,
      matches: srv.ctx.matches,
      hub: srv.ctx.hub,
      llm: fakeLlm(() => JSON.stringify({ summary: 'They scored 999.', highlights: [{ seq: 123456, text: 'x' }, { seq: null, text: 'y' }, { seq: null, text: 'z' }] })),
    });
    expect((await bad.generate('demo', match.edition, 1))!.source).toBe('template');
  });
});
