import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { BUCKETS } from '@krikbuzz/shared';
import type { AppContext } from '../../lib/context';
import { parse } from '../../lib/errors';
import { requireAuth } from '../../lib/guards';
import { MatchParams } from '../matches/matches.routes';

const PredictionBody = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1),
  bucket: z.enum(BUCKETS, { message: 'bucket must be one of 0-5, 6-10, 11+' }),
});

export async function predictionRoutes(app: FastifyInstance, { predictions, tokens }: AppContext): Promise<void> {
  app.post('/api/matches/:id/predictions', { preHandler: requireAuth(tokens) }, async (req, reply) => {
    const { id } = parse(MatchParams, req.params);
    const prediction = await predictions.predict(req.user!.sub, id, parse(PredictionBody, req.body));
    return reply.code(201).send({ prediction });
  });

  app.get('/api/matches/:id/predictions/me', { preHandler: requireAuth(tokens) }, async (req) => ({
    predictions: await predictions.mine(req.user!.sub, parse(MatchParams, req.params).id),
  }));

  app.get('/api/matches/:id/leaderboard', async (req) => ({
    leaderboard: await predictions.leaderboard(parse(MatchParams, req.params).id),
  }));
}
