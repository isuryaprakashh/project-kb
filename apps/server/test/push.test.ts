import { afterAll, describe, expect, it } from 'vitest';
import { generateVAPIDKeys } from 'web-push';
import type { RunningServer } from '../src/server';
import { startTestServer } from './helpers';

const servers: RunningServer[] = [];
afterAll(async () => {
  await Promise.all(servers.map((s) => s.stop()));
});

const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p256dh-key', auth: 'auth-key' } };

describe('wicket push notifications', () => {
  it('is off without VAPID keys', async () => {
    const srv = await startTestServer();
    servers.push(srv);
    expect((await srv.app.inject({ method: 'GET', url: '/api/push/key' })).json()).toEqual({ publicKey: null });
    expect((await srv.app.inject({ method: 'POST', url: '/api/push/subscribe', payload: { subscription: sub } })).statusCode).toBe(400);
  });

  it('stores and removes subscriptions when enabled', async () => {
    const keys = generateVAPIDKeys();
    const srv = await startTestServer({ VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey });
    servers.push(srv);
    expect((await srv.app.inject({ method: 'GET', url: '/api/push/key' })).json().publicKey).toBe(keys.publicKey);
    expect((await srv.app.inject({ method: 'POST', url: '/api/push/subscribe', payload: { subscription: sub } })).statusCode).toBe(201);
    expect((await srv.app.inject({ method: 'POST', url: '/api/push/subscribe', payload: { subscription: { endpoint: 'nope' } } })).statusCode).toBe(400);
    expect((await srv.app.inject({ method: 'POST', url: '/api/push/unsubscribe', payload: { endpoint: sub.endpoint } })).json()).toEqual({ ok: true });
  });
});
