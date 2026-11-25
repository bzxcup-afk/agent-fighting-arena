import { FACE_MODES, moveOf, setMode } from './fighter';
import { clamp, idiv, share } from './math';
import { RULES } from './rules';
import type { Fighter, Side, World } from './types';

export const wallLimit = RULES.stageHalf - RULES.pushHalf;

export function physics(w: World, i: Side): void {
  const f = w.fighters[i];
  switch (f.mode) {
    case 'walk_f': f.x += f.facing * RULES.walkF; break;
    case 'walk_b': f.x -= f.facing * RULES.walkB; break;
    case 'dash_f': f.x += f.facing * share(RULES.dashF.distance, RULES.dashF.frames, f.t + 1); break;
    case 'dash_b': f.x -= f.facing * share(RULES.dashB.distance, RULES.dashB.frames, f.t + 1); break;
    case 'attack': {
      const m = moveOf(f)!;
      if (m.block === 'rush' && f.mf >= m.rush.fromFrame && f.mf <= m.rush.toFrame) {
        f.x += f.facing * share(m.rush.distance, m.rush.toFrame - m.rush.fromFrame + 1, f.mf - m.rush.fromFrame + 1);
      }
      if (m.block === 'anti_air') {
        const a0 = m.startup + 1;
        const a1 = m.startup + m.active;
        if (f.mf >= a0 && f.mf <= a1) f.y += share(m.antiAir.rise, m.active, f.mf - a0 + 1);
        else if (f.mf > a1 && m.recovery > 0) f.y -= share(m.antiAir.rise, m.recovery, f.mf - a1);
      }
      break;
    }
  }
  if (f.air) {
    f.x += f.vx;
    f.y += f.vy;
    f.vy -= RULES.gravity;
    if (f.y <= 0) land(f);
  }
}

export function land(f: Fighter): void {
  f.y = 0; f.vy = 0; f.vx = 0; f.air = false;
  if (f.mode === 'launched') { setMode(f, 'knockdown', RULES.knockdown.soft); f.kd = 'soft'; }
  else setMode(f, 'landing', RULES.landing);
}

/**
 * 推挤解算。order 是本帧位移前 b 相对 a 的方向（+1 = b 在右）：
 * 高度相交时按位移前的左右顺序解算，防止双方同帧对冲时一帧内穿身换边；
 * 高度差 ≥ pushMaxDy 时不推挤，空中越过头顶换边仍然允许。
 */
export function separate(w: World, order?: number): void {
  const [a, b] = w.fighters;
  const min = 2 * RULES.pushHalf;
  const heightOverlap = () => Math.abs(a.y - b.y) < RULES.pushMaxDy;
  const overlapping = () => heightOverlap() && Math.abs(b.x - a.x) < min;
  const dirAB = () => (order ? order : b.x !== a.x ? Math.sign(b.x - a.x) : a.facing);
  const crossed = !!order && heightOverlap() && b.x !== a.x && Math.sign(b.x - a.x) !== order;
  if (crossed) {
    const mid = idiv(a.x + b.x, 2);
    a.x = mid - order! * RULES.pushHalf;
    b.x = mid + order! * RULES.pushHalf;
  } else if (overlapping()) {
    const dir = dirAB();
    const ov = min - Math.abs(b.x - a.x);
    const half = idiv(ov, 2);
    a.x -= dir * half;
    b.x += dir * (ov - half);
  }
  a.x = clamp(a.x, -wallLimit, wallLimit);
  b.x = clamp(b.x, -wallLimit, wallLimit);
  if (overlapping()) {
    // 有一方贴墙时，另一方一律放到场内一侧，避免被推出墙外
    if (Math.abs(a.x) === wallLimit) b.x = a.x - Math.sign(a.x) * min;
    else if (Math.abs(b.x) === wallLimit) a.x = b.x - Math.sign(b.x) * min;
    else a.x = b.x - dirAB() * min;
  }
}

export function faceEachOther(w: World): void {
  const [a, b] = w.fighters;
  for (const [f, o] of [[a, b], [b, a]] as const) {
    if (FACE_MODES.includes(f.mode) && o.x !== f.x) f.facing = o.x > f.x ? 1 : -1;
  }
}
