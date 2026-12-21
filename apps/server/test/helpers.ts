import { loadConfig } from '../src/config';
import { createServer, type RunningServer } from '../src/server';

export const ADMIN = { email: 'admin@test.local', password: 'admin-password-123' };

/** A full server on a fresh in-memory Postgres (PGlite), migrated and seeded. */
export async function startTestServer(overrides: Record<string, string> = {}): Promise<RunningServer> {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'pglite://memory',
    JWT_SECRET: 'test-secret-that-is-definitely-longer-than-32-chars',
    ADMIN_EMAIL: ADMIN.email,
    ADMIN_PASSWORD: ADMIN.password,
    // Tests bowl balls themselves, deterministically.
    DEMO_AUTOPLAY: 'false',
    DEMO_SEED: '7',
    ...overrides,
  });
  return createServer(config);
}

let counter = 0;
export function uniqueEmail(): string {
  counter += 1;
  return `fan${Date.now()}${counter}@test.local`;
}

/** Signs up a fresh fan and returns its bearer token. */
export async function signupFan(srv: RunningServer, name = 'Fan'): Promise<string> {
  const res = await srv.app.inject({
    method: 'POST',
    url: '/api/auth/signup',
    payload: { email: uniqueEmail(), password: 'correct-horse-1', name },
  });
  return res.json().token as string;
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** A stand-in LLM that answers with whatever `reply` returns. */
export function fakeLlm(reply: (req: { system: string; user: string }) => string | null) {
  return { enabled: true, complete: async (req: { system: string; user: string }) => reply(req) };
}
