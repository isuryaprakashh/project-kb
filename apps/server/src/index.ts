import 'dotenv/config';
import { loadConfig } from './config';
import { createServer } from './server';

const config = loadConfig();
const server = await createServer(config);
await server.app.listen({ port: config.PORT, host: config.HOST });

const shutdown = async (signal: string) => {
  server.app.log.info(`${signal} received, shutting down`);
  await server.stop();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
