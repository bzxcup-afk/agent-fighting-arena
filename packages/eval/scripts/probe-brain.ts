import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { loadPack, runBrainMatch, type BrainRef, type Entrant, type StyleStats } from '@arena/harness';
import { COMPATIBLE_RULES, LATEST_RULES, type RulesId } from '@arena/sim';
import { FROZEN_BALANCE } from '@arena/spec';
import { ensureAnchorsBuilt } from '../src/anchors';

const [packDir, brainFile, rulesArg = LATEST_RULES] = process.argv.slice(2);
if (!packDir || !brainFile) throw new Error('用法：probe-brain.ts <角色包目录> <brain.js> [rules-0.7]');
if (!COMPATIBLE_RULES.some(id => id === rulesArg)) throw new Error('未知规则版本：' + rulesArg);
const rules = rulesArg as RulesId;
const pack = loadPack(packDir, { balance: FROZEN_BALANCE }); // 探针用的是冻结锚点的角色
const source = readFileSync(brainFile, 'utf8');
const probe: BrainRef = {
  name: 'probe', source, hash: createHash('sha256').update(source).digest('hex'), strategy: pack.brain.strategy,
};
const anchors = (await ensureAnchorsBuilt()).map(a => loadPack(a.dir, { balance: FROZEN_BALANCE }));

// 同一角色包和策略，双方换位，在相同起始半距和种子下各打一遍。
async function score(brain: BrainRef) {
  let points = 0;
  let games = 0;
  const style: StyleStats = { hops: 0, jumps: 0, airAttacks: 0, normals: 0, midNormals: 0, recoveryCounters: 0, projJumped: 0, pushblocks: 0, rollsBack: 0, rollsFwd: 0, rollPunished: 0 };
  const metrics = Object.keys(style) as (keyof StyleStats)[];
  for (const opponent of anchors) for (const side of [0, 1] as const) {
    const me: Entrant = { pack, brain };
    const them: Entrant = { pack: opponent };
    const [p1, p2] = side === 0 ? [me, them] : [them, me];
    for (const startX of [1500, 2500]) for (const seed of [1, 2, 3]) {
      const match = await runBrainMatch({ p1, p2, startX, seed, rules });
      if (match.result.reason !== 'match') {
        throw new Error(`${brain.name} vs ${opponent.id}，P${side + 1}，半距 ${startX}，种子 ${seed}：${match.result.reason} ${match.result.initErrors.join(' ')}`);
      }
      games++;
      points += match.result.winner === side ? 1 : match.result.winner === null ? 0.5 : 0;
      for (const round of match.telemetry) {
        const stats = round.sides[side].style;
        if (stats) for (const key of metrics) style[key] += stats[key];
      }
    }
  }
  return { rate: (points / games * 100).toFixed(1) + '%', games, ...style };
}

console.log('原大脑', JSON.stringify(await score(pack.brain)));
console.log('探针  ', JSON.stringify(await score(probe)));
