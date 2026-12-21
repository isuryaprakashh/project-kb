import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { loadConfig } from '../src/config';
import { createLlm } from '../src/lib/llm';
import { checkWordList, createModerator } from '../src/modules/chat/moderation';
import type { RunningServer } from '../src/server';
import { bearer, signupFan, startTestServer } from './helpers';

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

const chat = (token: string, text: unknown) =>
  srv.app.inject({ method: 'POST', url: '/api/matches/demo/chat', headers: bearer(token), payload: { text } });

describe('POST /api/matches/:id/chat', () => {
  it('stores a message and pushes it to every fan in real time', async () => {
    const token = await signupFan(srv, 'Priya');
    const received = new Promise<Record<string, unknown>>((resolve) => {
      const ws = new WebSocket(`${base}/ws?matchId=demo`);
      ws.on('open', () => void chat(token, 'What a cut shot!'));
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'chat') {
          ws.close();
          resolve(msg);
        }
      });
    });
    expect(await received).toMatchObject({ type: 'chat', text: 'What a cut shot!', user: { name: 'Priya' } });
    const list = (await srv.app.inject({ method: 'GET', url: '/api/matches/demo/chat' })).json().messages;
    expect(list.at(-1)).toMatchObject({ text: 'What a cut shot!' });
  });

  it('allows 5 messages per 10 seconds, then 429 with Retry-After', async () => {
    const token = await signupFan(srv);
    for (let i = 0; i < 5; i++) expect((await chat(token, `msg ${i}`)).statusCode).toBe(201);
    const sixth = await chat(token, 'one too many');
    expect(sixth.statusCode).toBe(429);
    expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('blocks abuse with 422 and keeps it out of the chat', async () => {
    const token = await signupFan(srv);
    const res = await chat(token, 'Umpire is blind, absolute idiot');
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('message_blocked');
    const list = (await srv.app.inject({ method: 'GET', url: '/api/matches/demo/chat' })).json().messages;
    expect(list.some((m: { text: string }) => m.text.includes('idiot'))).toBe(false);
  });

  it('rejects empty and overlong messages, and anonymous senders', async () => {
    const token = await signupFan(srv);
    expect((await chat(token, '   ')).statusCode).toBe(400);
    expect((await chat(token, 'x'.repeat(281))).statusCode).toBe(400);
    const anon = await srv.app.inject({ method: 'POST', url: '/api/matches/demo/chat', payload: { text: 'hi' } });
    expect(anon.statusCode).toBe(401);
  });
});

describe('moderation', () => {
  it('word list catches disguised abuse without false positives', () => {
    expect(checkWordList('you are an IDIOT')).not.toBeNull();
    expect(checkWordList('f.u.c.k this')).not.toBeNull();
    expect(checkWordList('sh1t bowling')).not.toBeNull();
    expect(checkWordList('Scunthorpe fan here, great assassin of a yorker')).toBeNull();
    expect(checkWordList('Terrible shot, drop him!')).toBeNull();
  });

  const config = (env: Record<string, string>) => loadConfig({ JWT_SECRET: 'x'.repeat(40), ...env });
  const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

  it('asks the LLM for subtler cases and falls back to Gemini when Groq fails', async () => {
    const calls: string[] = [];
    const fakeFetch = (async (url: string | URL | Request) => {
      calls.push(String(url));
      if (String(url).includes('groq')) return new Response('rate limited', { status: 429 });
      return reply('{"allowed": false, "reason": "harassment"}');
    }) as typeof fetch;
    const moderate = createModerator(createLlm(config({ GROQ_API_KEY: 'g', GEMINI_API_KEY: 'm' }), fakeFetch));
    expect(await moderate('go home loser, nobody wants you here')).toMatchObject({ allowed: false, reason: 'harassment', source: 'llm' });
    expect(calls.map((u) => (u.includes('groq') ? 'groq' : 'gemini'))).toEqual(['groq', 'gemini']);
  });

  it('allows the message when every LLM is down (fail-open)', async () => {
    const down = (async () => {
      throw new Error('network down');
    }) as typeof fetch;
    const moderate = createModerator(createLlm(config({ GROQ_API_KEY: 'g' }), down));
    expect(await moderate('lovely cover drive')).toMatchObject({ allowed: true, source: 'none' });
  });
});
