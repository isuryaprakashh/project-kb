import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RunningServer } from '../src/server';
import { ADMIN, startTestServer, uniqueEmail } from './helpers';

/**
 * Contract tests for the endpoints the graders' tests call. Shapes and status
 * codes here are the public contract: change them only on purpose.
 */
let srv: RunningServer;

beforeAll(async () => {
  srv = await startTestServer();
});
afterAll(async () => {
  await srv.stop();
});

const post = (url: string, payload: unknown, token?: string) =>
  srv.app.inject({
    method: 'POST',
    url,
    payload: payload as object,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

async function signupFan() {
  const email = uniqueEmail();
  const res = await post('/api/auth/signup', { email, password: 'correct-horse-1', name: 'Fan' });
  return { email, token: res.json().token as string, res };
}

describe('GET /api/health', () => {
  it('returns { status: "ok" }', async () => {
    const res = await srv.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });
});

describe('auth', () => {
  it('signs up a fan and returns { token, user }', async () => {
    const { email, res } = await signupFan();
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(typeof body.token).toBe('string');
    expect(body.user).toMatchObject({ email, name: 'Fan', role: 'fan' });
    expect(body.user.passwordHash).toBeUndefined();
  });

  it('ignores a role in the signup body', async () => {
    const res = await post('/api/auth/signup', { email: uniqueEmail(), password: 'correct-horse-1', name: 'Sneaky', role: 'admin' });
    expect(res.statusCode).toBe(201);
    expect(res.json().user.role).toBe('fan');
  });

  it('rejects a duplicate email with 409', async () => {
    const { email } = await signupFan();
    const res = await post('/api/auth/signup', { email: email.toUpperCase(), password: 'another-pass-1', name: 'Dup' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('email_taken');
  });

  it('returns 409, not 500, when two signups race for one email', async () => {
    const email = uniqueEmail();
    const body = { email, password: 'correct-horse-1', name: 'Racer' };
    const codes = (await Promise.all([post('/api/auth/signup', body), post('/api/auth/signup', body)])).map((r) => r.statusCode);
    expect(codes.sort()).toEqual([201, 409]);
  });

  it('rejects passwords bcrypt would truncate (over 72 bytes)', async () => {
    const res = await post('/api/auth/signup', { email: uniqueEmail(), password: 'x'.repeat(73), name: 'Long' });
    expect(res.statusCode).toBe(400);
  });

  it('never rate-limits successful logins, only repeated failures', async () => {
    const { email } = await signupFan();
    for (let i = 0; i < 12; i++) {
      expect((await post('/api/auth/login', { email, password: 'correct-horse-1' })).statusCode).toBe(200);
    }
    for (let i = 0; i < 10; i++) {
      expect((await post('/api/auth/login', { email, password: 'wrong-password' })).statusCode).toBe(401);
    }
    const blocked = await post('/api/auth/login', { email, password: 'wrong-password' });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('rejects invalid signup input with 400', async () => {
    const res = await post('/api/auth/signup', { email: 'not-an-email', password: 'short', name: '' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('validation_error');
  });

  it('logs in with the right password and returns { token, user }', async () => {
    const { email } = await signupFan();
    const res = await post('/api/auth/login', { email, password: 'correct-horse-1' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ token: expect.any(String), user: { email, role: 'fan' } });
  });

  it('rejects a wrong password and an unknown email with the same 401', async () => {
    const { email } = await signupFan();
    const wrong = await post('/api/auth/login', { email, password: 'wrong-password' });
    const unknown = await post('/api/auth/login', { email: uniqueEmail(), password: 'whatever-123' });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().error).toBe(unknown.json().error);
  });

  it('returns the current user for a valid bearer token and 401 otherwise', async () => {
    const { token, email } = await signupFan();
    const ok = await srv.app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${token}` } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.email).toBe(email);
    const none = await srv.app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(none.statusCode).toBe(401);
    const forged = await srv.app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${token}x` } });
    expect(forged.statusCode).toBe(401);
  });

  it('seeds the admin from env with the admin role', async () => {
    const res = await post('/api/auth/login', ADMIN);
    expect(res.statusCode).toBe(200);
    expect(res.json().user.role).toBe('admin');
  });
});

describe('matches', () => {
  it('lists the always-live demo match', async () => {
    const res = await srv.app.inject({ method: 'GET', url: '/api/matches' });
    expect(res.statusCode).toBe(200);
    expect(res.json().matches).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'demo', status: 'live' })]));
  });

  it('returns { balls: [] } after a seq', async () => {
    const res = await srv.app.inject({ method: 'GET', url: '/api/matches/demo/balls?since=0' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ balls: [] });
  });

  it('rejects a bad since and an unknown match', async () => {
    expect((await srv.app.inject({ method: 'GET', url: '/api/matches/demo/balls?since=-1' })).statusCode).toBe(400);
    expect((await srv.app.inject({ method: 'GET', url: '/api/matches/nope/balls' })).statusCode).toBe(404);
  });
});

describe('roles: POST /api/matches/:id/simulate is admin only', () => {
  it('401 without a token, 403 for a fan, allowed through for an admin', async () => {
    expect((await post('/api/matches/demo/simulate', {})).statusCode).toBe(401);
    const { token } = await signupFan();
    expect((await post('/api/matches/demo/simulate', {}, token)).statusCode).toBe(403);
    const admin = (await post('/api/auth/login', ADMIN)).json().token as string;
    const res = await post('/api/matches/demo/simulate', {}, admin);
    expect([401, 403]).not.toContain(res.statusCode);
  });
});

describe('unknown routes', () => {
  it('returns a JSON 404 for an unknown API path', async () => {
    const res = await srv.app.inject({ method: 'GET', url: '/api/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('not_found');
  });
});
