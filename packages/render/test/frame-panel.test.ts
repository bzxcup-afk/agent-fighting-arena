import { describe, it, expect } from 'vitest';
import { createWorld } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { hpPath, sideRows } from '../src/frame-panel';

const A = makeTestFighter('a');
const B = makeTestFighter('b');

describe('sideRows', () => {
  it('没出招时写状态、血量与能量', () => {
    const w = createWorld(A, B, { startX: 1500 });
    const [p1, p2] = sideRows(w);
    expect(p1).toMatch(/^P1 /);
    expect(p1).toContain(`血 ${w.fighters[0].hp}`);
    expect(p2).toMatch(/^P2 /);
  });
  it('出招时写招式、阶段与阶段内第几帧、帧数优势', () => {
    const w = createWorld(A, B, { startX: 1500 });
    const slot = Object.keys(A.moves)[0] as keyof typeof A.moves;
    const m = A.moves[slot]!;
    const f = w.fighters[0] as unknown as { mode: string; move: string; mf: number };
    f.mode = 'attack'; f.move = slot; f.mf = m.startup + 1;
    const [p1] = sideRows(w);
    expect(p1).toContain(`${slot} 生效 1/${m.active}`);
    expect(p1).toContain(`前摇 ${m.startup} · 生效 ${m.active} · 收招 ${m.recovery}`);
    expect(p1).toContain(`被防 ${m.blockstun - m.active - m.recovery >= 0 ? '+' : ''}${m.blockstun - m.active - m.recovery}`);
  });
});

describe('hpPath', () => {
  it('从左到右、满血在顶部、空血在底部', () => {
    expect(hpPath([[1000, 1000], [500, 1000], [0, 1000]], 0, 200, 100, 1000)).toBe('M0,0 L100,50 L200,100');
  });
  it('点太多时抽样，路径点数不超过宽度 + 1，且保留最后一帧', () => {
    const hp = Array.from({ length: 5000 }, (_, i) => [1000 - (i % 1000), 1000] as [number, number]);
    const d = hpPath(hp, 0, 300, 50, 1000);
    expect(d.split(' ').length).toBeLessThanOrEqual(301);
    expect(d.endsWith(`L300,${(50 * (1 - hp.at(-1)![0] / 1000)).toFixed(1).replace(/\.0$/, '')}`)).toBe(true);
  });
  it('没有数据：空字符串', () => {
    expect(hpPath([], 0, 100, 10)).toBe('');
  });
});
