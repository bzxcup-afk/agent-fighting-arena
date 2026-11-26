import type { World } from '@arena/sim';

export const VSYNC_SNAP_MS = 1;

/** 定步长时钟：把显示帧的时间差换算成要推进的模拟帧数 */
export class FixedStep {
  private acc = 0;
  constructor(readonly stepMs = 1000 / 60, readonly maxSteps = 5) {}

  advance(dtMs: number): { steps: number; alpha: number } {
    let dt = Math.max(0, dtMs);
    // 帧间隔离步长的整数倍不到 1 ms 时按整数倍算（对齐垂直同步）。
    // 否则 60 Hz 显示的零点几毫秒抖动会在步长边界两侧来回跳，出现"0 步、2 步"交替，动作一顿一跳
    const k = Math.round(dt / this.stepMs);
    if (k >= 1 && Math.abs(dt - k * this.stepMs) < VSYNC_SNAP_MS) dt = k * this.stepMs;
    this.acc += dt;
    let steps = Math.floor(this.acc / this.stepMs + 1e-9);
    if (steps > this.maxSteps) {
      steps = this.maxSteps;
      this.acc = 0;
    } else {
      this.acc = Math.max(0, this.acc - steps * this.stepMs);
    }
    return { steps, alpha: this.acc / this.stepMs };
  }
}

export interface PosSnap { f: [[number, number], [number, number]] }
export const SNAP_DIST = 2000;

export const snapPositions = (w: World): PosSnap => ({
  f: [[w.fighters[0].x, w.fighters[0].y], [w.fighters[1].x, w.fighters[1].y]],
});

/** 两个模拟帧之间的位置插值（u）；位移过大视为瞬移，不插值 */
export function interpPos(prev: PosSnap | null, w: World, i: 0 | 1, alpha: number): [number, number] {
  const f = w.fighters[i];
  if (!prev) return [f.x, f.y];
  const [px, py] = prev.f[i];
  if (Math.hypot(f.x - px, f.y - py) > SNAP_DIST) return [f.x, f.y];
  return [px + (f.x - px) * alpha, py + (f.y - py) * alpha];
}
