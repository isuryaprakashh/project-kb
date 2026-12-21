import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../../lib/context';
import { parse } from '../../lib/errors';
import { requireAuth } from '../../lib/guards';
import { MatchParams } from '../matches/matches.routes';

const ChatBody = z.object({ text: z.string().trim().min(1, 'Say something first').max(280) });

export async function chatRoutes(app: FastifyInstance, { chat, tokens }: AppContext): Promise<void> {
  app.get('/api/matches/:id/chat', async (req) => ({ messages: await chat.recent(parse(MatchParams, req.params).id) }));

  app.post('/api/matches/:id/chat', { preHandler: requireAuth(tokens) }, async (req, reply) => {
    const { id } = parse(MatchParams, req.params);
    const { text } = parse(ChatBody, req.body);
    const message = await chat.send({ id: req.user!.sub, name: req.user!.name }, id, text);
    return reply.code(201).send({ message });
  });
}
