import { parseArgs } from 'node:util';
import { loadCampaign } from './campaign-config';
import { runCampaign, type AttemptRow } from './campaign';

const USAGE = `用法：
  pnpm eval campaign <配置文件> [--dry-run] [--only <参赛 id>]`;

const [cmd, ...rest] = process.argv.slice(2);
const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
  'dry-run': { type: 'boolean' }, only: { type: 'string' },
} });

const table = (rows: AttemptRow[]) => rows.map(r => `  ${r.contestant}  ${r.task}  a${r.attempt}  ${r.status}`).join('\n');

async function main(): Promise<number> {
  const file = positionals[0];
  if (cmd === 'campaign' && file) {
    const cfg = loadCampaign(file);
    const rows = await runCampaign(cfg, { dryRun: values['dry-run'], only: values.only });
    console.log(`${values['dry-run'] ? '计划（未运行）' : '结果'}：${cfg.name}，共 ${rows.length} 次尝试\n${table(rows)}`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}

main().then(c => process.exit(c), e => { console.error((e as Error).message); process.exit(1); });
