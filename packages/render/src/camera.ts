export const CAMERA = { fov: 0.8, aspect: 16 / 9, margin: 3, minDist: 5.5, maxDist: 11, height: 1.2, lookY: 1.0 } as const;

/** 输入为双方的模拟 x（u），输出镜头中心 x 与镜头到 z=0 平面的距离（米）。fov 是竖直视角 */
export function frameCamera(x1: number, x2: number, aspect: number = CAMERA.aspect): { x: number; dist: number } {
  const span = Math.abs(x2 - x1) / 1000 + CAMERA.margin;
  const widthPerMeter = 2 * Math.tan(CAMERA.fov / 2) * aspect;
  const dist = Math.max(CAMERA.minDist, Math.min(CAMERA.maxDist, span / widthPerMeter));
  return { x: (x1 + x2) / 2000, dist };
}

/** 打击停顿期间的横向震屏（米），只在渲染层做，不影响模拟 */
export const shakeOffset = (hitstop: number, frame: number, power = 1): number =>
  hitstop > 0 ? (frame % 2 ? -1 : 1) * 0.004 * hitstop * power : 0;

/** KO 特写：镜头中心向输家靠 60%·k，并拉近 30%·k（k 为 0–1） */
export const koFrame = (base: { x: number; dist: number }, focusX: number, k: number): { x: number; dist: number } =>
  ({ x: base.x + (focusX - base.x) * 0.6 * k, dist: base.dist * (1 - 0.3 * k) });
