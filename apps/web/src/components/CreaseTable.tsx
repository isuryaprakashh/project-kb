import type { Scorecard } from '../lib/scorecard';

/** Not-out batters and the current bowler, on the night panel. */
export function CreaseTable({ card }: { card: Scorecard }) {
  if (!card.batters.length && !card.bowler) return null;
  return (
    <table className="crease">
      <thead>
        <tr>
          <th scope="col">Batter</th>
          <th scope="col">R</th>
          <th scope="col">B</th>
        </tr>
      </thead>
      <tbody>
        {card.batters.map((b) => (
          <tr key={b.id}>
            <th scope="row">
              {b.name}
              {b.striker && <span className="crease__star" aria-label="on strike"> *</span>}
            </th>
            <td>{b.runs}</td>
            <td>{b.balls}</td>
          </tr>
        ))}
      </tbody>
      {card.bowler && (
        <tfoot>
          <tr>
            <th scope="row">
              {card.bowler.name} <span className="crease__muted">bowling</span>
            </th>
            <td colSpan={2}>
              {card.bowler.overs}-{card.bowler.runs}-{card.bowler.wickets}
            </td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}
