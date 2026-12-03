import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { animMetaSchema } from '@arena/bake/anim';
import { frameTime, readRig, sampleWorld } from '@arena/bake/gltf';
import { qualityHints } from '@arena/bake/quality';
import { SKELETON } from '@arena/bake/skeleton';
import { movesFileSchema, type FramesFile, type MovesFile } from '@arena/spec';

/**
 * 表现力验证实验的自动指标（docs/plans/2026-12-04-expressiveness-validation.md §3.1）。
 * 只读已提交作品的干净重建产物（.arena/submission/<id>/out）和工作区的 .arena 记录，不花额度。
 */

type V3 = [number, number, number];
type Q = [number, number, number, number];

/** 一只脚逐帧的世界坐标（y 朝上）与站立时的脚踝高度 → 脚踝最低时低于站立高度多少（毫米，取整；不低于为 0） */
export function sinkMm(series: V3[], groundY: number): number {
  if (!series.length) return 0;
  return Math.max(0, Math.round((groundY - Math.min(...series.map(p => p[1]))) * 1000));
}

/** 逐帧各骨的世界旋转 → 相邻帧之间转过的角度总和（弧度）；q 与 -q 视为同一姿势 */
export function rotationTravel(frames: Q[][]): number {
  let total = 0;
  for (let f = 1; f < frames.length; f++) {
    const a = frames[f - 1]!;
    const b = frames[f]!;
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const d = Math.abs(a[i]![0] * b[i]![0] + a[i]![1] * b[i]![1] + a[i]![2] * b[i]![2] + a[i]![3] * b[i]![3]);
      total += 2 * Math.acos(Math.min(1, d));
    }
  }
  return total;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export interface AttemptUsage {
  status: string; minutes: number | null; turns: number | null; inputTokens: number | null; outputTokens: number | null; costUsd: number | null;
  spar: number | null; builds: number | null; buildFailures: number; toolErrors: number;
}

/** 工具版本对不上时宿主日志里会出现的报错（旧镜像 + 新文档） */
const TOOL_ERROR = /has no attribute '|unexpected keyword argument '/g;

const readLines = (f: string): string[] => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);

export function attemptUsage(workspace: string): AttemptUsage {
  const arena = join(workspace, '.arena');
  const att = JSON.parse(readFileSync(join(arena, 'attempt.json'), 'utf8')) as { status: string; startedAt?: number; endedAt?: number; usage?: Record<string, number> };
  const statePath = join(arena, 'state.json');
  const used = existsSync(statePath) ? (JSON.parse(readFileSync(statePath, 'utf8')) as { used?: Record<string, number> }).used ?? {} : {};
  let buildFailures = 0;
  let toolErrors = 0;
  for (const line of readLines(join(arena, 'log.jsonl'))) {
    let e: { tool?: string; ok?: boolean; summary?: string };
    try { e = JSON.parse(line); } catch { continue; }
    if (e.tool === 'arena_build') {
      let ok = e.ok !== false;
      if (ok) { try { ok = (JSON.parse(e.summary ?? '{}') as { ok?: boolean }).ok !== false; } catch { /* 摘要不是 JSON：按工具结果算 */ } }
      if (!ok) buildFailures++;
    }
    toolErrors += (line.match(TOOL_ERROR) ?? []).length;
  }
  for (const line of readLines(join(arena, 'blender.jsonl'))) toolErrors += (line.match(TOOL_ERROR) ?? []).length;
  const u = att.usage ?? {};
  return {
    status: att.status,
    minutes: att.startedAt !== undefined && att.endedAt !== undefined ? Math.round((att.endedAt - att.startedAt) / 60_000) : null,
    turns: u.turns ?? null, inputTokens: u.inputTokens ?? null, outputTokens: u.outputTokens ?? null, costUsd: u.costUsd ?? null,
    spar: used.spar ?? null, builds: used.build ?? null, buildFailures, toolErrors,
  };
}

export interface FighterMetrics {
  defaults: number; mismatches: number; sinkMaxMm: number | null; travelPerMove: number | null; keysPerMove: number | null;
}

/** 一件作品的产物目录（含 out/ 与 moves.json）→ 观感指标 */
export async function fighterMetrics(dir: string): Promise<FighterMetrics> {
  const out = join(dir, 'out');
  const meta = animMetaSchema.parse(JSON.parse(readFileSync(join(out, 'anim.json'), 'utf8')));
  const rig = await readRig(new Uint8Array(readFileSync(join(out, 'fighter.glb'))));
  const moves = movesFileSchema.parse(JSON.parse(readFileSync(join(dir, 'moves.json'), 'utf8'))) as MovesFile;
  const frames = JSON.parse(readFileSync(join(out, 'frames.json'), 'utf8')) as FramesFile;
  const bones = SKELETON.bones.map(b => b.name).filter(n => rig.nodes.has(n));
  const sinks: number[] = [];
  const travels: number[] = [];
  const keys: number[] = [];
  // 静止姿势（站立）的脚踝高度当地面
  const rest = sampleWorld(rig, null, 0);
  const groundY = { L: rest.pos.get('foot_L')?.[1], R: rest.pos.get('foot_R')?.[1] };
  for (const [name, a] of Object.entries(meta.actions)) {
    if (!name.startsWith('move_')) continue;
    const anim = rig.anims.get(name);
    if (!anim) continue;
    if (a.keys !== undefined) keys.push(a.keys);
    const slot = name.slice('move_'.length);
    const feet: Record<'L' | 'R', V3[]> = { L: [], R: [] };
    const rots: Q[][] = [];
    for (let f = 1; f <= a.end - a.start + 1; f++) {
      const w = sampleWorld(rig, anim, frameTime(f, meta.fps));
      for (const s of ['L', 'R'] as const) {
        const p = w.pos.get(`foot_${s}`);
        if (p) feet[s].push(p as V3);
      }
      rots.push(bones.map(b => w.rot.get(b) as Q));
    }
    // 穿地：脚踝低于站立高度多少（两只脚都算；空中招式不算）。
    // 不量“贴地拖行”：试过，上步、换架这类正常动作也贴地移动，铁潮和默认人偶测出来一样，分不出好坏
    if (!slot.startsWith('j.')) {
      for (const side of ['L', 'R'] as const) {
        const g = groundY[side];
        if (g !== undefined) sinks.push(sinkMm(feet[side], g));
      }
    }
    travels.push(rotationTravel(rots));
  }
  // 提示最多 10 行，判定错位单独数：不受“默认动作”“关键帧偏少”等行挤占
  const mismatches = qualityHints(rig, { ...meta, defaults: [], actions: Object.fromEntries(Object.entries(meta.actions).map(([n, a]) => [n, { ...a, keys: undefined, markers: {} }])) }, moves, frames)
    .filter(h => h.includes('对不上')).length;
  const avg = (xs: number[]) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null);
  return {
    defaults: meta.defaults.length, mismatches,
    sinkMaxMm: sinks.length ? Math.max(...sinks) : null,
    travelPerMove: avg(travels), keysPerMove: avg(keys),
  };
}

export interface WorkMetrics extends FighterMetrics {
  contestant: string; attempt: number; workspace: string; id: string | null; usage: AttemptUsage;
}

const fmt = (x: number | null) => (x === null ? '–' : Number.isInteger(x) ? String(x) : x.toFixed(1));

/** 按参赛配置分组：每格写“中位数（逐件数值）” */
export function summarizeMetrics(rows: WorkMetrics[]): string {
  const groups = new Map<string, WorkMetrics[]>();
  for (const r of rows) groups.set(r.contestant, [...(groups.get(r.contestant) ?? []), r]);
  const cell = (rs: WorkMetrics[], f: (r: WorkMetrics) => number | null) => {
    const vs = rs.map(f);
    return `${fmt(median(vs.filter((v): v is number => v !== null)))}（${vs.map(fmt).join('、')}）`;
  };
  const head = '| 参赛配置 | 件数 | 默认公共动作 | 判定错位 | 穿地最大 mm | 动作幅度 rad/招 | 关键帧/招 | 轮数 | 花费 $ | 构建 | 构建失败 | 工具报错 |';
  const lines = [head, `|${' --- |'.repeat(12)}`];
  for (const [c, rs] of groups) {
    lines.push(`| ${c} | ${rs.length} | ${cell(rs, r => r.defaults)} | ${cell(rs, r => r.mismatches)} | ${cell(rs, r => r.sinkMaxMm)} | ${cell(rs, r => r.travelPerMove)} | ${cell(rs, r => r.keysPerMove)} | ${cell(rs, r => r.usage.turns)} | ${cell(rs, r => r.usage.costUsd)} | ${cell(rs, r => r.usage.builds)} | ${cell(rs, r => r.usage.buildFailures)} | ${cell(rs, r => r.usage.toolErrors)} |`);
  }
  return lines.join('\n') + '\n';
}

/** 战役里所有已提交的尝试 → 每件作品一行；没提交或没有干净重建产物的记进 skipped */
export async function collectMetrics(rows: { contestant: string; attempt: number; workspace: string }[]): Promise<{ works: WorkMetrics[]; skipped: { workspace: string; reason: string }[] }> {
  const works: WorkMetrics[] = [];
  const skipped: { workspace: string; reason: string }[] = [];
  for (const r of rows) {
    const attFile = join(r.workspace, '.arena', 'attempt.json');
    if (!existsSync(attFile)) { skipped.push({ workspace: r.workspace, reason: '没有 attempt.json（未运行或中断）' }); continue; }
    const sub = (JSON.parse(readFileSync(attFile, 'utf8')) as { submission?: { id: string } | null }).submission;
    if (!sub) { skipped.push({ workspace: r.workspace, reason: '没有提交' }); continue; }
    const dir = join(r.workspace, '.arena', 'submission', sub.id);
    if (!existsSync(join(dir, 'out', 'fighter.glb'))) { skipped.push({ workspace: r.workspace, reason: '提交目录里没有构建产物' }); continue; }
    works.push({ contestant: r.contestant, attempt: r.attempt, workspace: r.workspace, id: sub.id, ...(await fighterMetrics(dir)), usage: attemptUsage(r.workspace) });
  }
  return { works, skipped };
}
