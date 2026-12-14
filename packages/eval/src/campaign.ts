import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { applySkeleton, assertSkeletonConsistent } from './skeleton';
import { DEFAULT_RULES } from '@arena/sim';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { runAttempt, type AttemptResult } from '@arena/agent-kit';
import { REPO_ROOT } from './anchors';
import type { CampaignConfig } from './campaign-config';
import { assertPracticeReady } from './practice-check';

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
      for (let n = 1; n <= (c.attempts ?? cfg.attempts); n++) {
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
/** 宿主会沿目录向上读取的说明文件与仓库标记：评测工作区的任何一级父目录都不能有 */
// opencode 还读 CONTEXT.md；grok 还读 CLAUDE.local.md、AGENT.md、.claude/CLAUDE*.md 与 .grok / .claude / .cursor 的 rules/ 目录。
// 只列具体文件与 rules 目录，不列整个 .claude/：用户主目录下的 ~/.claude 是 Claude Code 的配置目录，本身不是说明来源
const INSTRUCTION_MARKERS = [
  'AGENTS.md', 'AGENT.md', 'CLAUDE.md', 'CLAUDE.local.md', 'GROK.md', 'CONTEXT.md', '.git', 'opencode.json', 'opencode.jsonc', '.opencode',
  join('.claude', 'CLAUDE.md'), join('.claude', 'CLAUDE.local.md'), join('.claude', 'rules'), join('.cursor', 'rules'), join('.grok', 'rules'),
  // Antigravity：工作区规则 GEMINI.md 与 .agents 下的 rules / workflows
  'GEMINI.md', join('.agents', 'rules'), join('.agents', 'workflows'),
];

/** Antigravity 的全局规则：~/.gemini/GEMINI.md 会注入每个对话，工作区无法抵消 */
export function antigravityGlobalLeaks(home: string): string[] {
  const p = join(home, '.gemini', 'GEMINI.md');
  return existsSync(p) ? [p] : [];
}

/** opencode 的全局说明来源：全局 AGENTS.md，以及全局配置里的 instructions / agent / mode（会与工作区配置合并，工作区无法抵消） */
export function opencodeGlobalLeaks(configDir: string): string[] {
  const found: string[] = [];
  if (existsSync(join(configDir, 'AGENTS.md'))) found.push(join(configDir, 'AGENTS.md'));
  for (const f of ['config.json', 'opencode.json', 'opencode.jsonc']) {
    const p = join(configDir, f);
    if (!existsSync(p)) continue;
    const text = readFileSync(p, 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1');
    let cfg: Record<string, unknown>;
    try { cfg = JSON.parse(text) as Record<string, unknown>; } catch { found.push(`${p}（无法解析）`); continue; }
    for (const k of ['instructions', 'agent', 'mode']) if (k in cfg) found.push(`${p} 的 ${k}`);
  }
  return found;
}

export function instructionFilesAbove(dir: string): string[] {
  const found: string[] = [];
  let d = resolve(dir);
  for (;;) {
    for (const m of INSTRUCTION_MARKERS) if (existsSync(join(d, m))) found.push(join(d, m));
    const up = dirname(d);
    if (up === d) break;
    d = up;
  }
  return found;
}

/** 开跑前的宿主隔离检查（战役与定制下单共用）：工作区父目录不能有说明文件，参赛宿主的全局配置不能注入说明 */
export function assertHostIsolation(dir: string, hosts: Iterable<string>, o: { opencodeConfigDir?: string; home?: string } = {}): void {
  const leaks = instructionFilesAbove(dir);
  if (leaks.length) throw new Error(`工作区的父目录里有宿主会读取的说明文件或仓库标记：${leaks.join('、')}。把 root 改到仓库之外的干净目录（例如 /tmp/arena-runs 或独立数据盘目录）`);
  const hs = new Set(hosts);
  if (hs.has('opencode')) {
    const g = opencodeGlobalLeaks(o.opencodeConfigDir ?? join(homedir(), '.config', 'opencode'));
    if (g.length) throw new Error(`opencode 全局配置里有会注入参赛宿主的说明：${g.join('、')}。先移走或删掉这些设置再运行`);
  }
  if (hs.has('antigravity')) {
    const g = antigravityGlobalLeaks(o.home ?? homedir());
    if (g.length) throw new Error(`Antigravity 的全局规则会注入参赛对话：${g.join('、')}。先移走再运行`);
  }
}

export async function runCampaign(cfg: CampaignConfig, o: { run?: typeof runAttempt; only?: string; dryRun?: boolean; /** 练习池所在目录（测试注入；缺省 eval/practice） */ practiceRoot?: string; /** 锚点目录（测试注入；缺省构建并核对 eval/anchors） */ anchors?: { id: string; dir: string }[]; /** opencode 全局配置目录（测试注入；缺省 ~/.config/opencode） */ opencodeConfigDir?: string; /** 用户主目录（测试注入；缺省 os.homedir()） */ home?: string } = {}): Promise<AttemptRow[]> {
  const run = o.run ?? runAttempt;
  const rows = planCampaign(cfg);
  if (o.only && !cfg.contestants.some(c => c.id === o.only)) throw new Error(`没有参赛配置 ${o.only}`);
  // 骨架在 dry-run 也检查，让配置与环境不一致在花钱前暴露
  assertSkeletonConsistent(cfg, rows);
  applySkeleton(cfg);
  if (o.dryRun) return rows;
  const pool = await assertPracticeReady(cfg, rows, { practiceRoot: o.practiceRoot, anchors: o.anchors });
  // 只在真的要启动宿主时检查隔离：只读已有工作区的演练战役可以留在仓库里
  const mappedKeys = new Set(Object.keys(cfg.workspaces ?? {}));
  const toRun = rows.filter(r => r.status === 'pending' && !mappedKeys.has(`${r.contestant}/${r.task}`) && (!o.only || r.contestant === o.only));
  if (toRun.length) assertHostIsolation(campaignDir(cfg), toRun.map(r => cfg.contestants.find(c => c.id === r.contestant)!.host), { opencodeConfigDir: o.opencodeConfigDir, home: o.home });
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
        ...(pool ? { practice: { dir: pool.dir } } : {}),
        // 工作区和循环赛用同一个规则版本
        rules: cfg.rules ?? DEFAULT_RULES,
        // 平衡版本同样固定：ACTIVE_BALANCE 升级后，进行中的战役追加尝试仍按战役声明的版本校验
        ...(cfg.balance ? { balance: cfg.balance } : {}),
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
