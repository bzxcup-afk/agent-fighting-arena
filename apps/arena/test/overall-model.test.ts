import { describe, expect, it } from 'vitest';
import type { OverallRow } from '@arena/eval';
import { segments, sortRows } from '../src/overall-model';

const w = { weights: { battle: 0.5, looks: 0.2, action: 0.3 }, actionWeights: { read: 0.4, appeal: 0.35, smooth: 0.25 } };
const row = (id: string, s: Partial<OverallRow['scores']>): OverallRow => ({
  id, name: id, kind: 'model', contestant: id, works: 1, ci: {},
  scores: { battle: null, looks: null, read: null, appeal: null, smooth: null, action: null, total: null, ...s },
});

describe('overall-model', () => {
  it('总分视图：各段长 = 权重 × 分项分，加起来等于总分', () => {
    const r = row('m', { battle: 80, looks: 60, read: 50, appeal: 40, smooth: 70, action: 51.5, total: 67.45 });
    const segs = segments(r, w, 'total');
    expect(segs.map(s => s.key)).toEqual(['battle', 'looks', 'read', 'appeal', 'smooth']);
    expect(segs.reduce((a, s) => a + s.width, 0)).toBeCloseTo(67.45);
  });
  it('缺数据的段：宽度取满分份额、value 为 null（画成待评空框）', () => {
    const segs = segments(row('m', { battle: 80 }), w, 'total');
    expect(segs[0]).toEqual({ key: 'battle', width: 40, value: 80 });
    expect(segs[1]).toEqual({ key: 'looks', width: 20, value: null });
  });
  it('排序：有分的在前，同为暂缺按战斗分', () => {
    const rows = [row('a', { battle: 90 }), row('b', { battle: 50, total: 60 }), row('c', { battle: 95 })];
    expect(sortRows(rows, 'total').map(r => r.id)).toEqual(['b', 'c', 'a']);
    expect(sortRows(rows, 'battle').map(r => r.id)).toEqual(['c', 'a', 'b']);
  });
});
