import { z } from 'zod';

/** Unset and empty both mean "not configured". */
const optional = z.string().optional().transform((v) => v || undefined);

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    HOST: z.string().default('0.0.0.0'),
    /** Proxy hops in front of the app (1 on Render / DigitalOcean / Fly). Used to read the real client IP. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
    DATABASE_URL: optional,
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_EXPIRES_IN: z.string().default('7d'),
    ADMIN_EMAIL: optional.pipe(z.string().email().optional()),
    ADMIN_PASSWORD: optional.pipe(z.string().min(8).optional()),
    REDIS_URL: optional,
    // LLM: Groq first, Gemini if Groq fails, template text if both fail or are unset.
    GROQ_API_KEY: optional,
    GROQ_MODEL_FAST: z.string().default('llama-3.1-8b-instant'),
    GROQ_MODEL_SMART: z.string().default('llama-3.3-70b-versatile'),
    GEMINI_API_KEY: optional,
    GEMINI_MODEL: z.string().default('gemini-2.0-flash'),
    WEB_DIST: optional,
    // Wicket push notifications: generate with `npx web-push generate-vapid-keys`.
    VAPID_PUBLIC_KEY: optional,
    VAPID_PRIVATE_KEY: optional,
    VAPID_SUBJECT: z.string().default('mailto:alerts@example.com'),
    // Always-live demo match. The brief requires at least one ball every 3 s.
    DEMO_AUTOPLAY: z.stringbool().default(true),
    DEMO_BALL_INTERVAL_MS: z.coerce.number().int().min(200).max(3000).default(2500),
    DEMO_OVERS: z.coerce.number().int().min(1).max(50).default(20),
    /** Fixes the simulator's random outcomes (handy for demos and tests). */
    DEMO_SEED: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().optional()),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (!env.DATABASE_URL) fail('DATABASE_URL', 'required in production');
    if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) fail('ADMIN_EMAIL', 'ADMIN_EMAIL and ADMIN_PASSWORD are required in production');
    // Copying .env.example as-is would sign tokens with a public secret.
    for (const key of ['JWT_SECRET', 'ADMIN_PASSWORD'] as const) {
      if (env[key]?.includes('replace')) fail(key, 'still the placeholder from .env.example');
    }
  })
  .transform((env) => ({ ...env, DATABASE_URL: env.DATABASE_URL ?? 'pglite://./data/pglite' }));

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}\nSee .env.example.`);
  }
  return parsed.data;
}
