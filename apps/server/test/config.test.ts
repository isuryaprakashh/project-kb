import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

const prod = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://u:p@db:5432/k',
  JWT_SECRET: 'a-real-random-secret-that-is-longer-than-32-chars',
  ADMIN_EMAIL: 'admin@example.com',
  ADMIN_PASSWORD: 'a-strong-admin-password',
};

describe('loadConfig', () => {
  it('accepts a complete production config', () => {
    expect(loadConfig(prod).DATABASE_URL).toBe(prod.DATABASE_URL);
  });

  it('defaults to in-process Postgres outside production', () => {
    const cfg = loadConfig({ JWT_SECRET: prod.JWT_SECRET });
    expect(cfg.DATABASE_URL).toBe('pglite://./data/pglite');
    expect(cfg.NODE_ENV).toBe('development');
  });

  it('refuses to start in production without a database or admin', () => {
    expect(() => loadConfig({ ...prod, DATABASE_URL: '' })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...prod, ADMIN_PASSWORD: undefined })).toThrow(/ADMIN_EMAIL/);
  });

  it('refuses the .env.example placeholders in production', () => {
    expect(() => loadConfig({ ...prod, JWT_SECRET: 'replace-with-a-long-random-secret-at-least-32-chars' })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ ...prod, ADMIN_PASSWORD: 'replace-me-admin-password' })).toThrow(/ADMIN_PASSWORD/);
  });

  it('rejects a short JWT secret everywhere', () => {
    expect(() => loadConfig({ JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });
});
