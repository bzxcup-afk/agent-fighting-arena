import { describe, expect, it } from 'vitest';
import { ACTIVE_BALANCE, BAL_2, BAL_3, BALANCES, moveCost } from '../src/balance';
import type { Slot } from '../src/slots';
import { bakeFor, DUMMY_MOVES, makeTestPack, type MoveSrc } from '../src/testing';
import { validateFighter } from '../src/validate';

const cost = (slot: Slot, src: MoveSrc, bal = BAL_3) =>
  moveCost(slot, src.def, bakeFor(slot, src.def, src.geo, bal), bal);
const delta = (slot: Slot, src: MoveSrc) => cost(slot, src, BAL_3) - cost(slot, src, BAL_2);

describe('bal-3', () => {
  const pr = DUMMY_MOVES['5SP'];
  const aa = DUMMY_MOVES['2SP'];
  if (pr.def.block !== 'projectile' || aa.def.block !== 'anti_air') throw new Error('测试角色缺少所需招式');
  const projectile = pr.def;
  const antiAir = aa.def;

  it('注册并在 S3 发布时生效', () => {
    expect(BAL_3.version).toBe('bal-3');
    expect(BALANCES['bal-3']).toBe(BAL_3);
    expect(ACTIVE_BALANCE).toBe(BAL_3);
  });

  it('单段火球只多半径费，半径 150 加 7 点', () => {
    expect(delta('5SP', pr)).toBe(7);
    const small = { ...pr, def: { ...projectile, projectile: { ...projectile.projectile, radius: 100 } } };
    expect(delta('5SP', small)).toBe(0);
  });

  it('5 段火球按 hits × damage 计伤害，最小帧数仍按单段', () => {
    const def = { ...projectile, projectile: { ...projectile.projectile, hits: 5 } };
    const multi = { ...pr, def };
    // bal-2 的伤害和段数合计 70 点，bal-3 的伤害和半径合计 157 点。
    expect(delta('5SP', multi)).toBe(87);
    const before = makeTestPack({ '5SP': multi }, BAL_2);
    const next = makeTestPack({ '5SP': multi }, BAL_3);
    expect(next.frames.moves['5SP']).toEqual(before.frames.moves['5SP']);
  });

  it('对空按上升高度和覆盖顶边计价', () => {
    // 上升 800 从 8 点涨到 48 点，顶边 1850 + 800 超出 2200 的 450 收 45 点。
    expect(delta('2SP', aa)).toBe(85);
    const b = bakeFor('2SP', aa.def, aa.geo, BAL_2);
    b.hit[1] = b.hit[1]!.map(c => ({ ...c, y: c.y + 200 }));
    expect(moveCost('2SP', aa.def, b, BAL_3) - moveCost('2SP', aa.def, b, BAL_2)).toBe(105);
  });

  it('不相关的招式成本不变', () => {
    for (const slot of ['5L', '5H', '2L', 'j.H', '6SP', 'super'] as const) {
      expect(delta(slot, DUMMY_MOVES[slot]), slot).toBe(0);
    }
  });

  it('对空上升和飞行道具下沿仅在 bal-3 校验，等于上限时通过', () => {
    const errors = (rise: number, y: number, bal: typeof BAL_3) => {
      const { moves, frames } = makeTestPack({
        '2SP': { def: { ...antiAir, antiAir: { rise } }, geo: aa.geo },
        '5SP': { def: projectile, geo: { ...pr.geo, spawn: { x: 600, y } } },
      }, bal);
      return validateFighter(moves, frames, bal).errors
        .filter(e => e.path.endsWith('antiAir.rise') || e.path.endsWith('spawn.y'));
    };
    expect(errors(1000, 1750, BAL_3)).toEqual([]);
    expect(errors(1001, 1751, BAL_3)).toMatchObject([
      { path: 'frames.json#moves.5SP.spawn.y', actual: 1751, allowed: '生成点 y − 弹体半径 ≤ 1600（要能打到站立的对手）' },
      { path: 'moves.json#moves.2SP.antiAir.rise', actual: 1001, allowed: '≤ 1000' },
    ]);
    expect(errors(1001, 1751, BAL_2)).toEqual([]);
  });
});
