import { describe, it, expect } from 'vitest';
import { DUMMY_MOVES, makeTestFighter, makeTestPack } from '../src/testing';
import { BAL_0, minFrames } from '../src/balance';
import { ALL_SLOTS } from '../src/slots';

describe('合成测试角色', () => {
  it('8 个槽位齐全，帧数满足最小帧数', () => {
    const f = makeTestFighter('dummy');
    for (const s of ALL_SLOTS) {
      const m = f.moves[s]!;
      const mf = minFrames(s, DUMMY_MOVES[s].def, m.lEff, BAL_0);
      expect(m.startup).toBeGreaterThanOrEqual(mf.startup);
      expect(m.recovery).toBeGreaterThanOrEqual(mf.recovery);
      expect(m.hit.length).toBe(m.active);
      expect(m.hurtExt.length).toBe(m.startup + m.active + m.recovery);
      expect(m.slot).toBe(s);
    }
  });
  it('攻击圆最远边缘 = reach，L_eff = reach', () => {
    const m = makeTestFighter().moves['5L']!;
    expect(m.hit[0]![0]).toEqual({ x: 600, y: 1300, r: 100 });
    expect(m.lEff).toBe(700);
  });
  it('飞行道具有 spawn，且没有近身攻击圆', () => {
    const m = makeTestFighter().moves['5SP']!;
    expect(m.spawn).toEqual({ frame: m.startup + 1, x: 600, y: 1200 });
    expect(m.hit.every(f => f.length === 0)).toBe(true);
  });
  it('受击延伸从"前摇最后 4 帧"开始', () => {
    const m = makeTestFighter().moves['5H']!;
    expect(m.hurtExt[m.startup - 5]).toEqual([]);
    expect(m.hurtExt[m.startup - 4]!.length).toBe(1);
  });
  it('覆盖项可以删除槽位', () => {
    const { moves, frames } = makeTestPack({ super: null });
    expect(moves.moves.super).toBeUndefined();
    expect(frames.moves.super).toBeUndefined();
  });
});
