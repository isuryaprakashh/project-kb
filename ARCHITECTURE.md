# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Client[Browser · PWA]
    UI[React app]
  end
  UI -- HTTPS /api --> A1
  UI -- WSS /ws?matchId&since --> A1
  subgraph Host[App instances]
    A1[Node: Fastify + ws<br/>instance A]
    A2[Node: Fastify + ws<br/>instance B]
  end
  A1 <--> R[(Redis<br/>pub/sub, rate limits,<br/>leader lock)]
  A2 <--> R
  A1 --> P[(Postgres)]
  A2 --> P
  A1 -. async .-> L[LLM: Groq → Gemini → template]
```

One Node process serves the web app, the REST API and the WebSocket hub from a single origin, so there is no CORS and the live link works in any browser. With a single instance Redis is optional and everything runs in memory.

**Two or more instances (G1).** With `REDIS_URL` set: every broadcast is published once on a Redis channel and each instance delivers it to its own sockets (`lib/bus.ts`); Redis keeps per-publisher order and only the simulator publishes balls, so seq order holds. Exactly one instance runs the simulator: instances race for a Redis key with a 10 s TTL, the holder renews it every 3 s, and if it dies another takes over (`lib/leader.ts`); the new leader rebuilds the match from Postgres. Rate limits are a Redis sliding window (one Lua script) so they hold across instances. Pause is stored on the match row, so it works whichever instance an admin hits. Instances migrate and seed one at a time under a Postgres advisory lock. `docker compose --profile scale up` runs two instances behind nginx.

### Server layering

```
route (controller)  → validates input with zod, calls a service, shapes the response
service             → business rules (auth, matches, …), throws HttpError on failure
db (Drizzle)        → typed queries against Postgres (PGlite in tests)
lib                 → shared pieces: errors, guards, tokens, passwords, rate limiter
```

Each feature lives in `apps/server/src/modules/<feature>/` as `<feature>.routes.ts` + `<feature>.service.ts`. `app.ts` builds one `AppContext` (config, db, tokens) and registers every module with it.

## Data model

| Table | Purpose | Key constraints |
|---|---|---|
| `users` | Accounts | `email` unique (stored lower-case); `role` enum `fan`/`admin` |
| `matches` | Matches, incl. the always-live `demo` | `edition` counts demo restarts; `last_seq` allocates ball seqs atomically |
| `players` | Squad names for scorecards and Ask | FK `match_id` |
| `balls` | Every delivery | PK `(match_id, seq)`; `score` jsonb = score after the ball |
| `overs` | Prediction lock and scoring state per over | PK `(match_id, edition, innings, over)` |
| `predictions` | One fan's bucket for one over | UNIQUE `(match_id, edition, innings, over, user_id)` |
| `chat_messages` | Chat, incl. blocked attempts for audit | index `(match_id, created_at)` |
| `innings_summaries` | End-of-innings summary + 3 highlights (G2) | PK `(match_id, edition, innings)` |
| `push_subscriptions` | Browsers that asked for wicket alerts | PK `endpoint` |

Conventions: `over` is 1-based; `seq` only ever increases per match, across innings and demo restarts, so a client's `since` is always valid; the scoreboard is a pure fold over balls (`packages/shared/src/scoreboard.ts`), run identically on server and client.

## Key flows

### How a reconnecting fan gets missed balls (M3)

1. The client remembers the last `seq` it saw and reconnects to `/ws?matchId=demo&since=<seq>` with exponential backoff and jitter.
2. The server **subscribes the socket to live events first, but buffers them**.
3. It sends every stored ball with `seq > since` in order, read from Postgres (`matches.ballsSince`). _Planned for scale:_ an in-memory ring buffer of recent balls in front of the database.
4. It then flushes the buffer, skipping any `seq` already sent. No gap, no duplicate, even if balls arrive during the replay.
5. The client also drops duplicates by `seq` and, if it ever sees a gap, backfills with `GET /api/matches/:id/balls?since=`.

### How the AI is stopped from inventing stats (M6)

- **Commentary**: every ball is stored and broadcast with a template line straight away. In the background the LLM gets only that ball's data (bowler, batter, outcome, score after it) and writes one line; if every number in it appears in that data, the stored text is replaced and a `commentary` message is pushed. Otherwise the template line stays. At most two requests are in flight, so a slow LLM never makes commentary lag the match, and with one instance it only runs while someone is watching (saves the free-tier quota).
- **Ask the match** builds a facts sheet in code from stored balls (`modules/ai/facts.ts`: batting and bowling cards, fall of wickets, partnership, extras, runs per over, result). The model sees only that sheet, with the question fenced as untrusted data, and must answer in JSON with `answerable`. Every number in the answer is checked against the sheet (`grounding.ts`): digits, and number words like "fifty", "century" or "hat-trick", which count as their values; digits from other scripts and empty answers are rejected, and the user's question is never a source. An answer that fails is never shown: the fan gets the fixed refusal, never a guess. User text is JSON-escaped inside its tag so it can't break out of it. Questions outside the data (who will win, career stats, weather) get the refusal. Without an LLM (no key, or no answer in time) whole-word rules answer the common questions (top scorer, best bowling, extras, run rate, target, partnership, boundaries, score) and refuse anything about the future, other matches, a named player's team-level stats or a specific over, rather than answer a near miss.
- **Innings summary (G2)**: when an innings ends a template summary with three highlights is always built from the facts; the LLM may replace it only if its text is grounded and every highlight cites a `seq` from a list of real key moments (wickets, biggest over).

### The simulator and sequenced balls (M2)

`modules/simulator/engine.ts` is a pure engine: `planDelivery` picks the next ball from phase-weighted odds (seedable RNG), `advance` applies it (score via the shared fold, strike rotation, new batter, five-bowler rotation, innings and target). `simulator.ts` bowls one ball every `DEMO_BALL_INTERVAL_MS` (2.5 s) forever and is the only writer of balls; its calls are serialised so the timer and the admin endpoint never collide. Each ball is stored in one transaction that:

1. allocates the next `seq` with a compare-and-set, `UPDATE matches SET last_seq = last_seq + 1 WHERE last_seq = <the seq our state ends at> AND edition = <ours> RETURNING`: atomic and row-locked, and if anyone else wrote a ball meanwhile (an admin call on another instance, a leader handover) it matches no row, so the simulator reloads its state from the stored balls and retries instead of writing a stale ball;
2. inserts the ball with its score and a template commentary line;
3. locks its over for predictions, scores the over if it just ended, and voids unfinished overs if the innings ended.

Only after the commit is the ball broadcast. Commentary, summaries, push and the leaderboard broadcast run afterwards in the background, so a failure there never loses the ball, and each socket tracks the highest seq it has sent so a ball is never delivered twice (e.g. once by replay and again by a slightly late Redis message). After a restart the simulator rebuilds its state by replaying `advance` over the current edition's stored balls, so the match carries on. When a match ends a new edition starts at once (the brief wants a ball at least every 3 s); balls older than the previous edition are deleted, which keeps `since=0` bounded without ever reusing a `seq`.

### Predictions (M4)

The over fans can predict is derived from the last ball (`liveStateAfter` in shared): the over after the last ball's over, in the current innings. A prediction is accepted only for that over or a later one, and inside a transaction that upserts the over's row in `overs` and reads it `FOR UPDATE`. The ball transaction upserts the same row to `locked`, so the two serialise on the row lock: no prediction can land after an over's first ball. The unique constraint `(match, edition, innings, over, user)` enforces one prediction per fan per over (409 `already_predicted`). When the over ends, its predictions are scored in the same transaction as the ball (10 exact, 3 adjacent, 0 otherwise; only unscored rows change, so it is idempotent). Overs cut short by the end of an innings are void. The leaderboard sums points per fan across all editions and is broadcast (top 10) after each scored over.

### Fan chat (M5)

`POST /chat` runs: rate limit (5 per 10 s per user; blocked attempts count too) → moderation → store → broadcast. Moderation is two layers: a word list (English and Hinglish abuse, leetspeak and spacing tricks normalised, prefix-matched to avoid false positives like "Scunthorpe") and then the LLM (Groq, falling back to Gemini) with a 1.5 s budget and the message fenced as untrusted data. Blocked messages are stored for audit and answered with 422. If every LLM is down the message is allowed (fail-open) and the word list still applies; that trade-off keeps chat usable during outages.

## Trade-offs

| Decision | Why | Cost |
|---|---|---|
| One service serves web + API + WS | One origin, one deploy, no CORS | Web and API scale together |
| Postgres over MongoDB | Transactions, unique constraints and advisory locks make prediction locking and gap-free `seq` simple | Schema migrations to manage |
| Score stored on every ball | Clients never recompute; a dropped client can render from one message | A little more storage per ball |
| Role in the JWT | No DB read to authorise a request | A role change applies at next sign-in |
| Only failed logins are rate-limited | Clients and test suites that sign in often are never locked out | A shared IP can still try 10 wrong passwords a minute per email |
| PGlite for tests | Real Postgres semantics with no Docker in CI or locally | Slightly slower test boot |
| Redis optional | Single instance needs no extra service on free hosting | G1 needs it switched on |
| Over lock via the `overs` row, not advisory locks | One row lock that both writers already touch; works the same on PGlite | One extra upsert per ball |
| Moderation fails open | Chat stays usable if the LLM is down or slow | Subtle abuse can slip through during an outage; the word list still blocks the obvious |
| Template line first, AI line second | The feed always has a line instantly and never waits for the LLM | Each ball may change its text once, shortly after it arrives |

## What breaks first at 100,000 fans

1. **LLM quotas**: chat moderation and Ask grow with fans (commentary does not), and each Ask sends the facts sheet (a few thousand tokens), so the free tier's tokens-per-minute limit is the first thing to give. Mitigation: word list before the LLM, the per-IP Ask limit, slow mode, and answers cached per (question, last seq).
2. **Reconnect storms** after a deploy or network blip: 100k `since` lookups can exhaust Postgres connections. Mitigation: in-memory and Redis ring buffers of recent balls, jittered backoff.
3. **Sockets per instance**: roughly 20–50k per Node process (memory, file descriptors). Mitigation: more instances behind the load balancer; Redis fan-out stays cheap.
4. **Prediction bursts** in the window before each over. Mitigation: queue and batch the inserts.
