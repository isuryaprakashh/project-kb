import type { Delivery } from '@krikbuzz/shared';

/**
 * Template commentary: one line per ball from the ball data alone. It is the
 * fallback when the LLM is unavailable, so it never states a number the ball
 * doesn't contain.
 */
const LINES: Record<string, string[]> = {
  dot: ['{b} beats {s} outside off. No run.', 'Solid defence from {s}. Dot ball.', 'Tight line from {b}, {s} can only push it back.'],
  one: ['{s} works it away for a single.', 'Pushed into the gap, they take one.', 'Quick single, {s} keeps the strike moving.'],
  two: ['Placed into the deep, they come back for two.', '{s} drives and they hustle back for the second.'],
  three: ['Chased down just inside the rope. Three runs.'],
  four: ['FOUR! {s} finds the gap and it races away.', 'Cracking shot from {s}, four runs.', 'Short and punished: {s} hits it to the fence.'],
  six: ['SIX! {s} launches {b} into the stands.', 'Huge hit from {s}, that is gone for six.', 'Clean strike, {s} clears the rope.'],
  wide: ['{b} strays down the leg side. Wide called.', 'Too wide from {b}, an extra to the total.'],
  noball: ['No-ball from {b}! A free extra.', 'Overstepped: {b} concedes a no-ball.'],
  bye: ['It beats everyone, they run byes.'],
  legbye: ['Off the pads, they scamper leg-byes.'],
  out: ['OUT! {o} has to go, {b} strikes.', 'Wicket! {o} is dismissed, big moment for {b}.'],
};

const fill = (line: string, names: Record<string, string>) =>
  line.replace(/\{(\w)\}/g, (_, k: string) => names[k] ?? '');

const keyFor = (d: Delivery): string => {
  if (d.wicket) return 'out';
  if (d.extra) return d.extra.type;
  return ['dot', 'one', 'two', 'three', 'four', 'four', 'six'][d.runsBat] ?? 'four';
};

/** `pickIndex` chooses among the variants (seq works well: stable per ball). */
export function templateCommentary(d: Delivery, nameOf: (id: string) => string, pickIndex: number): string {
  const options = LINES[keyFor(d)]!;
  const line = options[pickIndex % options.length]!;
  return fill(line, {
    s: nameOf(d.striker),
    b: nameOf(d.bowler),
    o: d.wicket ? nameOf(d.wicket.playerOut) : '',
  });
}
