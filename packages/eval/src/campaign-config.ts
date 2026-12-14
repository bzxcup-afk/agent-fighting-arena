import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { DEFAULT_RULES, RULE_IDS, type RulesId } from '@arena/sim';
import { BALANCES } from '@arena/spec';
import { z } from 'zod';
import { REPO_ROOT } from './anchors';
import { checkScoring, type Scoring } from './overall';
import { SKELETON_IDS, type SkeletonId } from './skeleton';

export const ID_RE = /^[a-z0-9][a-z0-9.@_-]*$/;
export const HOST_IDS = ['claude', 'grok', 'opencode', 'codex', 'dsh', 'antigravity'] as const;
export interface Contestant {
  id: string; host: typeof HOST_IDS[number]; model: string; effort?: string; note?: string;
  /** 这个参赛配置的尝试次数（缺省用战役的 attempts），例如某个宿主没额度时让另一个模型多跑几次 */
  attempts?: number;
}
export interface CampaignConfig {
  name: string;
  /** 循环赛用的规则版本（缺省 rules-0.5）；S3 起的战役写 rules-0.6，参赛模型的工作区也用它 */
  rules?: RulesId;
  /** 循环赛另用的规则版本（缺省同 rules）。作品做完后规则升级、只重跑循环赛时用，rules 仍记录工作区当时的规则 */
  tournamentRules?: RulesId;
  /** 参赛作品按哪个平衡版本校验（缺省为当前生效版本 bal-3）；复跑 S2 及以前的战役要写当时的版本 */
  balance?: string;
  contestants: Contestant[];
  tasks: { id: string; file: string; kind?: 'fighter' | 'ai'; fighter?: string }[];
  /** 每次尝试的对练限额（缺省 50） */
  spar?: number;
  /** 练习池 id（`eval/practice/<id>`）；缺省或 "none" = 只有陪练和示例的旧条件 */
  practice?: string;
  /** 骨架版本（S6 起由配置指定）；缺省 arena-humanoid-1 */
  skeleton?: SkeletonId;
  attempts: number;
  maxTurns: number;
  hours: number;
  /** 运行根：`runs/campaigns/` 与 workspaces 都相对它；缺省为本仓库根目录。题目文件总是相对本仓库根 */
  root: string;
  /** 键 `<contestant>/<task>` → 已有工作区（相对 root）；给出时该组只读这些工作区，不运行（无付费演练用） */
  workspaces?: Record<string, string[]>;
  /** 赛季总评权重（缺省见 overall.ts 的 DEFAULT_SCORING） */
  scoring?: Scoring;
}

const id = z.string().regex(ID_RE, '只能用小写字母、数字和 . @ _ -，且以字母或数字开头');
const schema = z.object({
  name: id,
  rules: z.enum(RULE_IDS).optional(),
  tournamentRules: z.enum(RULE_IDS).optional(),
  balance: z.string().refine(b => Object.hasOwn(BALANCES, b), b => ({ message: `未知的平衡版本 ${b}，可选：${Object.keys(BALANCES).join('、')}` })).optional(),
  contestants: z.array(z.object({
    id, host: z.enum(HOST_IDS), model: z.string().min(1), effort: z.string().optional(), note: z.string().optional(),
    attempts: z.number().int().min(1).max(10).optional(),
  }).strict()).min(1),
  tasks: z.array(z.object({ id, file: z.string().min(1), kind: z.enum(['fighter', 'ai']).optional(), fighter: id.optional() }).strict()).min(1),
  spar: z.number().int().min(1).max(200).optional(),
  practice: id.optional(),
  skeleton: z.enum(SKELETON_IDS).optional(),
  attempts: z.number().int().min(1).max(10),
  maxTurns: z.number().int().min(1),
  hours: z.number().min(0.1).max(3),
  root: z.string().optional(),
  workspaces: z.record(z.array(z.string().min(1)).min(1)).optional(),
  scoring: z.object({
    weights: z.object({ battle: z.number(), looks: z.number(), action: z.number() }).strict(),
    action: z.object({ read: z.number(), appeal: z.number(), smooth: z.number() }).strict(),
  }).strict().optional(),
}).strict();

/** 循环赛实际用的规则版本 */
export const tournamentRulesOf = (c: Pick<CampaignConfig, 'rules' | 'tournamentRules'>): RulesId => c.tournamentRules ?? c.rules ?? DEFAULT_RULES;

export function loadCampaign(file: string): CampaignConfig {
  const p = schema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!p.success) throw new Error(`战役配置 ${file} 不合法：${p.error.issues.map(i => `${i.path.join('.') || '配置'}: ${i.message}`).join('；')}`);
  const c = p.data;
  const root = c.root ? (isAbsolute(c.root) ? c.root : join(REPO_ROOT, c.root)) : REPO_ROOT;
  const dup = (xs: string[]) => xs.find((x, i) => xs.indexOf(x) !== i);
  const dc = dup(c.contestants.map(x => x.id));
  if (dc) throw new Error(`参赛配置 id 重复：${dc}`);
  const dt = dup(c.tasks.map(x => x.id));
  if (dt) throw new Error(`题目 id 重复：${dt}`);
  if (c.scoring) {
    try { checkScoring(c.scoring); } catch (e) { throw new Error(`战役配置 ${file}：${(e as Error).message}`); }
  }
  for (const t of c.tasks) if (!existsSync(join(REPO_ROOT, t.file))) throw new Error(`题目文件不存在：${t.file}`);
  for (const t of c.tasks) if (t.kind === 'ai' && !t.fighter) throw new Error(`战役配置 ${file}：题目 ${t.id} 是 ai 题，必须给 fighter（公共角色 id）`);
  if (new Set(c.tasks.map(t => t.kind ?? 'fighter')).size > 1) throw new Error(`战役配置 ${file}：一个战役里不能混合造角色题和 ai 题`);
  for (const k of Object.keys(c.workspaces ?? {})) {
    const [cid, tid] = k.split('/');
    if (!c.contestants.some(x => x.id === cid) || !c.tasks.some(x => x.id === tid) || k.split('/').length !== 2) {
      throw new Error(`workspaces 的键 ${k} 不是已有的 <参赛配置>/<题目>`);
    }
  }
  return { ...c, root };
}

/** AI 战役返回公共角色 id，普通战役返回 null */
export const isAiCampaign = (cfg: Pick<CampaignConfig, 'tasks'>): string | null => (cfg.tasks[0]?.kind === 'ai' ? cfg.tasks[0].fighter ?? null : null);

/** 战役用的练习池 id；没配（缺省或 "none"）返回 null */
export const practiceId = (cfg: Pick<CampaignConfig, 'practice'>): string | null => (cfg.practice && cfg.practice !== 'none' ? cfg.practice : null);
