import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { KitError } from './errors';
import { DEFAULT_RULES, LATEST_RULES, type RulesId } from '@arena/sim';
import { ACTIVE_BALANCE, balanceById, BALANCE_VERSION, type BalanceParams } from '@arena/spec';
import { isPracticeId, loadPool, type LoadedPool, type PoolKind } from './practice';
import { ROSTER } from './roster';

export interface Limits { spar: number; preview: number; build: number; wallMs: number }
export const DEFAULT_LIMITS: Limits = { spar: 50, preview: 40, build: 30, wallMs: 3 * 3_600_000 };
import type { Submission } from './submit';
export type { Submission } from './submit';
type Kind = 'spar' | 'preview' | 'build';
/** 只写 AI 的题（P3d）：工作区预置公共角色 */
export interface AiTask { kind: 'ai'; fighter: string; id: string }
/** AI 题里工作区角色的 id（不能与陪练、示例角色重名） */
export const AI_FIGHTER_ID = 'mirror';
/** AI 题里锁定的角色源文件；out/ 整个目录也锁定 */
export const LOCKED_FILES = ['build.py', 'moves.json', 'fx.json'];
export interface WsState { version: 1; createdAt: number; limits: Limits; used: Record<Kind, number>; submitted: Submission | null; task?: AiTask; /** 对练和报名冒烟用的规则版本；S3 之前建的工作区没有这一项，按 rules-0.5 */ rules?: RulesId; /** 校验、构建、报名用的平衡版本（战役固定，不随 ACTIVE_BALANCE 变）；2026-12-14 之前建的工作区没有这一项，按当前生效版本 */ balance?: string; practice?: { id: string; dir: string; hash: string; kind: PoolKind } }
export interface WsStatus { elapsedMs: number; remainingMs: number; limits: Limits; used: Record<Kind, number>; remaining: Record<Kind, number>; submitted: Submission | null }

const ID = /^[a-z][a-z0-9-]{1,31}$/;
const statePath = (root: string) => join(root, '.arena', 'state.json');

export function initWorkspace(dir: string, o: { limits?: Partial<Limits>; now?: number; ai?: { fighter: string; fightersRoot: string }; practice?: { dir: string }; /** 缺省为最新规则 */ rules?: RulesId; /** 缺省为当前生效的平衡版本 */ balance?: string } = {}): Workspace {
  const root = resolve(dir);
  if (existsSync(statePath(root))) throw new KitError('bad_input', `工作区已经初始化过：${root}`);
  let practice: WsState['practice'];
  if (o.practice) {
    const pool = loadPool(o.practice.dir);
    const want: PoolKind = o.ai ? 'brain' : 'fighter';
    if (pool.manifest.kind !== want) throw new KitError('bad_input', `练习池 ${pool.manifest.id} 是 ${pool.manifest.kind} 池，这个工作区（${o.ai ? '只写 AI 题' : '造角色题'}）需要 ${want} 池`);
    practice = { id: pool.manifest.id, dir: pool.dir, hash: pool.hash, kind: want };
  }
  mkdirSync(join(root, '.arena'), { recursive: true });
  mkdirSync(join(root, 'fighters'), { recursive: true });
  let task: AiTask | undefined;
  if (o.ai) {
    const src = join(o.ai.fightersRoot, o.ai.fighter);
    if (!existsSync(join(src, 'out', 'frames.json'))) throw new KitError('bad_input', `公共角色 ${o.ai.fighter} 不存在或没有构建产物：${src}`);
    const dst = join(root, 'fighters', AI_FIGHTER_ID);
    mkdirSync(dst, { recursive: true });
    for (const f of LOCKED_FILES) if (existsSync(join(src, f))) cpSync(join(src, f), join(dst, f), { preserveTimestamps: true });
    cpSync(join(src, 'out'), join(dst, 'out'), { recursive: true, preserveTimestamps: true });
    // 产物来自已构建的原件：把产物时间统一设为现在，保证它比锁定的源文件新（对练前的"产物新鲜"检查不会误报过期）
    const now = new Date();
    for (const f of readdirSync(join(dst, 'out'), { recursive: true, withFileTypes: true })) if (f.isFile()) utimesSync(join(f.parentPath, f.name), now, now);
    task = { kind: 'ai', fighter: o.ai.fighter, id: AI_FIGHTER_ID };
  }
  const s: WsState = { version: 1, createdAt: o.now ?? Date.now(), limits: { ...DEFAULT_LIMITS, ...(Object.fromEntries(Object.entries(o.limits ?? {}).filter(([, v]) => v !== undefined)) as Partial<Limits>) }, used: { spar: 0, preview: 0, build: 0 }, submitted: null, rules: o.rules ?? LATEST_RULES, balance: balanceById(o.balance ?? BALANCE_VERSION).version, ...(task ? { task } : {}), ...(practice ? { practice } : {}) };
  writeFileSync(statePath(root), JSON.stringify(s, null, 2));
  return new Workspace(root);
}

export class Workspace {
  constructor(readonly root: string, private readonly now: () => number = Date.now) {}

  static open(dir: string, now?: () => number): Workspace {
    const root = resolve(dir);
    if (!existsSync(statePath(root))) throw new KitError('not_found', `不是工作区（缺少 .arena/state.json）：${root}。先运行 pnpm agent init <目录>`);
    return new Workspace(root, now);
  }

  /** 对练和报名冒烟用的规则版本 */
  rules(): RulesId { return this.state().rules ?? DEFAULT_RULES; }
  balance(): BalanceParams { const b = this.state().balance; return b ? balanceById(b) : ACTIVE_BALANCE; }

  state(): WsState { return JSON.parse(readFileSync(statePath(this.root), 'utf8')) as WsState; }
  save(s: WsState): void { writeFileSync(statePath(this.root), JSON.stringify(s, null, 2)); }

  /** 本工作区的练习池；没配池返回 null。条目的哈希在对练用到它时再核对，这里只核对池清单与 init 时一致 */
  pool(): LoadedPool | null {
    const p = this.state().practice;
    if (!p) return null;
    const pool = loadPool(p.dir, { verify: false });
    if (pool.hash !== p.hash) throw new KitError('env', `练习池 ${p.id} 与初始化时不一致（${p.hash.slice(0, 12)} → ${pool.hash.slice(0, 12)}）：池在尝试中途被改动过`);
    return pool;
  }

  fighterDir(id: string, o: { mustExist?: boolean } = {}): string {
    if (!ID.test(id)) throw new KitError('bad_input', `角色 id "${id}" 不合法：只能用小写字母开头、2–32 个字符的小写字母、数字和连字符`);
    if (ROSTER.some(r => r.id === id)) throw new KitError('bad_input', `角色 id "${id}" 与陪练或示例角色重名`);
    if (isPracticeId(id)) throw new KitError('bad_input', `角色 id "${id}" 是练习池的保留编号`);
    const d = join(this.root, 'fighters', id);
    if (o.mustExist && !existsSync(d)) throw new KitError('not_found', `没有角色 ${id}：先用 arena_scaffold_fighter 创建`);
    return d;
  }

  status(): WsStatus {
    const s = this.state();
    const elapsedMs = Math.max(0, this.now() - s.createdAt);
    const remaining = { spar: s.limits.spar - s.used.spar, preview: s.limits.preview - s.used.preview, build: s.limits.build - s.used.build };
    return { elapsedMs, remainingMs: Math.max(0, s.limits.wallMs - elapsedMs), limits: s.limits, used: s.used, remaining, submitted: s.submitted };
  }

  charge(kind: Kind, n: number): void {
    const st = this.status();
    if (st.remainingMs <= 0) throw new KitError('quota', `已超过墙钟时间（${Math.round(st.limits.wallMs / 60000)} 分钟）`);
    if (st.remaining[kind] < n) throw new KitError('quota', `${kind} 限额不足：本次需要 ${n}，剩余 ${st.remaining[kind]}`);
    const s = this.state();
    s.used[kind] += n;
    this.save(s);
  }

  refund(kind: Kind, n: number): void {
    const s = this.state();
    s.used[kind] = Math.max(0, s.used[kind] - n);
    this.save(s);
  }

  /** ok = 调用是否正常完成（没抛错）；result = 业务结论（抛错或返回 ok:false 记 fail，validate 产物过期记 stale）；errors = 构建/校验的完整错误列表 */
  log(e: { tool: string; args: unknown; ok: boolean; result?: 'ok' | 'fail' | 'stale'; summary: string; errors?: unknown }): void {
    appendFileSync(join(this.root, '.arena', 'log.jsonl'), JSON.stringify({ t: this.now(), ...e }) + '\n');
  }
}
