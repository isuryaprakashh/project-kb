import type { Config } from '../config';
import type { Db } from '../db/client';
import type { AskService } from '../modules/ai/ask.service';
import type { SummaryService } from '../modules/ai/summaries.service';
import type { AuthService } from '../modules/auth/auth.service';
import type { createChatService } from '../modules/chat/chat.service';
import type { MatchService } from '../modules/matches/matches.service';
import type { PredictionService } from '../modules/predictions/predictions.service';
import type { PushService } from '../modules/push/push.service';
import type { Simulator } from '../modules/simulator/simulator';
import type { Hub } from '../ws/hub';
import type { Llm } from './llm';
import type { RateLimiter } from './rateLimit';
import type { TokenService } from './tokens';

/** Everything a route module needs, built once in app.ts. */
export interface AppContext {
  config: Config;
  db: Db;
  tokens: TokenService;
  llm: Llm;
  hub: Hub;
  limiters: { passwordWork: RateLimiter; failedLogins: RateLimiter; chat: RateLimiter; ask: RateLimiter; subscribe: RateLimiter };
  auth: AuthService;
  matches: MatchService;
  predictions: PredictionService;
  chat: ReturnType<typeof createChatService>;
  ask: AskService;
  summaries: SummaryService;
  push: PushService;
  simulator: Simulator;
}
