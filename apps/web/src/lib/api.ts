import {
  DEMO_MATCH_ID,
  type AskResponse,
  type Ball,
  type Bucket,
  type ChatMessage,
  type InningsSummary,
  type LeaderboardEntry,
  type MatchDetail,
  type PredictionView,
  type PublicUser,
} from '@krikbuzz/shared';

const TOKEN_KEY = 'krikbuzz.token';
const USER_KEY = 'krikbuzz.user';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Extra context from the server, e.g. `{ retryAfter }` on 429 or `{ reason }` on 422. */
    readonly details?: Record<string, any>,
  ) {
    super(message);
  }
}

export const session = {
  get token(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    localStorage.setItem(TOKEN_KEY, token);
  },
  /** The last signed-in user, so a failed /me (offline, 5xx) doesn't sign anyone out. */
  get user(): PublicUser | null {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') as PublicUser | null;
  },
  setUser(user: PublicUser) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
};

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const token = session.token;
  if (token) headers.authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'network_error', 'Can’t reach Krikbuzz. Check your connection.');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string; details?: Record<string, any> };
  if (!res.ok) {
    const retryAfter = Number(res.headers.get('retry-after'));
    const details = retryAfter ? { retryAfter, ...data.details } : data.details;
    throw new ApiError(res.status, data.error ?? 'error', data.message ?? 'Something went wrong.', details);
  }
  return data as T;
}

const matchPath = (suffix = '') => `/api/matches/${DEMO_MATCH_ID}${suffix}`;

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export interface SimulatorStatus {
  running: boolean;
  intervalMs: number;
  edition: number | null;
  lastSeq: number;
}

export type SimulatorAction = 'ball' | 'pause' | 'resume' | 'restart';

export const api = {
  signup: (email: string, password: string, name: string) =>
    request<AuthResponse>('POST', '/api/auth/signup', { email, password, name }),
  login: (email: string, password: string) => request<AuthResponse>('POST', '/api/auth/login', { email, password }),
  me: () => request<{ user: PublicUser }>('GET', '/api/auth/me'),
  match: () => request<MatchDetail>('GET', matchPath()),
  balls: (since = 0) => request<{ balls: Ball[] }>('GET', matchPath(`/balls?since=${since}`)),
  predict: (innings: number, over: number, bucket: Bucket) =>
    request<{ prediction: PredictionView }>('POST', matchPath('/predictions'), { innings, over, bucket }),
  myPredictions: () => request<{ predictions: PredictionView[] }>('GET', matchPath('/predictions/me')),
  leaderboard: () => request<{ leaderboard: LeaderboardEntry[] }>('GET', matchPath('/leaderboard')),
  simulatorStatus: () => request<{ status: SimulatorStatus }>('GET', matchPath('/simulate')),
  simulate: (action: SimulatorAction) =>
    request<{ status: SimulatorStatus }>('POST', matchPath('/simulate'), { action }),
  ask: (question: string) => request<AskResponse>('POST', matchPath('/ask'), { question }),
  summaries: () => request<{ summaries: InningsSummary[] }>('GET', matchPath('/summaries')),
  pushKey: () => request<{ publicKey: string | null }>('GET', '/api/push/key'),
  pushSubscribe: (subscription: PushSubscriptionJSON) => request<{ ok: true }>('POST', '/api/push/subscribe', { subscription }),
  pushUnsubscribe: (endpoint: string) => request<{ ok: true }>('POST', '/api/push/unsubscribe', { endpoint }),
  chat: () => request<{ messages: ChatMessage[] }>('GET', matchPath('/chat')),
  sendChat: (text: string) => request<{ message: ChatMessage }>('POST', matchPath('/chat'), { text }),
};
