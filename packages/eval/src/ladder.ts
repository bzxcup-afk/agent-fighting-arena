import type { RulesId } from '@arena/sim';

export const LADDER_MATCH_PARAMS = { delay: 10, startX: 1500, maxFrames: 25000 };
export const LADDER_BEST_OF = 3;
export const LADDER_CHALLENGE_RANGE = 3;

export interface LadderResource {
  base: string;
  files: string[];
  balance: string | null;
  brain: string;
  packHash: string;
  brainHash: string;
  strategy: Record<string, number>;
}

export interface LadderFighter {
  key: string;
  name: string;
  model: string | null;
  season: number | null;
  resource: LadderResource;
}

/** Published campaigns already have immutable versioned URLs. */
export function ladderArchiveKey(resource: LadderResource): string | null {
  if (!/^\/(fighters|custom)\//.test(resource.base)) return null;
  return JSON.stringify([resource.base, resource.packHash, resource.brainHash, resource.strategy]);
}

export interface LadderEntry extends LadderFighter {
  rank: number;
  initialRank: number;
  available: boolean;
  wins: number;
  losses: number;
  draws: number;
  gameWins: number;
  gameLosses: number;
  challengeWins: number;
  challengeTotal: number;
  defenseWins: number;
  defenseTotal: number;
  streak: number;
  peakRank: number;
  lastDelta: number;
  lastMatchAt: string | null;
}

export interface LadderGameSide {
  key: string;
  resource: LadderResource;
}

export interface LadderGame {
  seed: number;
  game: number;
  attempt: number;
  p1: 'challenger' | 'defender';
  winner: 0 | 1 | null;
  checkpoint: string;
}

export interface LadderMatch {
  id: string;
  seq: number;
  at: string;
  source: 'sweep' | 'manual';
  roundId: number | null;
  challengerKey: string;
  defenderKey: string;
  challengerResource: LadderResource;
  defenderResource: LadderResource;
  challengerRankBefore: number;
  defenderRankBefore: number;
  swapped: boolean;
  format: 'bo3';
  /** Absent in older series that played several complete matches. */
  bestOf?: 3;
  score: [number, number];
  winner: 'challenger' | 'defender' | 'draw';
  rules: RulesId;
  delay: number;
  startX: number;
  maxFrames: number;
  engine: { commit: string; dirty: boolean } | null;
  games: LadderGame[];
}

export interface LadderState {
  version: 2;
  rules: RulesId;
  defaultFormat: 'bo3';
  roundCount: number;
  updatedAt: string;
  entries: LadderEntry[];
  matches: LadderMatch[];
}

function newEntry(fighter: LadderFighter, rank: number): LadderEntry {
  return {
    ...fighter, rank, initialRank: rank, available: true, wins: 0, losses: 0, draws: 0,
    gameWins: 0, gameLosses: 0, challengeWins: 0, challengeTotal: 0, defenseWins: 0,
    defenseTotal: 0, streak: 0, peakRank: rank, lastDelta: 0, lastMatchAt: null,
  };
}

export function initLadder(fighters: LadderFighter[], rules: RulesId, at: string): LadderState {
  return {
    version: 2, rules, defaultFormat: 'bo3', roundCount: 0, updatedAt: at,
    entries: fighters.map((fighter, index) => newEntry(fighter, index + 1)), matches: [],
  };
}

export function syncLadder(state: LadderState, fighters: LadderFighter[], at: string): number {
  const current = new Map(fighters.map(fighter => [fighter.key, fighter]));
  const existing = new Set(state.entries.map(entry => entry.key));
  for (const entry of state.entries) {
    const fighter = current.get(entry.key);
    if (fighter) Object.assign(entry, fighter);
    entry.available = fighter !== undefined;
  }
  const added = fighters.filter(fighter => !existing.has(fighter.key));
  for (const fighter of added) state.entries.push(newEntry(fighter, state.entries.length + 1));
  state.updatedAt = at;
  return added.length;
}

type GameResult = Pick<LadderGame, 'winner' | 'checkpoint'> & { wins: [number, number] };
export type RunLadderGame = (p1: LadderGameSide, p2: LadderGameSide, seed: number) => Promise<GameResult>;

export interface ChallengeOptions extends Pick<LadderMatch, 'delay' | 'startX' | 'maxFrames' | 'engine'> {
  seed: number;
  at: string;
  roundId?: number;
  run: RunLadderGame;
}

export function canLadderChallenge(challenger: LadderEntry, defender: LadderEntry): boolean {
  const distance = challenger.rank - defender.rank;
  return challenger.available && defender.available && distance > 0 && distance <= LADDER_CHALLENGE_RANGE;
}

function recordOutcome(entry: LadderEntry, result: 'win' | 'loss' | 'draw', at: string): void {
  if (result === 'win') {
    entry.wins++;
    entry.streak = Math.max(0, entry.streak) + 1;
  } else if (result === 'loss') {
    entry.losses++;
    entry.streak = Math.min(0, entry.streak) - 1;
  } else {
    entry.draws++;
    entry.streak = 0;
  }
  entry.lastMatchAt = at;
  entry.lastDelta = 0;
}

export async function challengeLadder(state: LadderState, challengerKey: string, defenderKey: string, options: ChallengeOptions): Promise<LadderMatch> {
  const challenger = state.entries.find(entry => entry.key === challengerKey);
  const defender = state.entries.find(entry => entry.key === defenderKey);
  if (!challenger?.available || !defender?.available) throw new Error('挑战双方都必须是可用的天梯角色');
  if (challenger.rank <= defender.rank) throw new Error('挑战者名次必须低于守擂者');
  if (!canLadderChallenge(challenger, defender)) {
    throw new Error(`天梯挑战只能选择当前名次上方 ${LADDER_CHALLENGE_RANGE} 名以内的角色`);
  }

  const seq = (state.matches.at(-1)?.seq ?? 0) + 1;
  const challengerResource = structuredClone(challenger.resource);
  const defenderResource = structuredClone(defender.resource);
  const sides = [
    { key: challengerKey, resource: challengerResource },
    { key: defenderKey, resource: defenderResource },
  ] as const;
  const seed = options.seed >>> 0;
  const challengerP1 = seed % 2 === 0;
  const p1 = sides[challengerP1 ? 0 : 1];
  const p2 = sides[challengerP1 ? 1 : 0];
  const result = await options.run(p1, p2, seed);
  const score: [number, number] = challengerP1 ? result.wins : [result.wins[1], result.wins[0]];
  const winner = result.winner === null ? 'draw' : result.winner === (challengerP1 ? 0 : 1) ? 'challenger' : 'defender';
  const games: LadderGame[] = [{ seed, game: 1, attempt: 1, p1: challengerP1 ? 'challenger' : 'defender',
    winner: result.winner, checkpoint: result.checkpoint }];
  const { rank: challengerRankBefore } = challenger;
  const { rank: defenderRankBefore } = defender;
  const { at, delay, startX, maxFrames, engine } = options;
  challenger.challengeTotal++;
  defender.defenseTotal++;
  challenger.gameWins += score[0];
  challenger.gameLosses += score[1];
  defender.gameWins += score[1];
  defender.gameLosses += score[0];
  recordOutcome(challenger, winner === 'draw' ? 'draw' : winner === 'challenger' ? 'win' : 'loss', at);
  recordOutcome(defender, winner === 'draw' ? 'draw' : winner === 'defender' ? 'win' : 'loss', at);

  if (winner === 'challenger') {
    challenger.challengeWins++;
    challenger.rank = defenderRankBefore;
    defender.rank = challengerRankBefore;
    challenger.lastDelta = challengerRankBefore - defenderRankBefore;
    defender.lastDelta = -challenger.lastDelta;
    challenger.peakRank = Math.min(challenger.peakRank, challenger.rank);
    state.entries[defenderRankBefore - 1] = challenger;
    state.entries[challengerRankBefore - 1] = defender;
  }
  if (winner === 'defender') defender.defenseWins++;

  const roundId = options.roundId ?? null;
  const match: LadderMatch = {
    id: String(seq), seq, at, source: roundId === null ? 'manual' : 'sweep', roundId,
    challengerKey, defenderKey, challengerResource, defenderResource,
    challengerRankBefore, defenderRankBefore, swapped: winner === 'challenger',
    format: 'bo3', bestOf: LADDER_BEST_OF, score, winner, rules: state.rules, delay, startX, maxFrames, engine, games,
  };
  state.matches.push(match);
  state.updatedAt = at;
  return match;
}

export async function sweepLadder(
  state: LadderState,
  direction: 'up' | 'down',
  challenge: (challenger: string, defender: string, roundId: number) => Promise<LadderMatch>,
): Promise<{ swaps: number; played: number }> {
  const roundId = ++state.roundCount;
  // Freeze the eligible positions, then read their current occupants after each swap.
  const positions = state.entries.flatMap((entry, index) => entry.available ? [index] : []);
  const count = positions.length;
  let swaps = 0;
  let played = 0;
  for (let step = 0; step < count - 1; step++) {
    const index = direction === 'up' ? count - 1 - step : 1 + step;
    const challenger = state.entries[positions[index]!]!;
    const defender = state.entries[positions[index - 1]!]!;
    if (!canLadderChallenge(challenger, defender)) continue;
    const result = await challenge(challenger.key, defender.key, roundId);
    played++;
    if (result.swapped) swaps++;
  }
  return { swaps, played };
}
