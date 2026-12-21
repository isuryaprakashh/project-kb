import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import * as schema from './schema';

/**
 * Both drivers expose the same query builder, so the rest of the code sees one
 * type. Postgres in production; PGlite (Postgres compiled to WASM, in-process)
 * for tests and zero-setup local runs.
 */
export type Db = NodePgDatabase<typeof schema>;

/** A transaction handle: same query API as `Db`. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Anything that can run a query: the database or an open transaction. */
export type Executor = Db | Tx;

export interface DbHandle {
  db: Db;
  kind: 'postgres' | 'pglite';
  migrate(): Promise<void>;
  /** Runs `fn` while holding a database-wide lock, so instances booting together migrate and seed one at a time. */
  withStartupLock<T>(fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Any fixed number; it only has to be the same on every instance. */
const STARTUP_LOCK_KEY = 72_710_001;

/** Generated SQL migrations. The server always runs from apps/server (npm -w, Docker WORKDIR). */
const MIGRATIONS_FOLDER = path.resolve(process.cwd(), 'drizzle');

export function createDb(url: string, migrationsFolder = MIGRATIONS_FOLDER): DbHandle {
  if (url.startsWith('pglite:')) {
    const location = url.slice('pglite:'.length).replace(/^\/\//, '');
    const inMemory = location === '' || location === 'memory';
    if (!inMemory) mkdirSync(location, { recursive: true });
    const client = inMemory ? new PGlite() : new PGlite(location);
    const db = drizzlePglite(client, { schema });
    return {
      db: db as unknown as Db,
      kind: 'pglite',
      migrate: () => migratePglite(db, { migrationsFolder }),
      withStartupLock: (fn) => fn(), // in-process: one instance by definition
      close: () => client.close(),
    };
  }

  const pool = new pg.Pool({ connectionString: url, max: 10 });
  const db = drizzlePg(pool, { schema });
  return {
    db,
    kind: 'postgres',
    migrate: () => migratePg(db, { migrationsFolder }),
    async withStartupLock(fn) {
      // Advisory locks belong to a connection, so lock and unlock on the same one.
      const conn = await pool.connect();
      try {
        await conn.query('SELECT pg_advisory_lock($1)', [STARTUP_LOCK_KEY]);
        return await fn();
      } finally {
        await conn.query('SELECT pg_advisory_unlock($1)', [STARTUP_LOCK_KEY]).catch(() => undefined);
        conn.release();
      }
    },
    close: () => pool.end(),
  };
}
