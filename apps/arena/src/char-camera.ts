/** 角色页相机的缩放和平移：纯计算，不碰 Babylon。
 * 缩放 = 沿视线把机位拉近到原距离的 1/zoom；平移在“目标平面”（过目标点、垂直于视线）上，单位为米，
 * 水平方向取画面右方（水平分量），竖直方向取世界向上，所以竖直平移就是抬高 / 降低视点。 */
export type V3 = [number, number, number];
export interface ZoomState { zoom: number; panX: number; panY: number }
/** 透视参数：竖直视野角（弧度）和画面宽高比 */
export interface Lens { fovY: number; aspect: number }

export const ZOOM0: ZoomState = { zoom: 1, panX: 0, panY: 0 };
export const ZOOM_MAX = 6;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/** 画面右方的水平单位向量（右手系：视线 × 向上） */
function right(base: V3, target: V3): V3 {
  const d = sub(target, base);
  const r: V3 = [-d[2], 0, d[0]];
  const l = Math.hypot(r[0], r[2]) || 1;
  return [r[0] / l, 0, r[2] / l];
}

/** 目标平面上画面半高（米） */
const halfH = (base: V3, target: V3, lens: Lens, zoom: number) => (len(sub(base, target)) / zoom) * Math.tan(lens.fovY / 2);

/** 放大后平移不超出原始画面 */
function clampPan(s: ZoomState, base: V3, target: V3, lens: Lens): ZoomState {
  if (s.zoom <= 1) return ZOOM0;
  const room = halfH(base, target, lens, 1) - halfH(base, target, lens, s.zoom);
  const c = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return { zoom: s.zoom, panX: c(s.panX, room * lens.aspect), panY: c(s.panY, room) };
}

export function camPose(base: V3, target: V3, s: ZoomState): { position: V3; target: V3 } {
  const r = right(base, target);
  const off: V3 = [r[0] * s.panX, s.panY, r[2] * s.panX];
  const t: V3 = [target[0] + off[0], target[1] + off[1], target[2] + off[2]];
  const back = sub(base, target);
  return { position: [t[0] + back[0] / s.zoom, t[1] + back[1] / s.zoom, t[2] + back[2] / s.zoom], target: t };
}

/** 以光标处为中心缩放（factor > 1 放大）；ndcX / ndcY 是光标在画面里的位置，-1..1，向上为正。光标下的点缩放前后不动 */
export function zoomAt(s: ZoomState, factor: number, ndcX: number, ndcY: number, base: V3, target: V3, lens: Lens): ZoomState {
  const zoom = Math.max(1, Math.min(ZOOM_MAX, s.zoom * factor));
  const dh = halfH(base, target, lens, s.zoom) - halfH(base, target, lens, zoom);
  return clampPan({ zoom, panX: s.panX + ndcX * dh * lens.aspect, panY: s.panY + ndcY * dh }, base, target, lens);
}

/** 拖动画面：dx / dy 是鼠标移动量（画面坐标，-1..1 为整幅宽 / 高的一半，向上为正）；内容跟着鼠标走，所以视点反向移动 */
export function panBy(s: ZoomState, dx: number, dy: number, base: V3, target: V3, lens: Lens): ZoomState {
  const h = halfH(base, target, lens, s.zoom);
  return clampPan({ zoom: s.zoom, panX: s.panX - dx * h * lens.aspect, panY: s.panY - dy * h }, base, target, lens);
}
