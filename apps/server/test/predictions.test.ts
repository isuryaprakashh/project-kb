import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scorePrediction, type Ball, type LiveState } from '@krikbuzz/shared';
import type { RunningServer } from '../src/server';
import { bearer, signupFan, startTestServer } from './helpers';

let srv: RunningServer;
beforeAll(async () => {
  srv = await startTestServer();
});
afterAll(async () => {
  await srv.stop();
});

const live = async (): Promise<LiveState> => (await srv.app.inject({ method: 'GET', url: '/api/matches/demo' })).json().live;
const predict = (token: string, body: object) =>
  srv.app.inject({ method: 'POST', url: '/api/matches/demo/predictions', headers: bearer(token), payload: body });
const balls = async (): Promise<Ball[]> => (await srv.app.inject({ method: 'GET', url: '/api/matches/demo/balls?since=0' })).json().balls;

/** Bowl until the given over of innings 1 is complete; returns its runs. */
async function bowlThroughOver(over: number): Promise<number> {
  for (;;) {
    const b = await srv.ctx.simulator.bowl();
    if (b.innings === 1 && b.over === over && b.isLegal && b.ballInOver === 6) break;
  }
  return (await balls()).filter((b) => b.innings === 1 && b.over === over).reduce((s, b) => s + b.runsBat + (b.extra?.runs ?? 0), 0);
}

describe('predictions', () => {
  let fan: string;
  let rival: string;

  beforeAll(async () => {
    fan = await signupFan(srv, 'Neha');
    rival = await signupFan(srv, 'Varun');
  });

  it('opens predictions for over 1 before the first ball', async () => {
    expect(await live()).toMatchObject({ innings: 1, nextOver: 1 });
  });

  it('accepts one prediction per fan per over', async () => {
    const first = await predict(fan, { innings: 1, over: 1, bucket: '6-10' });
    expect(first.statusCode).toBe(201);
    expect(first.json().prediction).toMatchObject({ innings: 1, over: 1, bucket: '6-10', status: 'open', points: null });
    const again = await predict(fan, { innings: 1, over: 1, bucket: '0-5' });
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toBe('already_predicted');
    expect((await predict(fan, { innings: 1, over: 2, bucket: '11+' })).statusCode).toBe(201);
  });

  it('validates input and requires sign-in', async () => {
    expect((await predict(fan, { innings: 1, over: 3, bucket: '7-9' })).statusCode).toBe(400);
    expect((await predict(fan, { innings: 1, over: 999, bucket: '0-5' })).statusCode).toBe(400);
    const anon = await srv.app.inject({ method: 'POST', url: '/api/matches/demo/predictions', payload: { innings: 1, over: 3, bucket: '0-5' } });
    expect(anon.statusCode).toBe(401);
  });

  it('locks an over the moment its first ball is bowled', async () => {
    await srv.ctx.simulator.bowl(); // first delivery of over 1
    const late = await predict(rival, { innings: 1, over: 1, bucket: '0-5' });
    expect(late.statusCode).toBe(409);
    expect(late.json().error).toBe('prediction_locked');
    expect((await predict(rival, { innings: 2, over: 1, bucket: '0-5' })).statusCode).toBe(409);
    expect((await predict(rival, { innings: 1, over: 2, bucket: '0-5' })).statusCode).toBe(201);
  });

  it('scores the over when it ends: 10 exact, 3 adjacent, 0 otherwise', async () => {
    const runs = await bowlThroughOver(1);
    const mine = (await srv.app.inject({ method: 'GET', url: '/api/matches/demo/predictions/me', headers: bearer(fan) })).json().predictions;
    const over1 = mine.find((p: { over: number }) => p.over === 1);
    expect(over1).toMatchObject({ status: 'scored', runs, points: scorePrediction('6-10', runs) });
    const over2 = mine.find((p: { over: number }) => p.over === 2);
    expect(over2.status).toBe('open'); // over 1 just ended; over 2 hasn't started
  });

  it('ranks fans on a live leaderboard', async () => {
    await bowlThroughOver(2);
    const board = (await srv.app.inject({ method: 'GET', url: '/api/matches/demo/leaderboard' })).json().leaderboard;
    const names = board.map((e: { name: string }) => e.name);
    expect(names).toEqual(expect.arrayContaining(['Neha', 'Varun']));
    expect(board[0].rank).toBe(1);
    for (let i = 1; i < board.length; i++) expect(board[i - 1].points).toBeGreaterThanOrEqual(board[i].points);
    const neha = board.find((e: { name: string }) => e.name === 'Neha');
    expect(neha.predictions).toBe(2);
  });
});
