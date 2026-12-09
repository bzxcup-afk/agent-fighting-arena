// 新旧通用 AI 对照：当前 generic.js 对另一份 generic.js（如 git show main:packages/ai-runtime/brains/generic.js 导出的旧版），
// 四种风格 × 锚点角色两两组合 × 换位 × 2 个种子。输出当前版本的得分率和双方打法计数。
// 用法：pnpm exec tsx packages/eval/scripts/generic-h2h.ts [rules-0.7] <旧 generic.js>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPack, runBrainMatch, type BrainRef } from '@arena/harness';
import { GENERIC_STYLES } from '../../ai-runtime/src/styles';
import { LATEST_RULES, type RulesId } from '@arena/sim';
import { FROZEN_BALANCE } from '@arena/spec';
import { ensureAnchorsBuilt, REPO_ROOT } from '../src/anchors';

const rules = (process.argv[2] ?? LATEST_RULES) as RulesId;
if (!process.argv[3]) throw new Error('用法：generic-h2h.ts <规则版本> <旧 generic.js>');
const oldSrc = readFileSync(process.argv[3], 'utf8');
const newSrc = readFileSync(join(REPO_ROOT, 'packages/ai-runtime/brains/generic.js'), 'utf8');
const packs = (await ensureAnchorsBuilt()).map(a => loadPack(a.dir, { balance: FROZEN_BALANCE }));
let pts = 0, games = 0;
const tot: Record<string, [number, number]> = {};
for (const [style, strategy] of Object.entries(GENERIC_STYLES)) {
  const N: BrainRef = { name: 'new', source: newSrc, hash: 'n', strategy };
  const O: BrainRef = { name: 'old', source: oldSrc, hash: 'o', strategy };
  for (const pa of packs) for (const pb of packs) for (const side of [0, 1] as const) for (const seed of [1, 2]) {
    const [p1, p2] = side === 0 ? [{ pack: pa, brain: N }, { pack: pb, brain: O }] : [{ pack: pb, brain: O }, { pack: pa, brain: N }];
    const m = await runBrainMatch({ p1, p2, seed, rules });
    games++;
    pts += m.result.winner === side ? 1 : m.result.winner === null ? 0.5 : 0;
    for (const t of m.telemetry) t.sides.forEach((s, i) => {
      for (const [k, v] of Object.entries(s.style ?? {})) { tot[k] ??= [0, 0]; tot[k]![i === side ? 0 : 1] += v; }
    });
  }
}
console.log(`新版得分率 ${(pts / games * 100).toFixed(1)}%（${games} 场）`);
console.log('计数 [新, 旧]', JSON.stringify(tot));
