import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAttempt, type AttemptResult } from '@arena/agent-kit';
import { REPO_ROOT } from './anchors';
import type { CampaignConfig } from './campaign-config';

export type AttemptStatus = AttemptResult['status'] | 'interrupted' | 'pending';
export interface AttemptRow { contestant: string; task: string; attempt: number; workspace: string; status: AttemptStatus }

export const campaignDir = (cfg: Pick<CampaignConfig, 'name' | 'root'>) => join(cfg.root, 'runs', 'campaigns', cfg.name);
const outRootOf = (cfg: CampaignConfig, contestant: string, task: string) => join(campaignDir(cfg), contestant, task);

/** 看磁盘判断一次尝试的状态：有 attempt.json → 读出；工作区在但没有 → 中断过；工作区不在 → 待运行 */
function statusOf(ws: string): AttemptStatus {
  const f = join(ws, '.arena', 'attempt.json');
  if (existsSync(f)) return (JSON.parse(readFileSync(f, 'utf8')) as AttemptResult).status;
  return existsSync(ws) ? 'interrupted' : 'pending';
}

export function planCampaign(cfg: CampaignConfig): AttemptRow[] {
  const rows: AttemptRow[] = [];
  for (const c of cfg.contestants) {
    for (const t of cfg.tasks) {
      const mapped = cfg.workspaces?.[`${c.id}/${t.id}`];
      if (mapped) {
        mapped.forEach((rel, i) => {
          const ws = join(cfg.root, rel);
          if (!existsSync(ws)) throw new Error(`workspaces 里的工作区不存在：${rel}`);
          rows.push({ contestant: c.id, task: t.id, attempt: i + 1, workspace: ws, status: statusOf(ws) });
        });
        continue;
      }
      for (let n = 1; n <= cfg.attempts; n++) {
        const ws = join(outRootOf(cfg, c.id, t.id), `${c.host}-a${n}`);
        rows.push({ contestant: c.id, task: t.id, attempt: n, workspace: ws, status: statusOf(ws) });
      }
    }
  }
  return rows;
}

function save(cfg: CampaignConfig, rows: AttemptRow[]): void {
  mkdirSync(campaignDir(cfg), { recursive: true });
  writeFileSync(join(campaignDir(cfg), 'campaign.json'), JSON.stringify(rows, null, 2) + '\n');
}

/**
 * 依次运行所有待运行的尝试（不并行：限额与墙钟按单次尝试计，宿主 CLI 与 Docker 资源有限）。
 * 中断过的尝试（工作区在、没有 attempt.json）记为 interrupted，绝不重跑或覆盖——按 spec §8.3 那个工作区已经用过了。
 */
export async function runCampaign(cfg: CampaignConfig, o: { run?: typeof runAttempt; only?: string; dryRun?: boolean } = {}): Promise<AttemptRow[]> {
  const run = o.run ?? runAttempt;
  const rows = planCampaign(cfg);
  if (o.only && !cfg.contestants.some(c => c.id === o.only)) throw new Error(`没有参赛配置 ${o.only}`);
  if (o.dryRun) return rows;
  const placeholder = cfg.contestants.find(c => (!o.only || c.id === o.only) && /[<>]/.test(c.model));
  if (placeholder) throw new Error(`参赛配置 ${placeholder.id} 的模型还是占位符（${placeholder.model}），先在配置里填上真实模型再运行`);
  const mapped = new Set(Object.keys(cfg.workspaces ?? {}));
  const taskOf = (id: string) => cfg.tasks.find(t => t.id === id);
  const taskText = new Map(cfg.tasks.map(t => [t.id, readFileSync(join(REPO_ROOT, t.file), 'utf8').trim()]));
  save(cfg, rows);
  for (const r of rows) {
    if (r.status !== 'pending' || mapped.has(`${r.contestant}/${r.task}`)) continue;
    if (o.only && r.contestant !== o.only) continue;
    const c = cfg.contestants.find(x => x.id === r.contestant)!;
    try {
      const res = await run({
        host: c.host, task: taskText.get(r.task)!, outRoot: outRootOf(cfg, c.id, r.task), attempt: r.attempt,
        model: c.model, effort: c.effort, maxTurns: cfg.maxTurns, wallMs: Math.round(cfg.hours * 3_600_000),
        ...(taskOf(r.task)?.kind === 'ai' ? { ai: { fighter: taskOf(r.task)!.fighter! } } : {}), ...(cfg.spar ? { spar: cfg.spar } : {}),
      });
      r.status = res.status;
    } catch (e) {
      r.status = statusOf(r.workspace) === 'pending' ? 'pending' : 'interrupted';
      save(cfg, rows);
      throw e;
    }
    save(cfg, rows);
  }
  return rows;
}
