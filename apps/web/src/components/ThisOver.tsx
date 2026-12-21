import { plural } from '../lib/format';
import type { Scorecard } from '../lib/scorecard';
import { BallChip } from './BallChip';

export function ThisOver({ thisOver }: { thisOver: Scorecard['thisOver'] }) {
  if (!thisOver) return null;
  return (
    <div className="thisover">
      <span className="thisover__label">This over</span>
      <div className="chips">
        {thisOver.balls.map((b) => (
          <BallChip key={b.seq} ball={b} />
        ))}
        {Array.from({ length: thisOver.slotsLeft }, (_, i) => (
          <span key={i} className="chip chip--empty" aria-hidden="true" />
        ))}
      </div>
      <span className="thisover__runs">{plural(thisOver.runs, 'RUN')}</span>
    </div>
  );
}
