import type { Player } from '@krikbuzz/shared';

/** Fictional teams and players for the always-live demo match. */
export interface Squad {
  name: string;
  /** Batting order; the last five bowl. */
  players: Player[];
}

const squad = (name: string, code: string, names: string[]): Squad => ({
  name,
  players: names.map((n, i) => ({ id: `${code}-${i + 1}`, name: n, team: name })),
});

export const TEAM_A = squad('Monsoon Riders', 'mr', [
  'Arjun Mehta', 'Rohan Das', 'Kabir Rao', 'Nikhil Bose', 'Aditya Nair', 'Varun Pillai',
  'Sanjay Kulkarni', 'Karan Joshi', 'Imran Sheikh', 'Deepak Menon', 'Yash Thakur',
]);

export const TEAM_B = squad('Desert Hawks', 'dh', [
  'Vikram Iyer', 'Farhan Qureshi', 'Rahul Chauhan', 'Siddharth Rathore', 'Manish Desai', 'Ajay Solanki',
  'Harsh Vora', 'Tarun Bhati', 'Pranav Desai', 'Gaurav Sodhi', 'Zubin Kapadia',
]);

export const ALL_PLAYERS: Player[] = [...TEAM_A.players, ...TEAM_B.players];

export const BOWLERS_PER_SIDE = 5;

export function bowlersOf(team: Squad): Player[] {
  return team.players.slice(-BOWLERS_PER_SIDE);
}
