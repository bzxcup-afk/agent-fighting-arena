import { describe, it, expect } from 'vitest';
import { validateFighter, compileFighter } from '../src/validate';
import { makeTestPack } from '../src/testing';
import { BAL_0 } from '../src/balance';

const err = (path: string) => expect.objectContaining({ path });

describe('validateFighter', () => {
  it('合成测试角色通过校验，总成本不超过预算', () => {
    const { moves, frames } = makeTestPack();
    const r = validateFighter(moves, frames, BAL_0);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.total).toBeLessThanOrEqual(1000);
    expect(r.balanceVersion).toBe('bal-0');
  });
  it('Schema 错误给出 <文件>#<路径>', () => {
    const { moves, frames } = makeTestPack();
    (moves.moves['5L'] as { guard: string }).guard = 'middle';
    const r = validateFighter(moves, frames);
    expect(r.ok).toBe(false);
    expect(r.errors).toContainEqual(expect.objectContaining({ path: 'moves.json#moves.5L.guard', actual: 'middle' }));
  });
  it('动画前摇短于最小帧数时报错，并给出允许值', () => {
    const { moves, frames } = makeTestPack();
    frames.moves['5H']!.startup = 10;
    const r = validateFighter(moves, frames);
    expect(r.errors).toContainEqual(expect.objectContaining({ path: 'frames.json#moves.5H.startup', actual: 10, allowed: '≥ 14' }));
  });
  it('缺少必填普通技时报错', () => {
    const { moves, frames } = makeTestPack({ '2L': null });
    expect(validateFighter(moves, frames).errors).toContainEqual(err('moves.json#moves.2L'));
  });
  it('空中攻击必须是上段', () => {
    const { moves, frames } = makeTestPack();
    moves.moves['j.H']!.guard = 'mid';
    expect(validateFighter(moves, frames).errors).toContainEqual(err('moves.json#moves.j.H.guard'));
  });
  it('超出预算时报错', () => {
    const { moves, frames } = makeTestPack();
    expect(validateFighter(moves, frames, { ...BAL_0, limits: { ...BAL_0.limits, budget: 500 } }).errors).toContainEqual(err('budget'));
  });
  it('前摇 ≥ 18 帧却没有蓄力动作时报错', () => {
    const { moves, frames } = makeTestPack();
    frames.moves.super!.windup = { angleDeg: 10, travel: 50 };
    expect(validateFighter(moves, frames).errors).toContainEqual(err('frames.json#moves.super.windup'));
  });
  it('只有普通技可以取消成必杀', () => {
    const { moves, frames } = makeTestPack();
    moves.moves['5SP']!.cancel = ['special'];
    expect(validateFighter(moves, frames).errors).toContainEqual(err('moves.json#moves.5SP.cancel'));
  });
  it('非 anti_air 的必杀不能带无敌', () => {
    const { moves, frames } = makeTestPack();
    moves.moves['6SP']!.invuln = { kind: 'all', frames: 3 };
    expect(validateFighter(moves, frames).errors).toContainEqual(err('moves.json#moves.6SP.invuln'));
  });
  it('compileFighter 遇到非法角色包时抛出中文错误', () => {
    const { moves, frames } = makeTestPack({ '5L': null });
    expect(() => compileFighter('bad', moves, frames)).toThrow(/校验失败/);
  });
  it('compileFighter 对合法角色包返回编译结果', () => {
    const { moves, frames } = makeTestPack();
    expect(compileFighter('ok', moves, frames, BAL_0).moves['5L']!.slot).toBe('5L');
  });
});
