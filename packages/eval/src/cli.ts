import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadCampaign } from './campaign-config';
import { campaignDir, runCampaign, type AttemptRow } from './campaign';
import { collectWorks, runTournament } from './tournament';

const USAGE = `用法：
  pnpm eval campaign <配置文件> [--dry-run] [--only <参赛 id>]
  pnpm eval tournament <配置文件> [--mode own|generic] [--repeats 3] [--workers 6]`;

/** 与 arena_spar 相同的两个起始距离 */
export const TOURNAMENT_START_XS = [1500, 2500];
export const TOURNAMENT_SEED = 1;

const [cmd, ...rest] = process.argv.slice(2);
const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
  'dry-run': { type: 'boolean' }, only: { type: 'string' },
  mode: { type: 'string', default: 'own' }, repeats: { type: 'string', default: '3' }, workers: { type: 'string', default: '6' },
} });

const table = (rows: AttemptRow[]) => rows.map(r => `  ${r.contestant}  ${r.task}  a${r.attempt}  ${r.status}`).join('\n');
const posInt = (s: string, name: string) => {
  const n = Number(s);
  if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} 必须是非负整数：${s}`);
  return n;
};

async function main(): Promise<number> {
  const file = positionals[0];
  if (cmd === 'campaign' && file) {
    const cfg = loadCampaign(file);
    const rows = await runCampaign(cfg, { dryRun: values['dry-run'], only: values.only });
    console.log(`${values['dry-run'] ? '计划（未运行）' : '结果'}：${cfg.name}，共 ${rows.length} 次尝试\n${table(rows)}`);
    return 0;
  }
  if (cmd === 'tournament' && file) {
    const mode = values.mode;
    if (mode !== 'own' && mode !== 'generic') throw new Error(`--mode 只能是 own 或 generic：${mode}`);
    const repeats = posInt(values.repeats, 'repeats');
    if (repeats < 1) throw new Error('--repeats 至少为 1');
    const cfg = loadCampaign(file);
    const works = await collectWorks(cfg);
    const outDir = join(campaignDir(cfg), `tournament-${mode}`);
    const { results } = await runTournament(works, { mode, repeats, startXs: TOURNAMENT_START_XS, seed: TOURNAMENT_SEED, workers: posInt(values.workers, 'workers'), outDir });
    console.log(`循环赛（${mode}）：${works.length} 件作品，${results.length} 场，结果写在 ${join(outDir, 'summary.json')}`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}

main().then(c => process.exit(c), e => { console.error((e as Error).message); process.exit(1); });
