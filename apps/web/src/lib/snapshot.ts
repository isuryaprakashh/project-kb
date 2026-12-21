import type { Ball, MatchInfo, Player } from '@krikbuzz/shared';

const KEY = 'krikbuzz.snapshot';

export interface Snapshot {
  match: MatchInfo;
  players: Player[];
  /** Balls of the current edition only. */
  balls: Ball[];
  savedAt: number;
}

/** The last scorecard we saw, so the app can show it with the server unreachable. */
export function saveSnapshot(s: Snapshot) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage full or blocked: the offline copy is best-effort.
  }
}

export function loadSnapshot(): Snapshot | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Snapshot | null;
  } catch {
    return null;
  }
}
