import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { BrainRef } from '@arena/harness';
import { strategyDefaults, validateManifest } from '@arena/spec';
import { z } from 'zod';
import { KitError } from './errors';
import type { RosterEntry } from './roster';

export type PoolKind = 'fighter' | 'brain';
export const PRACTICE_ID = /^practice-\d{2,}$/;
export const isPracticeId = (id: string): boolean => PRACTICE_ID.test(id);

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');

const entrySchema = z.object({
  id: z.string().regex(PRACTICE_ID),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  tier: z.enum(['strong', 'mid', 'weak']),
  cost: z.object({ total: z.number(), budget: z.number() }).strict().nullable(),
  origin: z.object({ campaign: z.string(), v: z.number().int(), entryId: z.string(), rate: z.number(), rules: z.string() }).strict(),
  balance: z.string().optional(),
}).strict();
const manifestSchema = z.object({
  v: z.literal(1),
  id: z.string().regex(/^[a-z0-9][a-z0-9.@_-]*$/),
  kind: z.enum(['fighter', 'brain']),
  frozenAt: z.string(),
  /** 条目冻结时的平衡版本：造角色池的条目按它校验、原样出场。S3 之前建的池没有这一项，按 FROZEN_BALANCE（bal-2） */
  balance: z.string().optional(),
  seed: z.number().int(),
  entries: z.array(entrySchema).min(1),
}).strict();
export type PoolEntry = z.infer<typeof entrySchema>;
export type PoolManifest = z.infer<typeof manifestSchema>;
export interface LoadedPool { dir: string; manifest: PoolManifest; hash: string }

/** 池条目里参与哈希的文件（不含 build.py、DESIGN.md）；brain 条目只有 brain.js 与可选的 manifest.json（策略旋钮） */
const FILES: Record<PoolKind, string[]> = {
  fighter: ['fx.json', 'manifest.json', 'brain.js', 'moves.json'],
  brain: ['brain.js', 'manifest.json'],
};
export const entryFiles = (kind: PoolKind, dir: string): string[] => FILES[kind].filter(f => existsSync(join(dir, f)));

export function entryHash(kind: PoolKind, dir: string): string {
  const parts = entryFiles(kind, dir).map(f => `${f}\n${sha(readFileSync(join(dir, f)))}\n`).join('');
  const frames = kind === 'fighter' ? `out/frames.json\n${sha(readFileSync(join(dir, 'out', 'frames.json')))}\n` : '';
  return sha(parts + frames);
}

export function poolHash(m: Pick<PoolManifest, 'kind' | 'entries'>): string {
  // 清单里 agent 能看到的字段（成本、档位、来源）也进哈希：尝试中途改它们也会被 Workspace.pool() 发现
  const row = (e: PoolEntry) => [
    e.id, e.hash, e.tier, e.cost ? [e.cost.total, e.cost.budget] : null,
    [e.origin.campaign, e.origin.v, e.origin.entryId, e.origin.rate, e.origin.rules],
    ...(e.balance !== undefined ? [e.balance] : []),
  ];
  return sha(JSON.stringify({ kind: m.kind, entries: [...m.entries].sort((a, b) => a.id.localeCompare(b.id)).map(row) }));
}

export const poolEntryDir = (pool: LoadedPool, id: string): string => join(pool.dir, id);

export function verifyPoolEntry(pool: LoadedPool, id: string): void {
  const e = pool.manifest.entries.find(x => x.id === id);
  if (!e) throw new KitError('not_found', `练习池 ${pool.manifest.id} 里没有 ${id}`);
  const dir = poolEntryDir(pool, id);
  const need = pool.manifest.kind === 'fighter' ? join(dir, 'out', 'frames.json') : join(dir, 'brain.js');
  if (!existsSync(need)) throw new KitError('env', `练习池条目 ${id} 缺少 ${need}`);
  if (entryHash(pool.manifest.kind, dir) !== e.hash) throw new KitError('env', `练习池条目 ${id} 与冻结时不一致（池 ${pool.manifest.id}）`);
}

export function loadPool(dirIn: string, o: { verify?: boolean } = {}): LoadedPool {
  const dir = resolve(dirIn);
  const file = join(dir, 'pool.json');
  if (!existsSync(file)) throw new KitError('bad_input', `不是练习池（缺少 pool.json）：${dir}`);
  const p = manifestSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!p.success) throw new KitError('bad_input', `练习池清单不合法 ${file}：${p.error.issues.map(i => `${i.path.join('.') || '清单'}: ${i.message}`).join('；')}`);
  const ids = p.data.entries.map(e => e.id);
  const dup = ids.find((x, i) => ids.indexOf(x) !== i);
  if (dup) throw new KitError('bad_input', `练习池清单里编号重复：${dup}`);
  const pool: LoadedPool = { dir, manifest: p.data, hash: poolHash(p.data) };
  if (o.verify ?? true) for (const id of ids) verifyPoolEntry(pool, id);
  return pool;
}

/** brain 条目：brain.js 源码 + manifest 里的策略旋钮默认值 */
export function loadPoolBrain(dir: string, name: string): BrainRef {
  const source = readFileSync(join(dir, 'brain.js'), 'utf8');
  const mp = join(dir, 'manifest.json');
  const m = existsSync(mp) ? validateManifest(JSON.parse(readFileSync(mp, 'utf8'))) : null;
  if (m && !m.ok) throw new KitError('env', `练习池条目 ${name} 的 manifest.json 不合法`);
  return { name, source, hash: sha(source), strategy: strategyDefaults(m?.manifest ?? null) };
}

type MovesLike = { moves: Record<string, { block: string; guard?: string; knockdown?: string }> };
const BLOCK_WORDS: [string, string][] = [['projectile', '飞行道具'], ['command_grab', '指令投'], ['anti_air', '对空技'], ['rush', '突进技'], ['counter', '反击技'], ['teleport', '瞬移'], ['buff', '强化']];
/** 一句话招式概要：只列"有没有"，不给数值和帧数 */
export function summarizeMoves(m: MovesLike): string {
  const defs = Object.values(m.moves);
  const words = BLOCK_WORDS.filter(([b]) => defs.some(d => d.block === b)).map(([, w]) => w);
  if (defs.some(d => d.block === 'strike' && d.guard === 'low')) words.push('下段攻击');
  return words.length ? `含${words.join('、')}` : '只有普通攻击';
}

type BodyLike = { height?: number; arm?: number; leg?: number; wings?: boolean; tail?: boolean };
export function describeBody(b?: BodyLike | null): string {
  const f = (v: number | undefined) => (v ?? 1).toFixed(2);
  const dims = b && (b.height !== undefined || b.arm !== undefined || b.leg !== undefined) ? `身高 ${f(b.height)} · 手臂 ${f(b.arm)} · 腿长 ${f(b.leg)}` : '标准体型';
  const extras = [b?.wings ? '翅膀' : null, b?.tail ? '尾巴' : null].filter(Boolean);
  return extras.length ? `${dims}，带${extras.join('、')}` : dims;
}

const readJson = (p: string): any => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);

/** `arena_list_roster` 里的练习条目：不含 author、DESIGN、来源、得分率 */
export function practiceEntries(pool: LoadedPool): RosterEntry[] {
  return pool.manifest.entries.map(e => {
    verifyPoolEntry(pool, e.id); // 读条目文件前先核对：被改过的条目不显示新内容
    const d = poolEntryDir(pool, e.id);
    if (pool.manifest.kind === 'brain') {
      const summary = '对手 AI（驾驶公共角色），只能通过对练观察它的打法';
      return { id: e.id, role: 'practice', style: summary, name: e.id, summary, built: true, cost: null, body: null };
    }
    const manifest = readJson(join(d, 'manifest.json'));
    const summary = summarizeMoves(readJson(join(d, 'moves.json')));
    return { id: e.id, role: 'practice', style: summary, name: manifest?.name ?? e.id, summary, built: true, cost: e.cost, body: describeBody(manifest?.body) };
  });
}
