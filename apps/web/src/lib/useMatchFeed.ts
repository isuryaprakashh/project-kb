import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_MATCH_ID, liveStateAfter, type Ball, type InningsSummary, type MatchInfo, type Player, type ServerMessage } from '@krikbuzz/shared';
import { api } from './api';
import { useOnline } from './browser';
import { loadSnapshot, saveSnapshot } from './snapshot';
import { errorMessage } from './useAsync';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

const BACKOFF_MIN_MS = 500;
const BACKOFF_MAX_MS = 10_000;
const REPLAY_WINDOW_MS = 1000;
const CAUGHT_UP_SHOWN_MS = 4000;
const SILENT_MS = 10_000;
const SNAPSHOT_EVERY_MS = 5000;

/** What subscribers receive: server messages plus `reconnected`, after a dropped socket came back. */
export type FeedEvent = ServerMessage | { type: 'reconnected' };
type Listener = (msg: FeedEvent) => void;

/** Union by seq, ordered by seq. */
export function mergeBalls(current: Ball[], incoming: Ball[]): Ball[] {
  const bySeq = new Map(current.map((b) => [b.seq, b]));
  incoming.forEach((b) => bySeq.set(b.seq, b));
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

/** Exponential backoff with jitter: 0.5 s doubling to 10 s, randomised between 50% and 100%. */
export const backoffDelay = (failures: number) =>
  Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** failures) * (0.5 + Math.random() / 2);

/** Union by edition + innings, so a re-sent summary replaces the old one. */
function mergeSummaries(current: InningsSummary[], incoming: InningsSummary[]): InningsSummary[] {
  const byKey = new Map(current.map((s) => [`${s.edition}-${s.innings}`, s]));
  incoming.forEach((s) => byKey.set(`${s.edition}-${s.innings}`, s));
  return [...byKey.values()].sort((a, b) => a.edition - b.edition || a.innings - b.innings);
}

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready' };

/**
 * The single realtime connection of the page: loads the match and every ball,
 * then keeps one WebSocket open (resuming from the last seq) and exposes the
 * ordered balls. Chat and leaderboard messages are fanned out via `subscribe`.
 */
export function useMatchFeed() {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [detail, setDetail] = useState<{ match: MatchInfo; players: Player[] } | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [socket, setSocket] = useState<Exclude<ConnectionStatus, 'offline'>>('connecting');
  const [caughtUp, setCaughtUp] = useState(0);
  const [dataAt, setDataAt] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const online = useOnline();
  const listeners = useRef(new Set<Listener>());
  const nudge = useRef<() => void>(() => {});
  const syncBalls = useRef<() => Promise<void>>(async () => {});
  const loadState = useRef(load.state);
  loadState.current = load.state;

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let hasConnected = false;
    let started = false;
    let lastMessageAt = 0;
    let queue: Promise<unknown> = Promise.resolve();
    let all: Ball[] = [];
    let match: MatchInfo | null = null;
    let players: Player[] = [];
    let savedAt = 0;
    let dirty = false;
    const lastSeq = () => all.at(-1)?.seq ?? 0;

    const persist = () => {
      if (!dirty || !match) return;
      dirty = false;
      const edition = all.at(-1)?.edition ?? match.edition;
      saveSnapshot({ match, players, balls: all.filter((b) => b.edition === edition), savedAt });
    };

    /** `at` is when this data was current: now for server data, the saved time for a snapshot. */
    const add = (incoming: Ball[], at = Date.now()) => {
      const first = incoming[0];
      if (!first) return;
      all = first.seq > lastSeq() ? [...all, ...incoming] : mergeBalls(all, incoming);
      const edition = all.at(-1)?.edition ?? 0;
      if ((all[0]?.edition ?? edition) < edition - 1) all = all.filter((b) => b.edition >= edition - 1);
      setBalls(all);
      setDataAt(at);
      savedAt = at;
      dirty = true;
      if (match && edition > match.edition) match = { ...match, edition };
      setDetail((d) => (d && edition > d.match.edition ? { ...d, match: { ...d.match, edition } } : d));
    };

    const onBall = async (ball: Ball) => {
      if (ball.seq <= lastSeq()) {
        // Same seq but a different ball: the server's database was reset. Start over.
        const held = all.find((b) => b.seq === ball.seq);
        if (held && (held.ts !== ball.ts || held.edition !== ball.edition)) setAttempt((n) => n + 1);
        return;
      }
      if (ball.seq > lastSeq() + 1) add((await api.balls(lastSeq())).balls);
      add([ball]);
    };

    const onMessage = (msg: ServerMessage) => {
      if (msg.type === 'ball' || msg.type === 'commentary') {
        // Serialised so a backfill finishes before the next ball is judged.
        queue = queue
          .then(() => (msg.type === 'ball' ? onBall(msg) : add(all.filter((b) => b.seq === msg.ballSeq).map((b) => ({ ...b, commentary: msg.text })))))
          .catch(() => ws?.close());
      } else if (msg.type === 'innings_summary') {
        setSummaries((prev) => mergeSummaries(prev, [msg]));
      } else {
        listeners.current.forEach((fn) => fn(msg));
      }
    };

    const closeSocket = () => {
      if (!ws) return;
      ws.onclose = null;
      ws.close();
      ws = null;
    };

    const connect = () => {
      clearTimeout(timer);
      if (!alive) return;
      closeSocket();
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
      const sock = new WebSocket(`${scheme}://${location.host}/ws?matchId=${DEMO_MATCH_ID}&since=${lastSeq()}`);
      ws = sock;
      sock.onopen = () => {
        lastMessageAt = Date.now();
        setSocket('live');
        if (!hasConnected) return void (hasConnected = true);
        listeners.current.forEach((fn) => fn({ type: 'reconnected' }));
        // The server replays missed balls straight after the handshake: count them.
        const before = lastSeq();
        setTimeout(() => {
          const n = lastSeq() - before;
          if (n <= 0) return;
          setCaughtUp(n);
          clearTimeout(hideTimer);
          hideTimer = setTimeout(() => setCaughtUp(0), CAUGHT_UP_SHOWN_MS);
        }, REPLAY_WINDOW_MS);
      };
      sock.onmessage = (e) => {
        lastMessageAt = Date.now();
        failures = 0; // only a socket that delivers something counts as healthy
        onMessage(JSON.parse(e.data as string) as ServerMessage);
      };
      sock.onclose = () => {
        if (ws !== sock || !alive) return;
        ws = null;
        setSocket('reconnecting');
        timer = setTimeout(connect, backoffDelay(failures++));
      };
    };

    syncBalls.current = async () => add((await api.balls(lastSeq())).balls);

    // Online / tab visible: reconnect now, and replace a socket that has gone silent.
    nudge.current = () => {
      if (!alive || !started) return;
      if (!ws) return connect();
      if (Date.now() - lastMessageAt > SILENT_MS) {
        setSocket('reconnecting');
        connect();
      }
      void syncBalls.current().catch(() => {});
    };

    (async () => {
      setLoad({ state: 'loading' });
      try {
        const [detailRes, ballsRes, summariesRes] = await Promise.all([
          api.match(),
          api.balls(0),
          api.summaries().catch(() => ({ summaries: [] })),
        ]);
        match = detailRes.match;
        players = detailRes.players;
        setDetail({ match, players });
        add(ballsRes.balls);
        setSummaries(summariesRes.summaries);
      } catch (err) {
        // Server unreachable: fall back to the last scorecard this browser saw.
        const snap = loadSnapshot();
        if (!alive) return;
        if (!snap) return setLoad({ state: 'error', message: errorMessage(err) });
        match = snap.match;
        players = snap.players;
        setDetail({ match, players });
        add(snap.balls, snap.savedAt);
      }
      if (!alive) return;
      setLoad({ state: 'ready' });
      started = true;
      connect();
    })();

    const snapshotTimer = setInterval(persist, SNAPSHOT_EVERY_MS);
    window.addEventListener('pagehide', persist);

    return () => {
      alive = false;
      started = false;
      clearTimeout(timer);
      clearTimeout(hideTimer);
      clearInterval(snapshotTimer);
      window.removeEventListener('pagehide', persist);
      persist();
      closeSocket();
    };
  }, [attempt]);

  useEffect(() => {
    const wake = () => {
      if (loadState.current === 'error') retry();
      else nudge.current();
    };
    const onVisible = () => document.visibilityState === 'visible' && wake();
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [retry]);

  const subscribe = useCallback((fn: Listener) => {
    listeners.current.add(fn);
    return () => void listeners.current.delete(fn);
  }, []);

  const match = detail?.match;
  const live = useMemo(() => (match ? liveStateAfter(match, balls.at(-1) ?? null) : null), [match, balls]);
  const currentSummaries = useMemo(() => summaries.filter((s) => s.edition === match?.edition), [summaries, match?.edition]);

  return {
    load,
    match,
    players: detail?.players ?? [],
    balls,
    summaries: currentSummaries,
    live,
    status: (online ? socket : 'offline') as ConnectionStatus,
    caughtUp,
    /** When the scorecard on screen was last current (for the offline banner). */
    dataAt,
    subscribe,
    /** Pulls any balls newer than the last one we hold (e.g. after a stale-state 409). */
    sync: () => syncBalls.current(),
    retry,
  };
}

export type Subscribe = ReturnType<typeof useMatchFeed>['subscribe'];

/** Calls `handler` for every feed event of `type`. */
export function useOnMessage<T extends FeedEvent['type']>(
  subscribe: Subscribe,
  type: T,
  handler: (msg: Extract<FeedEvent, { type: T }>) => void,
) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(
    () => subscribe((msg) => msg.type === type && latest.current(msg as Extract<FeedEvent, { type: T }>)),
    [subscribe, type],
  );
}

/** Refetch what the socket can't replay (chat, board, picks) after it reconnects. */
export const useOnReconnect = (subscribe: Subscribe, reload: () => void) => useOnMessage(subscribe, 'reconnected', reload);
