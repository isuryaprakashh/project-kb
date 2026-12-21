import type { Ball } from '@krikbuzz/shared';
import { chip, outcome } from '../lib/format';

export function BallChip({ ball }: { ball: Ball }) {
  const { kind, label } = chip(ball);
  return (
    <span className={`chip chip--${kind}`} role="img" aria-label={outcome(ball)}>
      {label}
    </span>
  );
}
