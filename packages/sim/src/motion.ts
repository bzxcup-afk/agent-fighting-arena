import { statsOf, wallOf, FACE_MODES, moveOf, setMode } from './fighter';
import { clamp, idiv, share } from './math';
import { RULES } from './rules';
import { isV6, knockdownFrames, physicsOf, R06 } from './rules06';
import type { Fighter, Side, World } from './types';

export function physics(w: World, i: Side): void {
  const f = w.fighters[i];
  const st = statsOf(f);
  switch (f.mode) {
    case 'walk_f': f.x += f.facing * st.walkF; break;
    case 'walk_b': f.x -= f.facing * st.walkB; break;
    case 'dash_f': f.x += f.facing * share(st.dashF, RULES.dashF.frames, f.t + 1); break;
    case 'dash_b': f.x -= f.facing * share(st.dashB, RULES.dashB.frames, f.t + 1); break;
    case 'roll':
      if (f.t < R06.roll.invuln) {
        const dist = f.rollDir === f.facing ? R06.roll.fwd : R06.roll.back;
        f.x += f.rollDir * share(dist, R06.roll.invuln, f.t + 1);
      }
      break;
    case 'knockdown':
      // rules-0.6 被投后滑出；slideDir 只在 rules-0.6 的投技里设置。指令投的第 1 段在成立时已补上（t 从 1 起）
      if (f.slideDir && f.t < R06.throwSlide.frames) f.x += f.slideDir * share(R06.throwSlide.distance, R06.throwSlide.frames, f.t + 1);
      break;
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
    f.vy -= physicsOf(f.rules).gravity;
    if (f.y <= 0) land(f);
  }
}

export function land(f: Fighter): void {
  f.y = 0; f.vy = 0; f.vx = 0; f.air = false;
  f.hop = false;
  if (f.mode === 'launched') { setMode(f, 'knockdown', knockdownFrames(f.rules, 'soft')); f.kd = 'soft'; }
  else setMode(f, 'landing', RULES.landing);
}

/**
 * 推挤解算。order 是本帧位移前 b 相对 a 的方向（+1 = b 在右）：
 * 高度相交时按位移前的左右顺序解算，防止双方同帧对冲时一帧内穿身换边；
 * 高度差 ≥ pushMaxDy 时不推挤，空中越过头顶换边仍然允许。
 */
export function separate(w: World, order?: number): void {
  const [a, b] = w.fighters;
  // rules-0.6 滚动中不推挤（可以穿过对手）；只做墙边夹紧
  if (a.mode === 'roll' || b.mode === 'roll') {
    a.x = clamp(a.x, -wallOf(a), wallOf(a));
    b.x = clamp(b.x, -wallOf(b), wallOf(b));
    return;
  }
  const pa = statsOf(a).pushHalf, pb = statsOf(b).pushHalf;
  const min = pa + pb;
  const heightOverlap = () => Math.abs(a.y - b.y) < RULES.pushMaxDy;
  const overlapping = () => heightOverlap() && Math.abs(b.x - a.x) < min;
  const dirAB = () => (order ? order : b.x !== a.x ? Math.sign(b.x - a.x) : a.facing);
  const crossed = !!order && heightOverlap() && b.x !== a.x && Math.sign(b.x - a.x) !== order;
  if (crossed) {
    const mid = idiv(a.x + b.x, 2);
    a.x = mid - order! * pa;
    b.x = mid + order! * pb;
  } else if (overlapping()) {
    const dir = dirAB();
    const ov = min - Math.abs(b.x - a.x);
    const half = idiv(ov, 2);
    a.x -= dir * half;
    b.x += dir * (ov - half);
  }
  a.x = clamp(a.x, -wallOf(a), wallOf(a));
  b.x = clamp(b.x, -wallOf(b), wallOf(b));
  if (overlapping()) {
    // 有一方贴墙时，另一方一律放到场内一侧，避免被推出墙外
    if (Math.abs(a.x) === wallOf(a)) b.x = a.x - Math.sign(a.x) * min;
    else if (Math.abs(b.x) === wallOf(b)) a.x = b.x - Math.sign(b.x) * min;
    else a.x = b.x - dirAB() * min;
  }
}

export function faceEachOther(w: World): void {
  const [a, b] = w.fighters;
  for (const [f, o] of [[a, b], [b, a]] as const) {
    // rules-0.6 倒地期间也跟着对手转向：起身读的方向（前滚 / 后滚）要相对对手现在的位置
    const turns = FACE_MODES.includes(f.mode) || (isV6(f) && f.mode === 'knockdown');
    if (turns && o.x !== f.x) f.facing = o.x > f.x ? 1 : -1;
  }
}
