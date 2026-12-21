import { ordinal, teamCode } from '../lib/format';
import type { Scorecard } from '../lib/scorecard';
import { Badge } from './Badge';

export function Scoreboard({ card, formatOvers }: { card: Scorecard; formatOvers: number }) {
  return (
    <div className="score">
      <span className="eyebrow">
        T{formatOvers} · DEMO MATCH · {ordinal(card.innings)} INNINGS
      </span>
      <div className="score__teamrow">
        <Badge label={teamCode(card.team)} seed={card.team} />
        <span className="score__team">{card.team.toUpperCase()}</span>
      </div>
      <div className="score__line">
        <span className="score__runs">
          {card.runs}/{card.wickets}
        </span>
        <span className="score__overs">{card.overs} OV</span>
        <span className="score__rr">
          RR <strong>{card.runRate.toFixed(2)}</strong>
        </span>
      </div>
      <p className="score__target">
        {card.target === undefined ? (
          `${card.otherTeam} yet to bat`
        ) : (
          <>
            Target <strong>{card.target}</strong>
            {card.requiredRate !== undefined && (
              <>
                {' '}
                · Need <strong>{card.target - card.runs}</strong> · RRR <strong>{card.requiredRate.toFixed(2)}</strong>
              </>
            )}
          </>
        )}
      </p>
    </div>
  );
}
