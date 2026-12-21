import { existsSync } from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type { Config } from './config';
import type { Db } from './db/client';
import type { AppContext } from './lib/context';
import { HttpError } from './lib/errors';
import { createBus } from './lib/bus';
import { createLlm } from './lib/llm';
import { createRateLimiter } from './lib/rateLimit';
import type { RedisClients } from './lib/redis';
import { TokenService } from './lib/tokens';
import { aiRoutes } from './modules/ai/ai.routes';
import { createAskService } from './modules/ai/ask.service';
import { createCommentator } from './modules/ai/commentator';
import { createSummaryService } from './modules/ai/summaries.service';
import { authRoutes } from './modules/auth/auth.routes';
import { createAuthService } from './modules/auth/auth.service';
import { chatRoutes } from './modules/chat/chat.routes';
import { createChatService } from './modules/chat/chat.service';
import { createModerator } from './modules/chat/moderation';
import { healthRoutes } from './modules/health/health.routes';
import { matchRoutes } from './modules/matches/matches.routes';
import { createMatchService } from './modules/matches/matches.service';
import { predictionRoutes } from './modules/predictions/predictions.routes';
import { createPredictionService } from './modules/predictions/predictions.service';
import { pushRoutes } from './modules/push/push.routes';
import { createPushService } from './modules/push/push.service';
import { createSimulator } from './modules/simulator/simulator';
import { ALL_PLAYERS } from './modules/simulator/squads';
import { attachHub } from './ws/hub';

const MODULES = [healthRoutes, authRoutes, matchRoutes, predictionRoutes, chatRoutes, aiRoutes, pushRoutes];

const playerNames = new Map(ALL_PLAYERS.map((p) => [p.id, p.name]));
const nameOf = (id: string) => playerNames.get(id) ?? id;

const CLIENT_ERROR_CODES: Record<number, string> = { 413: 'payload_too_large', 415: 'unsupported_media_type' };

/** Builds the HTTP app, the WebSocket hub and every service, wired together but not listening. */
export async function buildApp({
  config,
  db,
  connectRedis,
}: {
  config: Config;
  db: Db;
  /** Optional: connects Redis with the app's logger (G1). */
  connectRedis?: (log: FastifyInstance['log']) => RedisClients | null;
}): Promise<{ app: FastifyInstance; ctx: AppContext; redis: RedisClients | null }> {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: config.NODE_ENV === 'production' ? 'info' : 'debug' },
    // Trust only the first N proxy hops, so a client cannot spoof its IP with X-Forwarded-For.
    trustProxy: (_address: string, hop: number) => hop < config.TRUST_PROXY_HOPS,
    bodyLimit: 16 * 1024,
  });

  const redis = connectRedis?.(app.log) ?? null;
  const bus = createBus(redis, app.log);
  const matches = createMatchService(db);
  const hub = attachHub(app.server, {
    bus,
    matchExists: matches.exists,
    ballsSince: matches.ballsSince,
    onError: (err) => app.log.error(err, 'websocket replay failed'),
  });
  const llm = createLlm(config);
  const predictions = createPredictionService(db, matches);
  const limiters = {
    // High enough for a load test signing up dozens of fans from one machine.
    passwordWork: createRateLimiter(120, 60_000, redis?.cmd),
    failedLogins: createRateLimiter(10, 60_000, redis?.cmd),
    subscribe: createRateLimiter(10, 60_000, redis?.cmd),
    chat: createRateLimiter(5, 10_000, redis?.cmd),
    ask: createRateLimiter(20, 60_000, redis?.cmd),
  };
  const summaries = createSummaryService({ db, matches, llm, hub });
  const push = createPushService(db, config);
  const commentator = createCommentator({ db, hub, llm, nameOf, distributed: bus.distributed });

  const tokens = new TokenService(config.JWT_SECRET, config.JWT_EXPIRES_IN);
  const ctx: AppContext = {
    config,
    db,
    tokens: tokens,
    llm,
    hub,
    limiters,
    auth: createAuthService(db, tokens),
    matches,
    predictions,
    chat: createChatService({ db, hub, matches, limiter: limiters.chat, moderate: createModerator(llm) }),
    ask: createAskService(matches, llm),
    summaries,
    push,
    simulator: createSimulator({
      db,
      hub,
      predictions,
      config,
      log: app.log,
      // Everything after a ball runs in the background: the feed never waits for AI or push.
      onBall: (ball, result) => {
        commentator.onBall(ball);
        if (result.inningsEnded) summaries.onInningsEnd(ball.matchId, ball.edition, ball.innings);
        if (ball.wicket) push.onWicket(ball, nameOf);
      },
    }),
  };

  app.setErrorHandler((err: FastifyError | HttpError, req, reply) => {
    if (err instanceof HttpError) {
      const retryAfter = (err.details as { retryAfter?: number } | undefined)?.retryAfter;
      if (retryAfter) reply.header('Retry-After', String(retryAfter));
      return reply.code(err.statusCode).send({ error: err.code, message: err.message, details: err.details });
    }
    // Fastify's own client errors: malformed JSON, body too large, bad content type.
    if (err.statusCode && err.statusCode < 500) {
      const code = CLIENT_ERROR_CODES[err.statusCode] ?? 'bad_request';
      return reply.code(err.statusCode).send({ error: code, message: err.message });
    }
    req.log.error(err);
    return reply.code(500).send({ error: 'internal_error', message: 'Something went wrong.' });
  });

  for (const register of MODULES) await app.register(async (scope) => register(scope, ctx));

  // In production the same server serves the built web app: one origin for
  // the site, /api and /ws, so there is no CORS to configure.
  const webDist = resolveWebDist(config);
  // wildcard: files are looked up per request, so a rebuilt web app is served without a restart.
  if (webDist) await app.register(fastifyStatic, { root: webDist, wildcard: true });
  else if (config.NODE_ENV === 'production') app.log.warn('Web build not found: start the server from apps/server or set WEB_DIST.');

  app.setNotFoundHandler((req, reply) => {
    const isApi = req.url.startsWith('/api/') || req.url.startsWith('/ws');
    // Single-page app: any other unknown path gets index.html.
    if (!isApi && webDist) return reply.sendFile('index.html');
    return reply.code(404).send({ error: 'not_found', message: 'No such endpoint.' });
  });

  return { app, ctx, redis };
}

function resolveWebDist(config: Config): string | null {
  const dir = config.WEB_DIST ?? path.resolve(process.cwd(), '../web/dist');
  return existsSync(path.join(dir, 'index.html')) ? dir : null;
}
