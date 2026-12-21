import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DEMO_MATCH_ID } from '@krikbuzz/shared';
import type { AppContext } from '../../lib/context';
import { badRequest, parse } from '../../lib/errors';
import { requireRole } from '../../lib/guards';

export const MatchParams = z.object({ id: z.string().min(1).max(64) });
const BallsQuery = z.object({ since: z.coerce.number().int().min(0).default(0) });
const SimulateBody = z
  .object({ action: z.enum(['ball', 'pause', 'resume', 'restart']).default('ball') })
  .default({ action: 'ball' });

export async function matchRoutes(app: FastifyInstance, { matches, simulator, tokens }: AppContext): Promise<void> {
  app.get('/api/matches', async () => ({ matches: await matches.list() }));

  app.get('/api/matches/:id', async (req) => matches.detail(parse(MatchParams, req.params).id));

  app.get('/api/matches/:id/balls', async (req) => {
    const { id } = parse(MatchParams, req.params);
    const { since } = parse(BallsQuery, req.query);
    return { balls: await matches.ballsSince(id, since) };
  });

  const demoOnly = async (id: string) => {
    await matches.get(id);
    if (id !== DEMO_MATCH_ID) throw badRequest('Only the demo match is simulated.');
  };
  const admin = { preHandler: requireRole(tokens, 'admin') };

  app.get('/api/matches/:id/simulate', admin, async (req) => {
    await demoOnly(parse(MatchParams, req.params).id);
    return { status: await simulator.status() };
  });

  // Admin control of the demo simulator. No body = bowl one ball now.
  app.post('/api/matches/:id/simulate', admin, async (req) => {
    await demoOnly(parse(MatchParams, req.params).id);
    const { action } = parse(SimulateBody, req.body ?? undefined);
    const ball = action === 'ball' ? await simulator.bowl() : undefined;
    if (action === 'pause') await simulator.pause();
    if (action === 'resume') await simulator.resume();
    if (action === 'restart') await simulator.restart();
    return { ...(ball ? { ball } : {}), status: await simulator.status() };
  });
}
