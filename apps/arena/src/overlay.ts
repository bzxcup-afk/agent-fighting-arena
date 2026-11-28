import type { BakedMove } from '@arena/spec';

export interface OverlayCircle { kind: 'hit' | 'hurtExt'; x: number; y: number; r: number }

/** 招式帧号 mf（从 1 开始）时要画的圆：受击延伸 + 生效段的攻击圆（单位 u，相对角色原点、朝右） */
export function overlayAt(b: BakedMove, mf: number): OverlayCircle[] {
  const out: OverlayCircle[] = (b.hurtExt[mf - 1] ?? []).map(c => ({ kind: 'hurtExt', ...c }));
  if (mf > b.startup && mf <= b.startup + b.active) out.push(...(b.hit[mf - b.startup - 1] ?? []).map(c => ({ kind: 'hit' as const, ...c })));
  return out;
}

/** 预览用的关键帧：前摇末、生效首、生效末、收招中段 */
export function keyFrames(b: BakedMove): number[] {
  const total = b.startup + b.active + b.recovery;
  const ks = [b.startup, b.startup + 1, b.startup + b.active, b.startup + b.active + Math.ceil(b.recovery / 2)];
  return [...new Set(ks.map(k => Math.min(Math.max(k, 1), total)))];
}
