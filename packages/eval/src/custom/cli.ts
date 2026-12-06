import { parseArgs } from 'node:util';
import { relative, resolve, sep } from 'node:path';
import { REPO_ROOT } from '../anchors';
import { newOrder } from './new-order';
import { runOrder } from './run';

const USAGE = `用法：
  pnpm custom new <id> [--host <宿主>] [--model <模型>]   由模板生成 custom/orders/<id>.md
  pnpm custom order <需求单.md> [--dry-run]               按需求单造一个定制角色（--dry-run 只检查并打印任务说明）`;

const [cmd, ...rest] = process.argv.slice(2);
const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
  host: { type: 'string' }, model: { type: 'string' }, 'dry-run': { type: 'boolean' },
} });

async function main(): Promise<number> {
  if (cmd === 'new' && positionals[0]) {
    const p = newOrder(positionals[0], { host: values.host, model: values.model });
    const rel = relative(REPO_ROOT, p).split(sep).join('/');
    console.log(`已生成需求单：${rel}\n改好 frontmatter、在各节下面写要求，然后：pnpm custom order ${rel}`);
    return 0;
  }
  if (cmd === 'order' && positionals[0]) {
    const r = await runOrder(resolve(positionals[0]), { dryRun: values['dry-run'] });
    if (r.kind === 'dry-run') { console.log(`检查通过。工作区将建在：${r.workspace}\n\n--- TASK.md ---\n${r.task}`); return 0; }
    if (r.kind === 'failed') { console.error(`没有报名（${r.status}）。工作区保留在：${r.workspace}（看 .arena/attempt.json 与对话记录）`); return 1; }
    console.log(`定制角色 ${r.meta.name}（${r.meta.id}）已保存到 ${relative(REPO_ROOT, r.dir)}\n运行 pnpm arena:prepare 后在对战台「定制角色」分组里找到它。`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}
main().then(c => { process.exitCode = c; }, e => { console.error((e as Error).message); process.exitCode = 1; });
