/** 光源与自发光亮度曲线（纯函数，Node 可测） */

export type LightFlicker = 'steady' | 'fire' | 'burst';
export type EmissiveCurve = 'ramp' | 'flash' | 'pulse';
export type IdleMaterialMode = 'steady' | 'breathe' | 'flicker';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * 动态点光源相对强度的帧曲线（返回值通常在 0..1.15）。
 * - `burst`: age 0 为 1，随后严格递减，age >= 10 为 0；reduced 时改为柔和淡入淡出。
 * - `fire`: 0.75–1.15 之间确定性跳动；reduced 时退化为 steady(1)。
 * - `steady`: 恒为 1。
 */
export function lightLevel(mode: LightFlicker, age: number, seed: number, reduced: boolean): number {
  const a = Math.max(0, age);
  if (mode === 'steady') return 1;
  if (mode === 'burst') {
    if (a >= 10) return 0;
    if (reduced) return 0.7 * Math.sin((Math.PI * (a + 1)) / 11);
    return Math.pow(1 - a / 10, 1.5);
  }
  // fire
  if (reduced) return 1;
  const p1 = Math.sin(a * 0.43 + seed * 1.7);
  const p2 = Math.sin(a * 0.71 + seed * 3.1);
  const p3 = Math.sin(a * 0.29 + seed * 0.9);
  const u = (p1 * 0.5 + p2 * 0.3 + p3 * 0.2) * 0.5 + 0.5;
  return 0.75 + 0.4 * u;
}

/**
 * 招式自发光曲线，返回相对于材质原始 emissiveIntensity 的倍数（>= 1）。
 * - `ramp`: 前摇渐亮，生效段达到 peak，收招平滑回落。
 * - `flash`: 触发瞬间为 peak，10 帧内回落到 1。
 * - `pulse`: 周期 24 帧（2.5 Hz，<= 3 次/秒）平滑脉动；reduced 时退化为 1。
 */
export function emissiveLevel(
  curve: EmissiveCurve,
  ctx: { mf: number; startup: number; active: number; age: number },
  peak: number,
  reduced: boolean,
): number {
  const p = Math.max(1, peak);
  if (curve === 'ramp') {
    const s = Math.max(1, ctx.startup);
    if (ctx.mf <= ctx.startup) return 1 + (p - 1) * clamp01(ctx.mf / s);
    if (ctx.mf <= ctx.startup + ctx.active) return p;
    const recAge = ctx.mf - ctx.startup - ctx.active;
    return 1 + (p - 1) * Math.max(0, 1 - recAge / 12);
  }
  if (curve === 'flash') {
    const a = Math.max(0, ctx.age);
    if (a >= 10) return 1;
    if (reduced) return 1 + (p - 1) * 0.5 * Math.sin((Math.PI * (a + 1)) / 11);
    return 1 + (p - 1) * Math.pow(1 - a / 10, 1.5);
  }
  // pulse: 周期 24 帧 (60 fps 下 2.5 Hz <= 3 次/秒)
  if (reduced) return 1;
  const u = 0.5 - 0.5 * Math.cos((2 * Math.PI * Math.max(0, ctx.mf)) / 24);
  return 1 + (p - 1) * u;
}

/**
 * 常驻材质自发光曲线（返回值大约 0.65..1.05）。
 * - `breathe`: 周期 180 帧（3 秒，120–240 帧之间）。
 * - `flicker`: 偶发轻微闪动；reduced 时退化为 1。
 * - `steady`: 恒为 1。
 */
export function idleLevel(idle: IdleMaterialMode, frame: number, seed: number, reduced: boolean): number {
  if (idle === 'steady') return 1;
  if (idle === 'breathe') {
    const phase = ((Math.abs(seed) % 180) / 180) * Math.PI * 2;
    const u = 0.5 - 0.5 * Math.cos((2 * Math.PI * frame) / 180 + phase);
    return 0.65 + 0.35 * u;
  }
  // flicker
  if (reduced) return 1;
  const w = Math.sin(frame * 0.31 + seed * 2.3) * 0.6 + Math.sin(frame * 0.79 + seed * 4.1) * 0.4;
  return w > 0.65 ? 0.85 : 1 + 0.05 * w;
}
