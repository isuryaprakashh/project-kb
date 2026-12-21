import type { FastifyInstance } from 'fastify';
import { buildApp } from './app';
import type { Config } from './config';
import { createDb, type DbHandle } from './db/client';
import { seed } from './db/seed';
import type { AppContext } from './lib/context';
import { electLeader } from './lib/leader';
import { connectRedis } from './lib/redis';

export interface RunningServer {
  app: FastifyInstance;
  ctx: AppContext;
  handle: DbHandle;
  stop(): Promise<void>;
}

/** Wires everything (DB, Redis, HTTP, WebSocket, simulator) without listening. */
export async function createServer(config: Config): Promise<RunningServer> {
  const handle = createDb(config.DATABASE_URL);
  await handle.withStartupLock(async () => {
    await handle.migrate();
    await seed(handle.db, config);
  });

  const { app, ctx, redis } = await buildApp({ config, db: handle.db, connectRedis: (log) => connectRedis(config.REDIS_URL, log) });

  // Only the elected leader drives the demo match; others just serve fans.
  const leadership = config.DEMO_AUTOPLAY
    ? electLeader(redis?.cmd ?? null, (leader) => {
        app.log.info(leader ? 'simulator leader: starting' : 'simulator follower: stopping');
        if (leader) ctx.simulator.start();
        else ctx.simulator.stop();
      })
    : null;

  return {
    app,
    ctx,
    handle,
    async stop() {
      await leadership?.stop();
      ctx.simulator.stop();
      await ctx.hub.close();
      await app.close();
      await redis?.close();
      await handle.close();
    },
  };
}
