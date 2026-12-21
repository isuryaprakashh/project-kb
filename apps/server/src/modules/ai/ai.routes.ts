import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../../lib/context';
import { parse, tooManyRequests } from '../../lib/errors';
import { MatchParams } from '../matches/matches.routes';

const AskBody = z.object({ question: z.string().trim().min(1, 'Ask a question').max(300) });

export async function aiRoutes(app: FastifyInstance, { ask, summaries, limiters }: AppContext): Promise<void> {
  // Open to everyone (the scoreboard is public); limited per IP to protect the LLM quota.
  app.post('/api/matches/:id/ask', async (req) => {
    const { id } = parse(MatchParams, req.params);
    const { question } = parse(AskBody, req.body);
    const wait = await limiters.ask.hit(req.ip);
    if (wait > 0) throw tooManyRequests(wait, `Too many questions. Try again in ${wait}s.`);
    return ask.ask(id, question);
  });

  app.get('/api/matches/:id/summaries', async (req) => ({ summaries: await summaries.list(parse(MatchParams, req.params).id) }));
}
