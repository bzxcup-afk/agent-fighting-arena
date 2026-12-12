import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { RULE_IDS } from '@arena/sim';
import type { LadderGame, LadderGameSide, LadderMatch, LadderState } from './ladder';

interface LegacyGame extends Omit<LadderGame, 'p1'> {
  p1: LadderGameSide;
  p2: LadderGameSide;
}

interface LegacyMatch extends Omit<LadderMatch, 'challengerResource' | 'defenderResource' | 'games'> {
  games: LegacyGame[];
}

interface LegacyState extends Omit<LadderState, 'version' | 'matches'> {
  version: 1;
  matches: LegacyMatch[];
}

function compactMatch({ games, ...match }: LegacyMatch): LadderMatch {
  // In v1 the challenger started on P1. Verify both snapshots before removing duplicates.
  const first = games[0];
  if (!first || first.p1.key !== match.challengerKey || first.p2.key !== match.defenderKey) {
    throw new Error(`天梯挑战 #${match.seq} 站位无效，无法迁移旧战绩`);
  }
  const challengerResource = first.p1.resource;
  const defenderResource = first.p2.resource;
  return {
    ...match, challengerResource, defenderResource,
    games: games.map(({ p1, p2, ...game }) => {
      const challengerP1 = p1.key === match.challengerKey;
      const [challenger, defender] = challengerP1 ? [p1, p2] : [p2, p1];
      if (challenger.key !== match.challengerKey || defender.key !== match.defenderKey
        || !isDeepStrictEqual(challenger.resource, challengerResource)
        || !isDeepStrictEqual(defender.resource, defenderResource)) {
        throw new Error(`天梯挑战 #${match.seq} 的资源或站位不一致，无法迁移旧战绩`);
      }
      return { ...game, p1: challengerP1 ? 'challenger' : 'defender' };
    }),
  };
}

export function parseLadderState(json: string): LadderState {
  const state = JSON.parse(json) as LadderState | LegacyState;
  if (!state || (state.version !== 1 && state.version !== 2) || state.defaultFormat !== 'bo3' || !RULE_IDS.includes(state.rules)
    || !Array.isArray(state.matches) || !Array.isArray(state.entries)
    || state.entries.some((entry, index) => entry.rank !== index + 1)
    || new Set(state.entries.map(entry => entry.key)).size !== state.entries.length) {
    throw new Error('天梯状态版本、规则或名次无效');
  }
  if (state.version === 2) return state;
  return { ...state, version: 2, matches: state.matches.map(compactMatch) };
}

const retryDelays = [25, 50, 100, 200, 400];
const transientCodes = new Set(['EPERM', 'EBUSY', 'EACCES']);

async function retryFileOperation(operation: () => Promise<void>): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await operation();
      return;
    } catch (error) {
      const delay = retryDelays[attempt];
      if (delay === undefined || !transientCodes.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
      await setTimeout(delay);
    }
  }
}

export async function writeLadderSnapshot(
  path: string, data: string, replace: (from: string, to: string) => Promise<void> = rename,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  const file = await open(temporary, 'wx');
  try {
    try {
      await file.writeFile(data);
    } finally {
      await file.close();
    }
    await retryFileOperation(() => replace(temporary, path));
  } finally {
    await retryFileOperation(() => rm(temporary, { force: true }));
  }
}
