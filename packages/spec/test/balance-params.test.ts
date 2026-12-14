import { describe, it, expect } from 'vitest';
import { ACTIVE_BALANCE, BAL_0, BAL_4, BAL_5, BAL_6, BAL_7, BALANCES, balanceById, BALANCE_VERSION, LIMITS, minFrames, moveCost } from '../src/balance';
import { validateFighter } from '../src/validate';
import { bakeFor, DUMMY_MOVES, EXTRA_MOVES, makeTestPack } from '../src/testing';

describe('BalanceParams', () => {
  it('注册表与当前版本', () => {
    expect(BALANCES['bal-0']).toBe(BAL_0);
    expect(balanceById('bal-0')).toBe(BAL_0);
    // P1d 校准未达标，bal-1 没有发布（参数存档在 docs/balance/bal-1-rejected.json）
    expect(Object.keys(BALANCES)).toEqual(['bal-0', 'bal-2', 'bal-3', 'bal-4', 'bal-5', 'bal-6', 'bal-7']);
    expect(ACTIVE_BALANCE).toBe(BAL_7);
    expect(() => balanceById('bal-9')).toThrow(/bal-9/);
    expect(BALANCE_VERSION).toBe(ACTIVE_BALANCE.version);
    expect(LIMITS).toBe(ACTIVE_BALANCE.limits);
  });
  it('bal-0 的测试角色成本与参数化前一致（逐招）', () => {
    const { moves, frames } = makeTestPack({}, BAL_0, DUMMY_MOVES);
    const r = validateFighter(moves, frames, BAL_0);
    expect(r.ok).toBe(true);
    expect(r.balanceVersion).toBe('bal-0');
    // 参数化之前在 main 上用旧 balance.ts 算出的值
    expect(r.costs).toEqual(EXPECTED_BAL0_COSTS);
  });
  it('系数确实生效：改动飞行道具基础成本只影响飞行道具招式', () => {
    const changed = { ...BAL_0, version: 'x', cost: { ...BAL_0.cost, projBase: BAL_0.cost.projBase + 30 } };
    const p = DUMMY_MOVES['5SP'];
    const b = bakeFor('5SP', p.def, p.geo, BAL_0);
    expect(moveCost('5SP', p.def, b, changed)).toBe(moveCost('5SP', p.def, b, BAL_0) + 30);
    const s = DUMMY_MOVES['5L'];
    const sb = bakeFor('5L', s.def, s.geo, BAL_0);
    expect(moveCost('5L', s.def, sb, changed)).toBe(moveCost('5L', s.def, sb, BAL_0));
  });
  it('最小帧数系数生效', () => {
    const slow = { ...BAL_0, frames: { ...BAL_0.frames, startPerDmg: 100 } };
    const m = DUMMY_MOVES['5H'];
    expect(minFrames('5H', m.def, 1000, slow).startup).toBeGreaterThan(minFrames('5H', m.def, 1000, BAL_0).startup);
    expect(minFrames('5SP', EXTRA_MOVES.buff.def, 0, BAL_0).recovery).toBe(10);
  });
});

// 由 Step 2 生成，写死在这里
const EXPECTED_BAL0_COSTS: Record<string, number> = { '5L': 98, '5H': 111, '2L': 77, 'j.H': 92, '5SP': 117, '6SP': 139, '2SP': 164, super: 142 };
