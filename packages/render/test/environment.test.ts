import { describe, expect, it } from 'vitest';
import { studioFaces, studioRadiance } from '../src/environment';

const lum = (c: [number, number, number]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('摄影棚环境', () => {
  it('上方比下方亮，地面最暗', () => {
    expect(lum(studioRadiance([0, 1, 0]))).toBeGreaterThan(lum(studioRadiance([1, 0, 0])));
    expect(lum(studioRadiance([1, 0, 0]))).toBeGreaterThan(lum(studioRadiance([0, -1, 0])));
  });
  it('前上方的主光区比同高度的侧面亮', () => {
    const key = studioRadiance([0, 0.5, Math.sqrt(0.75)]);
    const side = studioRadiance([Math.sqrt(0.75), 0.5, 0]);
    expect(lum(key)).toBeGreaterThan(lum(side));
  });
  it('背后两条轮廓光带：左冷右暖', () => {
    const l = studioRadiance([-0.7, 0.2, -0.7].map(v => v / Math.hypot(0.7, 0.2, 0.7)) as [number, number, number]);
    const r = studioRadiance([0.7, 0.2, -0.7].map(v => v / Math.hypot(0.7, 0.2, 0.7)) as [number, number, number]);
    expect(l[2]).toBeGreaterThan(l[0]); // 左边偏蓝
    expect(r[0]).toBeGreaterThan(r[2]); // 右边偏橙
  });
  it('6 个面、每面 size² 个 RGBA，数值有限且非负；同参数逐值相同', () => {
    const a = studioFaces(8);
    const b = studioFaces(8);
    expect(a).toHaveLength(6);
    for (const [i, f] of a.entries()) {
      expect(f.length).toBe(8 * 8 * 4);
      expect(f.every(v => Number.isFinite(v) && v >= 0)).toBe(true);
      expect(Array.from(f)).toEqual(Array.from(b[i]!));
    }
  });
});
