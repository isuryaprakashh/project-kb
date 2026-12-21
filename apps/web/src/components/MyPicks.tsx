import type { PredictionView } from '@krikbuzz/shared';
import { bucketLabel } from '../lib/format';
import { Card, Empty } from './StateViews';

function pill(p: PredictionView): { text: string; tone: string } {
  if (p.status === 'scored') return { text: p.points ? `+${p.points}` : '0', tone: p.points ? 'win' : 'miss' };
  return { text: p.status === 'open' ? 'Open' : p.status === 'locked' ? 'Locked' : 'Void', tone: p.status };
}

export function MyPicks({ picks }: { picks: PredictionView[] }) {
  const total = picks.reduce((n, p) => n + (p.points ?? 0), 0);
  return (
    <Card title="Your picks" aside={`${total} pts`}>
      {picks.length === 0 ? (
        <Empty title="NO PICKS YET">Predict an over to see it here.</Empty>
      ) : (
        <ul className="rows">
          {picks.map((p) => {
            const { text, tone } = pill(p);
            return (
              <li key={p.id} className="rows__item">
                <span className="rows__name">
                  Inn {p.innings} · Over {p.over} · {bucketLabel(p.bucket)}
                  {p.runs !== null && <span className="rows__muted"> · {p.runs} runs</span>}
                </span>
                <span className={`pill pill--${tone}`}>{text}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
