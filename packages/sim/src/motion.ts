import { FACE_MODES, setMode } from './fighter';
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

export function separate(w: World): void {
  const [a, b] = w.fighters;
  const min = 2 * RULES.pushHalf;
  const overlapping = () => Math.abs(a.y - b.y) < RULES.pushMaxDy && Math.abs(b.x - a.x) < min;
  const dirAB = () => (b.x !== a.x ? Math.sign(b.x - a.x) : a.facing);
  if (overlapping()) {
    const dir = dirAB();
    const ov = min - Math.abs(b.x - a.x);
    const half = idiv(ov, 2);
    a.x -= dir * half;
    b.x += dir * (ov - half);
  }
  a.x = clamp(a.x, -wallLimit, wallLimit);
  b.x = clamp(b.x, -wallLimit, wallLimit);
  if (overlapping()) {
    const dir = dirAB();
    if (Math.abs(a.x) === wallLimit) b.x = a.x + dir * min;
    else a.x = b.x - dir * min;
  }
}

export function faceEachOther(w: World): void {
  const [a, b] = w.fighters;
  for (const [f, o] of [[a, b], [b, a]] as const) {
    if (FACE_MODES.includes(f.mode) && o.x !== f.x) f.facing = o.x > f.x ? 1 : -1;
  }
}
