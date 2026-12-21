/**
 * The guardrail against invented stats: every number in model output must
 * already appear in the data the model was given. Digits in any script count,
 * and so do number words ("fifty", "century", "hat-trick"): each is treated as
 * its value and must be backed by the data too. "142/4" contributes 142 and 4;
 * "8.60" and "8.6" are the same number. The user's own text is never a source.
 */
const DIGITS = /[0-9]+(?:\.[0-9]+)?/g;

const WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  hundred: 100, dozen: 12, century: 100, ton: 100, 'half-century': 50, 'hat-trick': 3, 'hattrick': 3,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};
const WORD = new RegExp(`\\b(${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')})\\b`, 'gi');

const canonical = (n: string) => String(Number(n));

/** Numbers written as digits (NFKC folds fullwidth digits to ASCII). */
export function numbersIn(text: string): Set<string> {
  return new Set((text.normalize('NFKC').match(DIGITS) ?? []).map(canonical));
}

/** Digits from other scripts (e.g. ٥, ५) can't be checked against the facts, so they are never allowed. */
const hasUncheckableDigits = (text: string) => /[^0-9]/u.test((text.normalize('NFKC').match(/\p{Nd}/gu) ?? []).join(''));

/** Numbers written as words. Cricket uses "four" and "six" as nouns, so those two only count as words in sources. */
function wordNumbersIn(text: string, includeFourSix: boolean): Set<string> {
  const found = new Set<string>();
  for (const [w] of text.matchAll(WORD)) {
    const key = w.toLowerCase();
    if (!includeFourSix && (key === 'four' || key === 'six')) continue;
    found.add(String(WORDS[key]));
  }
  return found;
}

/** True when `output` is non-empty and every number in it occurs somewhere in `sources`. */
export function isGrounded(output: string, ...sources: unknown[]): boolean {
  if (!output.trim() || hasUncheckableDigits(output)) return false;
  const text = sources.map((s) => (typeof s === 'string' ? s : JSON.stringify(s))).join(' ');
  const allowed = new Set([...numbersIn(text), ...wordNumbersIn(text, true)]);
  const used = [...numbersIn(output), ...wordNumbersIn(output, false)];
  return used.every((n) => allowed.has(n));
}

/** Untrusted text for a prompt: JSON-quoted with angle brackets escaped, so it can't close its tag. */
export function fence(text: string): string {
  return JSON.stringify(text).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}
