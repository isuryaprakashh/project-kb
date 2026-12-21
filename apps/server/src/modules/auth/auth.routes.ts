import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../../lib/context';
import { HttpError, parse, tooManyRequests } from '../../lib/errors';
import { requireAuth } from '../../lib/guards';

import { INVALID_CREDENTIALS } from './auth.service';

const Email = z.string().trim().toLowerCase().email().max(254);

// bcrypt only reads the first 72 bytes, so longer passwords would be silently truncated.
const Password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((p) => Buffer.byteLength(p, 'utf8') <= 72, 'Password must be at most 72 bytes');

const SignupBody = z.object({ email: Email, password: Password, name: z.string().trim().min(1).max(40) });
const LoginBody = z.object({ email: Email, password: z.string().min(1).max(128) });

export async function authRoutes(app: FastifyInstance, { auth, tokens, limiters }: AppContext): Promise<void> {
  // Every signup and login costs a bcrypt hash: a generous per-IP cap keeps the CPU (and the live feed) safe.
  const guardBcrypt = async (ip: string) => {
    const wait = await limiters.passwordWork.hit(ip);
    if (wait > 0) throw tooManyRequests(wait, 'Too many attempts from this network. Try again shortly.');
  };
  // Only failed logins count here, so a client that signs in often is never locked out.
  const failedLogins = limiters.failedLogins;

  app.post('/api/auth/signup', async (req, reply) => {
    await guardBcrypt(req.ip);
    return reply.code(201).send(await auth.signup(parse(SignupBody, req.body)));
  });

  app.post('/api/auth/login', async (req) => {
    const body = parse(LoginBody, req.body);
    await guardBcrypt(req.ip);
    const key = `${req.ip}:${body.email}`;
    const wait = await failedLogins.check(key);
    if (wait > 0) throw tooManyRequests(wait, 'Too many failed sign-ins. Try again shortly.');
    try {
      return await auth.login(body);
    } catch (err) {
      if (err instanceof HttpError && err.code === INVALID_CREDENTIALS) await failedLogins.hit(key);
      throw err;
    }
  });

  app.get('/api/auth/me', { preHandler: requireAuth(tokens) }, async (req) => ({ user: await auth.getUser(req.user!.sub) }));
}
