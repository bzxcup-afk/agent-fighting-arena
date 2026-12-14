import { z } from 'zod';
import { slotKey } from './schema';
import type { Slot } from './slots';
import type { MovesFile } from './types';
import type { ValidationError } from './validate';

const int = z.number().int();
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const fxPhaseSchema = z.enum(['startup', 'active', 'recovery', 'hit', 'block']);
export type FxPhase = z.infer<typeof fxPhaseSchema>;

export const fxStyleSchema = z.enum(['glow', 'spark', 'flame', 'electric', 'smoke']);
export type FxStyle = z.infer<typeof fxStyleSchema>;

const fxOnSchema = z.union([fxPhaseSchema, z.array(fxPhaseSchema).min(1)]).transform((v): FxPhase[] => (Array.isArray(v) ? v : [v]));

const emitterCoreFields = {
  style: fxStyleSchema.optional(),
  colors: z.array(hex).min(2).max(3),
  count: int.min(1).max(200),
  /** 粒子寿命（逻辑帧） */
  lifetime: int.min(1).max(120),
  /** 初速度（u/秒） */
  speed: int.min(0).max(5000),
  /** 粒子大小（u） */
  size: int.min(10).max(400),
  shape: z.enum(['point', 'sphere', 'cone']),
};

function checkSmokeCount(e: { style?: FxStyle; count: number }, ctx: z.RefinementCtx) {
  if (e.style === 'smoke' && e.count > 100) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['count'], message: 'smoke 风格发射器 count 上限为 100' });
  }
}

export const fxEmitterSchema = z.object({
  bone: z.string().min(1),
  on: fxOnSchema,
  ...emitterCoreFields,
}).strict().superRefine(checkSmokeCount);

export const fxProjectileEmitterSchema = z.object(emitterCoreFields).strict().superRefine(checkSmokeCount);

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

export const fxArcSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  on: fxOnSchema,
  color: hex,
  width: int.min(20).max(120),
  jitter: z.number().min(0.05).max(0.6),
  branches: int.min(0).max(2),
}).strict().superRefine((a, ctx) => {
  if (a.to === 'opponent' && !(a.on.length === 1 && a.on[0] === 'hit')) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'arc.to 为 "opponent" 时仅允许 on 为 ["hit"]' });
  }
});

const lightCoreFields = {
  color: hex,
  intensity: z.number().min(0.1).max(3),
  range: int.min(200).max(3000),
  flicker: z.enum(['steady', 'fire', 'burst']),
};

export const fxLightSchema = z.object({
  bone: z.string().min(1),
  on: fxOnSchema,
  ...lightCoreFields,
}).strict();

export const fxProjectileLightSchema = z.object(lightCoreFields).strict();

export const fxEmissiveSchema = z.object({
  material: z.string().min(1),
  curve: z.enum(['ramp', 'flash', 'pulse']),
  peak: z.number().min(1).max(4),
  on: fxOnSchema,
}).strict();

export const fxMaterialSettingSchema = z.object({
  glow: z.number().min(0).max(1).optional(),
  idle: z.enum(['steady', 'breathe', 'flicker']).optional(),
}).strict();

export const fxProjectileSchema = z.object({
  emitter: fxProjectileEmitterSchema.optional(),
  light: fxProjectileLightSchema.optional(),
}).strict();

/** 招式局部坐标的纹章。尺寸用 u，peak 为从 1 开始的原动作帧。 */
export const sigilSchema = z.object({
  pattern: z.enum(['corona', 'seal', 'crescent', 'sweep']),
  color: hex,
  accent: hex,
  radius: int.min(150).max(1400),
  peak: int.min(2).max(180),
}).strict();
export type FxSigil = z.infer<typeof sigilSchema>;

const moveFxSchema = z.object({
  sigil: sigilSchema.optional(),
  emitters: z.array(fxEmitterSchema).max(3).optional(),
  trail: fxTrailSchema.optional(),
  arc: fxArcSchema.optional(),
  light: fxLightSchema.optional(),
  emissive: fxEmissiveSchema.optional(),
  projectile: fxProjectileSchema.optional(),
}).strict();

export const fxFileSchema = z.object({
  specVersion: z.literal('0.3'),
  materials: z.record(z.string().min(1), fxMaterialSettingSchema).optional(),
  guardSigil: z.object({ color: hex, accent: hex }).strict().optional(),
  moves: z.record(slotKey, moveFxSchema),
}).strict();

export type FxEmitter = z.infer<typeof fxEmitterSchema>;
export type FxProjectileEmitter = z.infer<typeof fxProjectileEmitterSchema>;
export type FxTrail = z.infer<typeof fxTrailSchema>;
export type FxArc = z.infer<typeof fxArcSchema>;
export type FxLight = z.infer<typeof fxLightSchema>;
export type FxProjectileLight = z.infer<typeof fxProjectileLightSchema>;
export type FxEmissive = z.infer<typeof fxEmissiveSchema>;
export type FxMaterialSetting = z.infer<typeof fxMaterialSettingSchema>;
export type FxProjectile = z.infer<typeof fxProjectileSchema>;
export type FxFile = z.infer<typeof fxFileSchema>;

/** 列出 fx.json 引用的所有材质名及其 JSON 路径 */
export function fxMaterialRefs(fx: FxFile): { path: string; name: string }[] {
  const refs: { path: string; name: string }[] = [];
  if (fx.materials) {
    for (const name of Object.keys(fx.materials)) {
      refs.push({ path: `fx.json#materials.${name}`, name });
    }
  }
  for (const [slot, spec] of Object.entries(fx.moves) as [Slot, NonNullable<FxFile['moves'][Slot]>][]) {
    if (spec?.emissive) {
      refs.push({ path: `fx.json#moves.${slot}.emissive.material`, name: spec.emissive.material });
    }
  }
  return refs;
}

/** 第二段校验：检查 fx.json 引用的材质名是否都在 glb 的材质列表中 */
export function validateFxMaterials(fx: FxFile, names: ReadonlySet<string>): ValidationError[] {
  const available = [...names].sort().slice(0, 20);
  const allowed = available.length
    ? `fighter.glb 里实际有的材质名（${available.join(', ')}${names.size > 20 ? ' 等' : ''}）`
    : 'fighter.glb 里实际有的材质名（空：模型没有命名材质）';
  const errors: ValidationError[] = [];
  for (const ref of fxMaterialRefs(fx)) {
    if (!names.has(ref.name)) {
      errors.push({ path: ref.path, actual: ref.name, allowed });
    }
  }
  return errors;
}

/** 校验 fx.json；bones 给出时同时检查骨骼名（烘焙器传入标准骨架） */
export function validateFx(raw: unknown, moves: MovesFile, bones?: ReadonlySet<string>): { ok: boolean; errors: ValidationError[]; fx: FxFile | null } {
  const r = fxFileSchema.safeParse(raw);
  if (!r.success) {
    return { ok: false, fx: null, errors: r.error.issues.map(i => ({ path: `fx.json#${i.path.join('.')}`, actual: undefined, allowed: i.message })) };
  }
  const errors: ValidationError[] = [];
  const checkBone = (path: string, name: string) => {
    if (bones && !bones.has(name)) errors.push({ path, actual: name, allowed: '标准骨骼或挂点的名字' });
  };
  for (const [slot, spec] of Object.entries(r.data.moves) as [Slot, NonNullable<FxFile['moves'][Slot]>][]) {
    const move = moves.moves[slot];
    if (!move) { errors.push({ path: `fx.json#moves.${slot}`, actual: slot, allowed: '只能给角色已有的招式配特效' }); continue; }
    if (spec.projectile && move.block !== 'projectile') {
      errors.push({ path: `fx.json#moves.${slot}.projectile`, actual: move.block, allowed: '只有 block 为 projectile 的招式才能配置 projectile 光效' });
    }
    if (!bones) continue;
    spec.emitters?.forEach((e, i) => checkBone(`fx.json#moves.${slot}.emitters.${i}.bone`, e.bone));
    if (spec.trail) {
      if (spec.trail.to) checkBone(`fx.json#moves.${slot}.trail.to`, spec.trail.to);
      checkBone(`fx.json#moves.${slot}.trail.bone`, spec.trail.bone);
    }
    if (spec.arc) {
      checkBone(`fx.json#moves.${slot}.arc.from`, spec.arc.from);
      if (spec.arc.to !== 'opponent') checkBone(`fx.json#moves.${slot}.arc.to`, spec.arc.to);
    }
    if (spec.light) checkBone(`fx.json#moves.${slot}.light.bone`, spec.light.bone);
  }
  return { ok: errors.length === 0, errors, fx: errors.length ? null : r.data };
}
