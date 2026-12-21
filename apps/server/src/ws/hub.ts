import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { Ball, ServerMessage } from '@krikbuzz/shared';
import type { Bus } from '../lib/bus';

/**
 * WebSocket hub at /ws?matchId=<id>&since=<seq>.
 *
 * Reconnect replay without gaps or duplicates:
 *   1. the socket joins its match room at once, but in "replaying" mode, so
 *      live messages that arrive meanwhile are buffered, not sent;
 *   2. every stored ball with seq > since is sent in order;
 *   3. the buffer is flushed, skipping balls already sent, and the socket goes live.
 * Without `since` the socket goes live straight away.
 */
export interface Hub {
  /** Sends to every fan of the match, on every instance (via the bus). */
  broadcast(matchId: string, message: ServerMessage): void;
  /** Sockets on this instance watching the match. */
  watchers(matchId: string): number;
  close(): Promise<void>;
}

export interface HubDeps {
  bus: Bus;
  matchExists(id: string): Promise<boolean>;
  ballsSince(matchId: string, since: number): Promise<Ball[]>;
  onError?(err: unknown): void;
}

interface Client {
  ws: WebSocket;
  alive: boolean;
  /** Live messages held back while the replay is being sent. */
  backlog: { message: ServerMessage; data: string }[] | null;
  /** Highest ball seq sent: a ball at or below it is never sent again, so seq only ever increases per socket. */
  lastSeq: number;
}

const HEARTBEAT_MS = 25_000;
/** A client this far behind is dropped; it reconnects and replays from its last seq. */
const MAX_BUFFERED_BYTES = 1_000_000;

export function attachHub(server: Server, deps: HubDeps): Hub {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });
  const rooms = new Map<string, Set<Client>>();

  const reject = (socket: { write(s: string): void; destroy(): void }, status: string) => {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  };

  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') return socket.destroy();
    const matchId = url.searchParams.get('matchId') ?? '';
    const sinceRaw = url.searchParams.get('since');
    const since = sinceRaw === null || sinceRaw === '' ? null : Number(sinceRaw);
    if (!matchId || (since !== null && (!Number.isInteger(since) || since < 0))) return reject(socket, '400 Bad Request');

    deps
      .matchExists(matchId)
      .then((exists) => {
        if (!exists) return reject(socket, '404 Not Found');
        wss.handleUpgrade(req, socket, head, (ws) => void join(ws, matchId, since));
      })
      .catch(() => socket.destroy());
  });

  function send(client: Client, message: ServerMessage, data: string): void {
    if (message.type === 'ball') {
      if (message.seq <= client.lastSeq) return;
      client.lastSeq = message.seq;
    }
    if (client.ws.readyState !== WebSocket.OPEN) return;
    if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) return client.ws.terminate();
    client.ws.send(data);
  }

  async function join(ws: WebSocket, matchId: string, since: number | null): Promise<void> {
    const client: Client = { ws, alive: true, backlog: since === null ? null : [], lastSeq: since ?? 0 };
    let room = rooms.get(matchId);
    if (!room) rooms.set(matchId, (room = new Set()));
    room.add(client);
    ws.on('pong', () => (client.alive = true));
    ws.on('close', () => room.delete(client));
    ws.on('error', () => ws.terminate());
    if (since === null) return;

    try {
      for (const ball of await deps.ballsSince(matchId, since)) {
        const message: ServerMessage = { type: 'ball', ...ball };
        send(client, message, JSON.stringify(message));
      }
      // Balls already sent by the replay are skipped by send()'s seq check.
      for (const { message, data } of client.backlog ?? []) send(client, message, data);
      client.backlog = null;
    } catch (err) {
      deps.onError?.(err);
      ws.close(1011, 'replay failed');
    }
  }

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.alive) {
          client.ws.terminate();
          continue;
        }
        client.alive = false;
        client.ws.ping();
      }
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  deps.bus.subscribe((matchId, message) => {
    // Serialise once; every client gets the same string.
    const data = JSON.stringify(message);
    for (const client of rooms.get(matchId) ?? []) {
      if (client.backlog) client.backlog.push({ message, data });
      else send(client, message, data);
    }
  });

  return {
    broadcast: (matchId, message) => deps.bus.publish(matchId, message),
    watchers: (matchId) => rooms.get(matchId)?.size ?? 0,
    async close() {
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}
