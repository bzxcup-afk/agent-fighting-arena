import { createHash, randomInt } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadPack, resolveBrain, runBrainMatch, type Entrant } from '@arena/harness';
import { correctionOf, LATEST_RULES, RULE_IDS, type RulesId } from '@arena/sim';
import { REPO_ROOT } from './anchors';
import { challengeLadder, debutLadder, initLadder, ladderArchiveKey, LADDER_BEST_OF, LADDER_DEBUT_ATTEMPTS, LADDER_MATCH_PARAMS, reseedLadder, sweepLadder, syncLadder, type LadderGameSide, type LadderMatch, type LadderState } from './ladder';
import { ladderAssetDir, loadLadderRoster } from './ladder-roster';
import { parseLadderState, writeLadderSnapshot } from './ladder-storage';
import { engineState } from './provenance';

const PUBLIC = join(REPO_ROOT, 'apps', 'arena', 'public');
const STATE = join(REPO_ROOT, 'eval', 'ladder', 'state.json');
const USAGE = [
  'pnpm ladder init',
  'pnpm ladder sync',
  'pnpm ladder rules <规则版本>',
  'pnpm ladder debut <角色键> [--attempts 10] [--seed <n>]',
  'pnpm ladder challenge <挑战者键> <守擂者键> [--seed <n>]',
  'pnpm ladder sweep [--rounds 1] [--dir up|down|alternate] [--seed <n>]',
  'pnpm ladder publish',
].join('\n');

const now = () => new Date().toISOString();

function attachCorrections(state: LadderState): void {
  for (const entry of state.entries) {
    if (!entry.available) continue;
    const pack = loadPack(ladderAssetDir(PUBLIC, entry.resource.base), {
      published: true, legacy: true, balance: entry.resource.balance ?? undefined,
    });
    const changes = correctionOf(pack.fighter, state.rules)?.changes;
    if (changes?.length) entry.resource.correction = changes;
    else delete entry.resource.correction;
  }
}

function readState(): LadderState {
  if (!existsSync(STATE)) throw new Error('尚未建立天梯：先运行 pnpm ladder init');
  return parseLadderState(readFileSync(STATE, 'utf8'));
}

function saveState(state: LadderState): Promise<void> {
  return writeLadderSnapshot(STATE, JSON.stringify(state, null, 2) + '\n');
}

function loadEntrant({ key, resource }: LadderGameSide): Entrant {
  const pack = loadPack(ladderAssetDir(PUBLIC, resource.base), {
    published: true, legacy: true, balance: resource.balance ?? undefined,
  });
  const brain = resolveBrain(pack, resource.brain);
  const strategyKeys = new Set([...Object.keys(resource.strategy), ...Object.keys(brain.strategy)]);
  if (pack.packHash !== resource.packHash || brain.hash !== resource.brainHash
    || [...strategyKeys].some(name => resource.strategy[name] !== brain.strategy[name])) {
    throw new Error(`${key} 的角色资源或 AI 已变化：校对资源后运行 pnpm ladder sync`);
  }
  return { pack: { ...pack, id: key, fighter: { ...pack.fighter, id: key } }, brain };
}

async function archiveLadderAssets(state: LadderState): Promise<void> {
  const sides = [
    ...state.entries.filter(entry => entry.available),
    ...state.matches.flatMap(match => [
      { key: match.challengerKey, resource: match.challengerResource },
      { key: match.defenderKey, resource: match.defenderResource },
    ]),
  ];
  const seen = new Set<string>();
  for (const side of sides) {
    const key = ladderArchiveKey(side.resource);
    if (key === null || seen.has(key)) continue;
    seen.add(key);
    const dir = join(PUBLIC, 'ladder', 'assets', createHash('sha256').update(key).digest('hex'));
    const ready = join(dir, 'ready.json');
    if (existsSync(ready)) continue;
    try {
      loadEntrant(side);
      const source = ladderAssetDir(PUBLIC, side.resource.base);
      mkdirSync(dir, { recursive: true });
      const optional = ['manifest.json', 'brain.js', 'fx.json'].filter(file => side.resource.files.includes(file));
      for (const file of ['moves.json', 'frames.json', 'fighter.glb', 'anim.json', ...optional]) {
        copyFileSync(join(source, file), join(dir, file));
      }
      await writeLadderSnapshot(ready, 'true\n');
    } catch (error) {
      console.warn(`无法归档 ${side.key}：${(error as Error).message}`);
    }
  }
}

async function withStateLock(action: () => Promise<void>): Promise<void> {
  mkdirSync(dirname(STATE), { recursive: true });
  const path = `${STATE}.lock`;
  let fd: number;
  try {
    fd = openSync(path, 'wx');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    throw new Error(`天梯状态正在被写入。若确认上次进程已异常退出，清理锁文件后重试：${path}`);
  }
  try {
    await action();
  } finally {
    closeSync(fd);
    rmSync(path);
  }
}

async function main(args: string[]): Promise<void> {
  const [command, ...rest] = args;
  if (!command || command === '--help') {
    console.log(USAGE);
    return;
  }
  if (!['init', 'sync', 'rules', 'publish', 'challenge', 'sweep', 'debut'].includes(command)) throw new Error(USAGE);
  const { values, positionals } = parseArgs({
    args: rest, allowPositionals: true,
    options: { seed: { type: 'string' }, rounds: { type: 'string' }, dir: { type: 'string' }, attempts: { type: 'string' } },
  });
  const expectedArgs = command === 'challenge' ? 2 : command === 'debut' || command === 'rules' ? 1 : 0;
  if (positionals.length !== expectedArgs
    || (command !== 'sweep' && (values.rounds !== undefined || values.dir !== undefined))
    || (command !== 'debut' && values.attempts !== undefined)
    || (!['sweep', 'challenge', 'debut'].includes(command) && values.seed !== undefined)) throw new Error(USAGE);
  const seed = values.seed === undefined ? randomInt(2 ** 32) : Number(values.seed);
  const rounds = Number(values.rounds ?? '1');
  const attempts = Number(values.attempts ?? String(LADDER_DEBUT_ATTEMPTS));
  const dir = values.dir ?? 'up';
  if (values.seed !== undefined && (!/^\d+$/.test(values.seed) || !Number.isInteger(seed) || seed >= 2 ** 32)) {
    throw new Error('--seed 必须是 0 到 4294967295 的整数');
  }
  if (!Number.isSafeInteger(rounds) || rounds < 1) throw new Error('--rounds 必须是正整数');
  if (!Number.isSafeInteger(attempts) || attempts < 1) throw new Error('--attempts 必须是正整数');
  if (dir !== 'up' && dir !== 'down' && dir !== 'alternate') throw new Error('--dir 必须是 up、down 或 alternate');

  await withStateLock(async () => {
    if (command === 'init') {
      if (existsSync(STATE)) throw new Error('官方榜已存在，请使用 pnpm ladder sync');
      const roster = loadLadderRoster(PUBLIC);
      if (!roster.length) throw new Error('角色池为空：先准备网页角色和战役资源');
      await saveState(initLadder(roster, LATEST_RULES, now()));
      console.log(`初榜已生成，共 ${roster.length} 名角色`);
      return;
    }

    const state = readState();
    if (command === 'publish') {
      await archiveLadderAssets(state);
      await writeLadderSnapshot(join(PUBLIC, 'ladder', 'state.json'), JSON.stringify(state) + '\n');
      console.log(`已发布本地静态快照，共 ${state.entries.length} 名角色、${state.matches.length} 场挑战`);
      return;
    }
    if (command === 'sync') {
      const existing = new Set(state.entries.map(entry => entry.key));
      const added = syncLadder(state, loadLadderRoster(PUBLIC), now());
      attachCorrections(state);
      await saveState(state);
      console.log(`已同步，新增 ${added} 名角色，${state.entries.filter(entry => !entry.available).length} 名暂不可用`);
      for (const entry of state.entries) {
        if (!existing.has(entry.key)) {
          console.log(`  +#${entry.rank} ${entry.key} (${entry.name})  -> 可运行 pnpm ladder debut ${entry.key}`);
        }
      }
      return;
    }
    if (command === 'rules') {
      const rules = positionals[0] as RulesId;
      if (!RULE_IDS.includes(rules)) throw new Error(`未知规则版本：${positionals[0]}，可选：${RULE_IDS.join('、')}`);
      if (rules === state.rules) throw new Error(`当前榜单已是 ${rules}`);
      const archive = join(dirname(STATE), `state-${state.rules}.json`);
      if (existsSync(archive)) throw new Error(`封存文件已存在：${archive}`);
      const next = reseedLadder(state, loadLadderRoster(PUBLIC), rules, now());
      attachCorrections(next);
      copyFileSync(STATE, archive);
      await saveState(next);
      console.log(`已封存 ${state.rules} 至 ${archive}，并按 ${rules} 生成新榜（共 ${next.entries.length} 名角色）`);
      return;
    }

    const params = LADDER_MATCH_PARAMS;
    const engine = engineState(REPO_ROOT);
    const entrants = new Map<string, Entrant>();
    const entrant = (side: LadderGameSide) => {
      const cached = entrants.get(side.key);
      if (cached) return cached;
      const loaded = loadEntrant(side);
      entrants.set(side.key, loaded);
      return loaded;
    };
    let nextSeed = seed;
    const challenge = async (
      challenger: string, defender: string,
      opts: { roundId?: number; source?: LadderMatch['source']; placement?: 'swap' | 'insert'; ignoreRange?: boolean } = {},
    ) => {
      const result = await challengeLadder(state, challenger, defender, {
        ...params, engine, seed: nextSeed, ...opts, at: now(),
        run: async (p1, p2, gameSeed) => {
          const record = await runBrainMatch({ ...params, bestOf: LADDER_BEST_OF, p1: entrant(p1), p2: entrant(p2), seed: gameSeed, rules: state.rules });
          if (record.result.reason !== 'match' || !record.replay) {
            const detail = record.result.initErrors.filter(Boolean).join(' / ') || record.result.reason;
            throw new Error(`${p1.key} vs ${p2.key} 对局未正常结束：${detail}`);
          }
          return { winner: record.result.winner, wins: record.result.wins, checkpoint: record.replay.checkpoints.at(-1)! };
        },
      });
      nextSeed = (nextSeed + 0x85ebca6b) >>> 0;
      await saveState(state);
      const moveLabel = result.swapped ? (result.placement === 'insert' ? ` 插入 #${result.defenderRankBefore}` : ' 换位') : '';
      console.log(`#${result.seq} ${challenger} (#${result.challengerRankBefore}) vs ${defender} (#${result.defenderRankBefore}) ${result.score.join(':')}${moveLabel}${result.winner === 'draw' ? ' 平局' : ''}`);
      return result;
    };

    if (command === 'challenge') {
      await challenge(positionals[0]!, positionals[1]!);
      return;
    }
    if (command === 'debut') {
      const key = positionals[0]!;
      const result = await debutLadder(state, key, attempts, (challenger, defender) =>
        challenge(challenger, defender, { source: 'debut', placement: 'insert', ignoreRange: true }));
      console.log(`新秀定位完成：${key} #${result.startRank} -> #${result.endRank}（${result.played} 场，${result.wins} 胜）`);
      return;
    }
    for (let round = 0; round < rounds; round++) {
      const direction = dir === 'alternate' ? (state.roundCount % 2 === 0 ? 'up' : 'down') : dir;
      const { played, swaps } = await sweepLadder(state, direction, (c, d, roundId) => challenge(c, d, { roundId }));
      state.updatedAt = now();
      await saveState(state);
      console.log(`第 ${state.roundCount} 轮完成，${played} 场，${swaps ? `${swaps} 次换位` : '本轮无换位'}`);
      if (!swaps) break;
    }
  });
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
