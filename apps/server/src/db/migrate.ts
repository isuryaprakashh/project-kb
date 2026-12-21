import 'dotenv/config';
import { loadConfig } from '../config';
import { createDb } from './client';
import { seed } from './seed';

/** `npm run db:migrate`: apply migrations and seed, then exit. */
const config = loadConfig();
const handle = createDb(config.DATABASE_URL);
await handle.withStartupLock(async () => {
  await handle.migrate();
  await seed(handle.db, config);
});
await handle.close();
console.log(`Migrations applied (${handle.kind}).`);
