// Realtime check like the graders' test: N clients on one match, every ball to
// every client, measured against the server's timestamp on the ball.
//   node scripts/ws-fanout.mjs [wsUrl] [clients] [balls]
//   node scripts/ws-fanout.mjs wss://your-app.example/ws?matchId=demo 50 10
import WebSocket from 'ws';

const [url = 'ws://localhost:4000/ws?matchId=demo', clients = '50', balls = '10'] = process.argv.slice(2);
const N = Number(clients);
const M = Number(balls);
const arrivals = new Map(); // seq -> { ts, latencies: [] }

const sockets = await Promise.all(
  Array.from({ length: N }, () => new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type !== 'ball') return;
      const entry = arrivals.get(msg.seq) ?? { latencies: [] };
      entry.latencies.push(Date.now() - Date.parse(msg.ts));
      arrivals.set(msg.seq, entry);
    });
  })),
);
console.log(`${N} clients connected, waiting for ${M} balls...`);

await new Promise((resolve) => {
  const check = setInterval(() => {
    const done = [...arrivals.values()].filter((e) => e.latencies.length === N).length;
    if (arrivals.size >= M + 1 && done >= M) { clearInterval(check); resolve(); }
  }, 100);
  setTimeout(() => { clearInterval(check); resolve(); }, (M + 5) * 3500);
});
sockets.forEach((ws) => ws.close());

// Skip the first ball seen: clients may have connected midway through it.
const seqs = [...arrivals.keys()].sort((a, b) => a - b).slice(1, M + 1);
const all = seqs.flatMap((s) => arrivals.get(s).latencies).sort((a, b) => a - b);
const missing = seqs.reduce((n, s) => n + (N - arrivals.get(s).latencies.length), 0);
const pct = (p) => all[Math.min(all.length - 1, Math.floor((p / 100) * all.length))];
console.log({ balls: seqs.length, deliveries: all.length, missing, p50ms: pct(50), p99ms: pct(99), maxms: all.at(-1), under1s: all.every((l) => l < 1000) });
process.exit(missing === 0 && all.every((l) => l < 1000) ? 0 : 1);
