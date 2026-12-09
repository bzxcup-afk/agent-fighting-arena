// 逐场重放循环赛回放，核对检查点与当前引擎是否完全一致。
// 用法：pnpm exec tsx packages/eval/scripts/verify-replays.ts <战役配置.json | summary.json> [--mode own|generic] [--balance bal-X]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadPack, type FighterPack, type MatchRecord } from '@arena/harness';
import { playReplay } from '@arena/sim';
import { campaignDir } from '../src/campaign';
import { loadCampaign } from '../src/campaign-config';

interface SummaryFile {
  mode: string;
  rules?: string;
  balance?: string;
  works: { key: string; dir: string; balance?: string }[];
  results: { index: number; p1: string; p2: string; error: string | null; replayFile: string | null }[];
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { mode: { type: 'string', default: 'own' }, balance: { type: 'string' } },
});
const [target] = positionals;
if (!target) {
  console.error('用法: pnpm exec tsx packages/eval/scripts/verify-replays.ts <战役配置.json | summary.json> [--mode own|generic] [--balance bal-X]');
  process.exit(2);
}

const raw = JSON.parse(readFileSync(target, 'utf8')) as Partial<SummaryFile>;
let summaryPath = target;
let cfgBalance: string | undefined;
if (!Array.isArray(raw.results)) {
  const cfg = loadCampaign(target);
  cfgBalance = cfg.balance;
  summaryPath = join(campaignDir(cfg), `tournament-${values.mode}`, 'summary.json');
}

const summary = JSON.parse(readFileSync(summaryPath, 'utf8')) as SummaryFile;
const defaultBal = values.balance ?? summary.balance ?? cfgBalance;
const packs = new Map<string, FighterPack>();
for (const w of summary.works) {
  const bal = w.balance ?? defaultBal;
  packs.set(w.key, loadPack(w.dir, bal ? { balance: bal } : { legacy: true }));
}

let checked = 0;
let checkpoints = 0;
const rulesSet = new Set<string>();
for (const r of summary.results) {
  if (r.error || !r.replayFile) throw new Error(`第 ${r.index} 场有错或缺少回放：${r.error ?? '无 replayFile'}`);
  const file = JSON.parse(readFileSync(r.replayFile, 'utf8')) as { record?: MatchRecord } & Partial<MatchRecord>;
  const rec = (file.record ?? file) as MatchRecord;
  if (!rec.replay) throw new Error(`第 ${r.index} 场没有 replay 数据`);
  const p1 = packs.get(r.p1);
  const p2 = packs.get(r.p2);
  if (!p1 || !p2) throw new Error(`第 ${r.index} 场找不到作品：${r.p1} vs ${r.p2}`);
  const re = playReplay(p1.fighter, p2.fighter, rec.replay);
  const bad = re.checkpoints.findIndex((c, i) => c !== rec.replay!.checkpoints[i]);
  if (bad >= 0 || re.checkpoints.length !== rec.replay.checkpoints.length) {
    throw new Error(`第 ${r.index} 场（${r.p1} vs ${r.p2}，${rec.replay.rules}）第 ${bad} 个检查点不一致`);
  }
  checked++;
  checkpoints += re.checkpoints.length;
  rulesSet.add(rec.replay.rules);
}

console.log(`✓ ${summaryPath}：${checked} 场、${checkpoints} 个检查点全部一致（rules: ${[...rulesSet].join(', ')}）`);
