import { describe, it, expect } from 'vitest';
import { camPose, panBy, zoomAt, ZOOM_MAX, ZOOM0, type Lens } from '../src/char-camera';

const base: [number, number, number] = [0, 1.3, 5.2];
const target: [number, number, number] = [0, 1.0, 0];
const lens: Lens = { fovY: 0.8, aspect: 2 };
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const near = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i]!, 6));

describe('角色页相机缩放', () => {
  it('不缩放、不平移：就是原来的机位', () => {
    const p = camPose(base, target, ZOOM0);
    near(p.position, base);
    near(p.target, target);
  });
  it('放大 2 倍：沿视线靠近，到目标的距离减半，朝向不变', () => {
    const p = camPose(base, target, { ...ZOOM0, zoom: 2 });
    expect(dist(p.position, p.target)).toBeCloseTo(dist(base, target) / 2, 6);
    near(p.target, target);
  });
  it('以画面中心缩放不产生平移；缩放倍数夹在 1 到上限之间', () => {
    const s = zoomAt(ZOOM0, 1.5, 0, 0, base, target, lens);
    expect(s).toMatchObject({ zoom: 1.5, panX: 0, panY: 0 });
    expect(zoomAt(ZOOM0, 0.5, 0, 0, base, target, lens).zoom).toBe(1);
    expect(zoomAt({ ...ZOOM0, zoom: ZOOM_MAX }, 2, 0, 0, base, target, lens).zoom).toBe(ZOOM_MAX);
  });
  it('以光标处缩放：光标下的那个点放大前后留在同一位置（往画面上方放大时视点上移）', () => {
    const s = zoomAt(ZOOM0, 2, 0, 0.5, base, target, lens);
    expect(s.panY).toBeGreaterThan(0);
    expect(s.panX).toBeCloseTo(0, 9);
    // 目标平面上光标点的位置：pan + ndc · 半高
    const half = (z: number) => (dist(base, target) / z) * Math.tan(lens.fovY / 2);
    expect(0 + 0.5 * half(1)).toBeCloseTo(s.panY + 0.5 * half(2), 9);
  });
  it('平移：拖动距离按当前视野换算成米；缩小回 1 倍时平移归零', () => {
    const s = panBy({ ...ZOOM0, zoom: 2 }, 0, 0.1, base, target, lens);
    expect(s.panY).toBeCloseTo(-0.1 * (dist(base, target) / 2) * Math.tan(lens.fovY / 2), 9); // 拖动内容：鼠标往上拖，视点往下
    expect(zoomAt(s, 0.1, 0.3, 0.3, base, target, lens)).toEqual(ZOOM0);
  });
  it('平移不超出原始画面：放大后最多平移到原画面边缘', () => {
    const h1 = dist(base, target) * Math.tan(lens.fovY / 2);
    const s = panBy({ ...ZOOM0, zoom: 2 }, 5, -5, base, target, lens);
    expect(s.panY).toBeCloseTo(h1 / 2, 9);
    expect(s.panX).toBeCloseTo(-(h1 / 2) * lens.aspect, 9);
  });
  it('平移后的机位：机位和目标一起平移，竖直平移就是抬高', () => {
    const p = camPose(base, target, { zoom: 1, panX: 0, panY: 0.4 });
    expect(p.target[1]).toBeCloseTo(1.4, 6);
    expect(p.position[1] - p.target[1]).toBeCloseTo(base[1] - target[1], 6);
  });
});
