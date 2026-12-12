import type { RulesId } from '@arena/sim';
import type { LadderEntry, LadderGameSide, LadderState } from '../../../packages/eval/src/ladder';

export const CLIMB_STORAGE = 'arena.ladder.climb.v1';

type ClimbSide = LadderGameSide & { name: string };

export interface ClimbRecord {
  attemptId: string;
  rank: number;
  opponentKey: string;
  winner: 0 | 1 | null;
  seed: number;
  at: string;
}

export interface ClimbRun {
  id: string;
  fighter: ClimbSide;
  rules: RulesId;
  officialSnapshot: string;
  targets: ClimbSide[];
  status: 'active' | 'cleared';
  totalRanks: number;
  currentTargetRank: number;
  highestBeatenRank: number | null;
  wins: number;
  losses: number;
  currentStageRetries: number;
  startedAt: string;
  updatedAt: string;
  records: ClimbRecord[];
}

export interface ClimbBest {
  rank: number;
  totalRanks: number;
  fighterName: string;
  at: string;
}

export interface ClimbSave {
  version: 1;
  run: ClimbRun | null;
  best: ClimbBest | null;
}

export interface ClimbAttempt {
  id: string;
  runId: string;
  rank: number;
  opponentKey: string;
  playedBefore: number;
}

export function readClimbSave(raw: string | null): ClimbSave {
  if (raw === null) return { version: 1, run: null, best: null };
  const save = JSON.parse(raw) as ClimbSave;
  if (save?.version !== 1 || (save.run !== null && (!Array.isArray(save.run?.records)
    || !Array.isArray(save.run.targets) || save.run.targets.length !== save.run.totalRanks
    || !Number.isInteger(save.run.currentTargetRank) || save.run.currentTargetRank < 0
    || save.run.currentTargetRank > save.run.totalRanks
    || save.run.status !== (save.run.currentTargetRank === 0 ? 'cleared' : 'active')))) throw new Error('Invalid climb save');
  return save;
}

export const currentClimbTarget = (run: ClimbRun) => run.targets[run.currentTargetRank - 1];

export function createClimbRun(state: LadderState, snapshot: string, fighterKey: string, id: string, at: string): ClimbRun | null {
  if (!state.entries.length || state.entries.some((entry, index) => !entry.available || entry.rank !== index + 1)) return null;
  const fighter = state.entries.find(entry => entry.key === fighterKey);
  if (!fighter) return null;
  const freeze = ({ key, name, resource }: LadderEntry) => ({ key, name, resource: structuredClone(resource) });
  const totalRanks = state.entries.length;
  return {
    id, fighter: freeze(fighter), rules: state.rules, officialSnapshot: snapshot, targets: state.entries.map(freeze),
    status: 'active', totalRanks, currentTargetRank: totalRanks, highestBeatenRank: null, wins: 0, losses: 0,
    currentStageRetries: 0, startedAt: at, updatedAt: at, records: [],
  };
}

export function beginClimbAttempt(run: ClimbRun, id: string): ClimbAttempt | null {
  const target = currentClimbTarget(run);
  if (run.status !== 'active' || !target) return null;
  return { id, runId: run.id, rank: run.currentTargetRank, opponentKey: target.key, playedBefore: run.records.length };
}

/** A stale attempt must never settle a later floor, another run, or a retry from another tab. */
export function settleClimbAttempt(
  save: ClimbSave, attempt: ClimbAttempt, winner: ClimbRecord['winner'], seed: number, at: string,
): ClimbSave | null {
  const run = save.run;
  if (!run || run.id !== attempt.runId) return null;
  if (run.records.some(record => record.attemptId === attempt.id)) return save;
  if (run.status !== 'active' || run.records.length !== attempt.playedBefore || run.currentTargetRank !== attempt.rank
    || currentClimbTarget(run)?.key !== attempt.opponentKey) return null;
  const won = winner === 0;
  const currentTargetRank = run.currentTargetRank - Number(won);
  const best = won && (!save.best || attempt.rank < save.best.rank)
    ? { rank: attempt.rank, totalRanks: run.totalRanks, fighterName: run.fighter.name, at }
    : save.best;
  return {
    ...save, best,
    run: {
      ...run, currentTargetRank, updatedAt: at, status: currentTargetRank === 0 ? 'cleared' : 'active',
      highestBeatenRank: won ? attempt.rank : run.highestBeatenRank,
      wins: run.wins + Number(won), losses: run.losses + Number(!won),
      currentStageRetries: won ? 0 : run.currentStageRetries + 1,
      records: [...run.records, { attemptId: attempt.id, rank: attempt.rank, opponentKey: attempt.opponentKey, winner, seed, at }],
    },
  };
}
