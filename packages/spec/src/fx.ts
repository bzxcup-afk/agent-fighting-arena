import { z } from 'zod';
import { slotKey } from './schema';
import type { Slot } from './slots';
import type { MovesFile } from './types';
import type { ValidationError } from './validate';

const int = z.number().int();
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const fxEmitterSchema = z.object({
  bone: z.string().min(1),
  on: z.enum(['startup', 'active', 'recovery', 'hit', 'block']),
  colors: z.array(hex).min(2).max(3),
  count: int.min(1).max(200),
  /** 粒子寿命（逻辑帧） */
  lifetime: int.min(1).max(120),
  /** 初速度（u/秒） */
  speed: int.min(0).max(5000),
  /** 粒子大小（u） */
  size: int.min(10).max(400),
  shape: z.enum(['point', 'sphere', 'cone']),
}).strict();

export const fxTrailSchema = z.object({
  bone: z.string().min(1),
  color: hex,
  /** 拖尾宽度（u） */
  width: int.min(20).max(300),
  /** 拖尾长度（逻辑帧） */
  length: int.min(2).max(30),
  /** 第二根骨骼：在 bone 与 to 之间画宽幅刀光（不写 = 沿 bone 的细拖尾） */
  to: z.string().min(1).optional(),
  /** 提前起画：生效段开始前 lead 帧就出现（0–2） */
  lead: int.min(0).max(2).optional(),
}).strict();

export const fxFileSchema = z.object({
  specVersion: z.literal('0.3'),
  moves: z.record(slotKey, z.object({ emitters: z.array(fxEmitterSchema).max(3).optional(), trail: fxTrailSchema.optional() }).strict()),
}).strict();

export type FxEmitter = z.infer<typeof fxEmitterSchema>;
export type FxTrail = z.infer<typeof fxTrailSchema>;
export type FxFile = z.infer<typeof fxFileSchema>;

/** 校验 fx.json；bones 给出时同时检查骨骼名（烘焙器传入标准骨架） */
export function validateFx(raw: unknown, moves: MovesFile, bones?: ReadonlySet<string>): { ok: boolean; errors: ValidationError[]; fx: FxFile | null } {
  const r = fxFileSchema.safeParse(raw);
  if (!r.success) {
    return { ok: false, fx: null, errors: r.error.issues.map(i => ({ path: `fx.json#${i.path.join('.')}`, actual: undefined, allowed: i.message })) };
  }
  const errors: ValidationError[] = [];
  for (const [slot, spec] of Object.entries(r.data.moves) as [Slot, NonNullable<FxFile['moves'][Slot]>][]) {
    if (!moves.moves[slot]) { errors.push({ path: `fx.json#moves.${slot}`, actual: slot, allowed: '只能给角色已有的招式配特效' }); continue; }
    if (!bones) continue;
    spec.emitters?.forEach((e, i) => {
      if (!bones.has(e.bone)) errors.push({ path: `fx.json#moves.${slot}.emitters.${i}.bone`, actual: e.bone, allowed: '标准骨骼或挂点的名字' });
    });
    if (spec.trail?.to && !bones.has(spec.trail.to)) errors.push({ path: `fx.json#moves.${slot}.trail.to`, actual: spec.trail.to, allowed: '标准骨骼或挂点的名字' });
    if (spec.trail && !bones.has(spec.trail.bone)) errors.push({ path: `fx.json#moves.${slot}.trail.bone`, actual: spec.trail.bone, allowed: '标准骨骼或挂点的名字' });
  }
  return { ok: errors.length === 0, errors, fx: errors.length ? null : r.data };
}
