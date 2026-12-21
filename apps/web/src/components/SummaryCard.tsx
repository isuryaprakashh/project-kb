import type { Ball, InningsSummary } from '@krikbuzz/shared';
import { overBall } from '../lib/format';

/** "End of innings": the summary and its three highlights. */
export function SummaryCard({ summary, balls }: { summary: InningsSummary; balls: Map<number, Ball> }) {
  return (
    <section className="card card--summary" aria-label={`End of innings ${summary.innings}`}>
      <header className="card__head">
        <h2 className="card__title">End of innings {summary.innings}</h2>
        <span className="card__aside">{summary.source === 'llm' ? 'AI summary' : 'Auto summary'}</span>
      </header>
      <p className="summary__text">{summary.summary}</p>
      <ul className="summary__list">
        {summary.highlights.map((h, i) => {
          const ball = h.seq === null ? undefined : balls.get(h.seq);
          return (
            <li key={i}>
              {ball && <span className="summary__ball">{overBall(ball)}</span>}
              {h.text}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
