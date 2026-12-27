# Krikbuzz Live

A real-time cricket match centre: live scoreboard, ball-by-ball feed with AI commentary, over predictions with a live leaderboard, fan chat with AI moderation, and "Ask the match" answered only from stored data.

- **Live link:** https://project-kb-g865.onrender.com/
- **Developer reference** (schema, endpoints, request flow): [`docs/docs.html`](docs/docs.html)
- **Architecture and trade-offs:** [`ARCHITECTURE.md`](ARCHITECTURE.md)

## Stack

TypeScript monorepo (npm workspaces) · Fastify + `ws` · Postgres + Drizzle ORM · React + Vite · Redis (optional, for running 2+ instances) · Groq LLM with Gemini fallback · Vitest · GitHub Actions.

```
packages/shared   domain types, scoreboard fold, prediction scoring (used by server and web)
apps/server       HTTP API, WebSocket hub, database, simulator
apps/web          mobile-first React client
docs/docs.html    developer reference
```

## Run it locally

Requires Node 20+.

```bash
npm install
cp .env.example .env        # then set JWT_SECRET (and the rest when you have them)
npm run dev                 # server on :4000, web on :5173 (proxies /api and /ws)
```

No database needed to start: leave `DATABASE_URL` empty and the server uses an in-process Postgres in `./data/pglite`. For real Postgres and Redis locally:

```bash
docker compose up -d        # postgres :5432, redis :6379 (matches .env.example)
```

| Script | What it does |
|---|---|
| `npm run dev` | Server (watch mode) and web dev server together |
| `npm test` | Unit and contract tests (in-process Postgres, no Docker needed) |
| `npm run typecheck` | TypeScript across all packages |
| `npm run build` | Builds the web app and the server bundle |
| `npm start` | Runs the built server, which also serves the built web app (run via npm so paths resolve from `apps/server`) |
| `npm run db:generate` | Generates a SQL migration after a schema change |
| `npm run db:migrate` | Applies migrations and seeds (the server also does this on boot) |
| `node scripts/ws-fanout.mjs <wsUrl> 50 10` | Realtime check: 50 clients, 10 balls, reports missing deliveries and p50/p99 latency |

## Environment

See [`.env.example`](.env.example). Never commit `.env`.

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | in production | Postgres connection string. Empty locally = in-process Postgres |
| `JWT_SECRET` | yes | 32+ random characters for signing tokens |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | in production | Seeded admin account (admin can't be created through signup) |
| `GROQ_API_KEY` | for AI | Primary LLM |
| `GEMINI_API_KEY` | for AI | Fallback LLM |
| `REDIS_URL` | for 2+ instances | Pub/sub fan-out, simulator leader lock, shared rate limits |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | for wicket alerts | Web Push keys (`npx web-push generate-vapid-keys`) |
| `TRUST_PROXY_HOPS` | no | Proxy hops in front of the app (default 1) |
| `DEMO_AUTOPLAY`, `DEMO_BALL_INTERVAL_MS`, `DEMO_OVERS`, `DEMO_SEED` | no | Demo simulator: on, 2500 ms, 20 overs, random |
| `PORT`, `NODE_ENV`, `JWT_EXPIRES_IN`, model names | no | Have defaults |

In production the server refuses to start if a required value is missing or still the `.env.example` placeholder.

## Test logins

Admin account is seeded from `ADMIN_EMAIL` / `ADMIN_PASSWORD` (not committed to git). Fans can sign up directly in the app.

## API contract

| Endpoint | Auth | Status |
|---|---|---|
| `GET /api/health` → `{ "status": "ok" }` | none | ✅ |
| `POST /api/auth/signup` `{email,password,name}` → `{ token, user }` (201) | none | ✅ |
| `POST /api/auth/login` `{email,password}` → `{ token, user }` | none | ✅ |
| `GET /api/auth/me` → `{ user }` | bearer | ✅ |
| `GET /api/matches` → `{ matches }` | none | ✅ |
| `GET /api/matches/:id/balls?since=<seq>` → `{ balls }` | none | ✅ |
| `GET /api/matches/:id` → `{ match, players, live }` (live = innings and next over to predict) | none | ✅ |
| `WS /ws?matchId=<id>&since=<seq>`: missed balls replayed in order, then live `{ "type": "ball", "seq": … }`, `chat`, `leaderboard` | none | ✅ |
| `POST /api/matches/:id/predictions` `{innings, over, bucket}` → 201 `{ prediction }` | bearer | ✅ |
| `GET /api/matches/:id/predictions/me` → `{ predictions }` | bearer | ✅ |
| `GET /api/matches/:id/leaderboard` → `{ leaderboard }` | none | ✅ |
| `GET /api/matches/:id/chat` → `{ messages }`, `POST` `{text}` → 201 `{ message }` | POST: bearer | ✅ |
| `POST /api/matches/:id/ask` `{question}` → `{ answer, answerable, source }` | none (rate-limited) | ✅ |
| `GET /api/matches/:id/summaries` → `{ summaries }` (end-of-innings AI summaries) | none | ✅ |
| `GET /api/push/key`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe` (wicket alerts) | none | ✅ |
| `GET /api/matches/:id/simulate` → `{ status }` | admin | ✅ |
| `POST /api/matches/:id/simulate` `{action?: ball\|pause\|resume\|restart}` (no body = bowl one ball) | admin | ✅ |

Errors are always `{ "error": "<code>", "message": "…" }` with a fitting status: 400 validation, 401 not signed in, 403 wrong role, 404 not found, 409 conflict, 422 blocked by moderation, 429 rate limited (with `Retry-After`).

## Feature status

| Requirement | Status |
|---|---|
| M1 Auth and roles (fan / admin, enforced on the server) | ✅ |
| M2 Sequenced balls, scoreboard correct to the ball | ✅ simulator bowls every 2.5 s, forever; atomic seq; score stored per ball |
| M3 Realtime fan-out and reconnect replay | ✅ replay without gaps or duplicates; 50 clients p99 6 ms locally (`scripts/ws-fanout.mjs`) |
| M4 Predictions and live leaderboard | ✅ locked at the over's first ball, one per fan per over, scored 10 / 3, live leaderboard |
| M5 Fan chat, rate limit, AI moderation | ✅ 5 msgs / 10 s (429), word list + LLM moderation (422) |
| M6 AI commentary and Ask the match | ✅ AI line per ball after the template line (never blocks), Ask grounded on a computed facts sheet; every number checked |
| M7 Responsive, accessible UI with loading / empty / error states | ✅ shell, sign-in, match centre, mobile filters & admin controls, clear validation errors |
| G1 Two instances with Redis pub/sub | ✅ Redis bus, leader-elected simulator, shared rate limits; `docker compose --profile scale up` (unit-tested; not yet run on Docker here) |
| G2 AI innings summary | ✅ summary + 3 highlights tied to real balls, template fallback |
| Bonus: wicket push, offline PWA, voice Ask | ✅ server push + subscriptions; PWA and voice in the web app |

## AI usage log

AI tools were used during development for rapid prototyping, UI/architecture design exploration, boilerplate scaffolding, and code review. All application logic, grounding guardrails, tests, and deployment configuration were reviewed and verified before submission.
