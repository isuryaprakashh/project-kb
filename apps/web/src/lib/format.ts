import { totalRuns, type Ball, type Player } from '@krikbuzz/shared';

export type ChipKind = 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'extra';

export type NameOf = (playerId: string) => string;

export function nameLookup(players: Player[]): NameOf {
  const byId = new Map(players.map((p) => [p.id, p.name]));
  return (id) => byId.get(id) ?? id;
}

export const surname = (name: string) => name.trim().split(/\s+/).at(-1) ?? name;

/** "Mumbai Royal Dragons" -> "MRD", "Lions" -> "LIO". */
export function teamCode(team: string): string {
  const words = team.trim().split(/\s+/);
  return words.length > 1 ? words.map((w) => w[0]).join('').toUpperCase() : team.slice(0, 3).toUpperCase();
}

/** Scorecard notation: the 5th over's 3rd ball is "4.3". */
export const overBall = (b: Pick<Ball, 'over' | 'ballInOver'>) => `${b.over - 1}.${b.ballInOver}`;

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function chip(b: Ball): { kind: ChipKind; label: string } {
  if (b.wicket) return { kind: 'wicket', label: 'W' };
  if (b.extra?.type === 'wide') return { kind: 'extra', label: 'wd' };
  if (b.extra?.type === 'noball') return { kind: 'extra', label: 'nb' };
  if (b.runsBat === 6) return { kind: 'six', label: '6' };
  if (b.runsBat === 4) return { kind: 'four', label: '4' };
  const runs = totalRuns(b);
  return { kind: runs ? 'run' : 'dot', label: String(runs) };
}

export function outcome(b: Ball): string {
  if (b.wicket) return 'OUT';
  if (b.extra?.type === 'wide') return 'wide';
  if (b.extra?.type === 'noball') return 'no ball';
  if (b.extra) return plural(b.extra.runs, b.extra.type === 'bye' ? 'bye' : 'leg bye');
  if (b.runsBat === 4) return 'FOUR';
  if (b.runsBat === 6) return 'SIX';
  return b.runsBat === 0 ? 'no run' : plural(b.runsBat, 'run');
}

/** "Sheikh to Mehta, FOUR" */
export const headline = (b: Ball, nameOf: NameOf) =>
  `${surname(nameOf(b.bowler))} to ${surname(nameOf(b.striker))}, ${outcome(b)}`;

export const bucketLabel = (bucket: string) => bucket.replace('-', '–');

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

/** A stable hue per name, so the same fan or team always gets the same colour. */
export const hueOf = (seed: string) => [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

export const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;
