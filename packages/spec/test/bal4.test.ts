import { describe, expect, it } from 'vitest';
import { ACTIVE_BALANCE, BAL_3, BAL_4, BALANCE_VERSION, minFrames, moveCost } from '../src/balance';
import { bakeFor, DUMMY_MOVES, makeTestPack } from '../src/testing';
import type { BakedMove } from '../src/types';
import { validateFighter } from '../src/validate';

const pr = DUMMY_MOVES['5SP'];
if (pr.def.block !== 'projectile') throw new Error('测试角色缺少飞行道具');
const def = pr.def;
const baked = bakeFor('5SP', def, pr.geo, BAL_4);
const mn = minFrames('5SP', def, baked.lEff, BAL_4);
const at = (startup: number, recovery: number): BakedMove => ({ ...baked, startup, recovery });

describe('bal-4', () => {
  it('是当前生效版本', () => {
    expect(ACTIVE_BALANCE).toBe(BAL_4);
    expect(BALANCE_VERSION).toBe('bal-4');
  });

  it('达到基准不加价，比 bal-3 不多收', () => {
    const b = at(mn.startup + 4, mn.recovery + 18);
    expect(moveCost('5SP', def, b, BAL_4)).toBe(moveCost('5SP', def, b, BAL_3));
  });

  it('每少 1 帧收 4 点；前摇、收招全买到下限多收 88 点', () => {
    const base = moveCost('5SP', def, at(mn.startup + 4, mn.recovery + 18), BAL_4);
    expect(moveCost('5SP', def, at(mn.startup + 4, mn.recovery + 17), BAL_4) - base).toBe(4);
    expect(moveCost('5SP', def, at(mn.startup + 3, mn.recovery + 18), BAL_4) - base).toBe(4);
    // 前摇短于 15 帧另有 startupW 收费，比较时扣掉与 bal-3 相同的部分
    const full = at(mn.startup, mn.recovery);
    expect(moveCost('5SP', def, full, BAL_4) - moveCost('5SP', def, full, BAL_3)).toBe(88);
  });

  it('低于下限仍报错', () => {
    const pack = makeTestPack({}, BAL_4);
    const f = pack.frames.moves['5SP']!;
    pack.frames.moves['5SP'] = { ...f, recovery: mn.recovery - 1 };
    expect(validateFighter(pack.moves, pack.frames, BAL_4).errors.some(e => e.path.includes('5SP') && e.path.includes('recovery'))).toBe(true);
  });

  it('报告给出基准和买回点数', () => {
    const pack = makeTestPack({}, BAL_4);
    const r = validateFighter(pack.moves, pack.frames, BAL_4);
    const f = pack.frames.moves['5SP']!;
    const m = minFrames('5SP', def, f.lEff, BAL_4);
    expect(r.projectileBase['5SP']).toEqual({
      startup: m.startup + 4, recovery: m.recovery + 18,
      buy: 4 * (Math.max(0, m.startup + 4 - f.startup) + Math.max(0, m.recovery + 18 - f.recovery)),
    });
    expect(r.projectileBase['5L']).toBeUndefined();
    const fast = makeTestPack({ '5SP': pr }, BAL_4);
    expect(validateFighter(fast.moves, fast.frames, BAL_4).projectileBase['5SP']?.buy).toBe(88);
  });

  it('超必杀槽位的飞行道具：买回点数在减半之前计入', () => {
    // 伤害 300 让减半后的成本远高于超必杀最低成本 80，保底不会掩盖差值
    const big = { ...def, damage: 300 };
    const ms = minFrames('super', big, baked.lEff, BAL_4);
    const b = at(ms.startup, ms.recovery);
    expect(moveCost('super', big, b, BAL_4) - moveCost('super', big, b, BAL_3)).toBe(44);
  });
});
