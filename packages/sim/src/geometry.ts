import { moveOf } from './fighter';
import { clamp } from './math';
import { RULES } from './rules';
import type { Fighter } from './types';

export interface Box { x0: number; x1: number; y0: number; y1: number }
export interface C { x: number; y: number; r: number }

export function hurtBox(f: Fighter): Box | null {
  if (f.mode === 'knockdown') return null;
  const air = f.y > 0 || f.air;
  const crouch = !air && (f.mode === 'crouch' || f.crouching);
  const d = air ? RULES.hurt.air : crouch ? RULES.hurt.crouch : RULES.hurt.stand;
  return { x0: f.x - d.w / 2, x1: f.x + d.w / 2, y0: f.y, y1: f.y + d.h };
}

/** 把"面朝右、以角色原点为基准"的圆转换到世界坐标 */
export const toWorld = (f: Fighter, c: C): C => ({ x: f.x + f.facing * c.x, y: f.y + c.y, r: c.r });

export function circleBox(c: C, b: Box): boolean {
  const dx = c.x - clamp(c.x, b.x0, b.x1);
  const dy = c.y - clamp(c.y, b.y0, b.y1);
  return dx * dx + dy * dy <= c.r * c.r;
}

export function circleCircle(a: C, b: C): boolean {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const r = a.r + b.r;
  return dx * dx + dy * dy <= r * r;
}

/** 当前招式帧的受击延伸圆（世界坐标） */
export function hurtExt(f: Fighter): C[] {
  if (f.mode !== 'attack') return [];
  const m = moveOf(f)!;
  return (m.hurtExt[f.mf - 1] ?? []).map(c => toWorld(f, c));
}

/** 圆碰到对手的哪里：受击框优先，其次受击延伸；都没碰到返回 null */
export function touchVia(c: C, o: Fighter): 'box' | 'ext' | null {
  const b = hurtBox(o);
  if (b && circleBox(c, b)) return 'box';
  return hurtExt(o).some(e => circleCircle(c, e)) ? 'ext' : null;
}

export const circleTouchesFighter = (c: C, o: Fighter): boolean => touchVia(c, o) !== null;
