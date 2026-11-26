import { describe, it, expect } from 'vitest';
import { validateFighter } from '../src/validate';
import { makeTestPack } from '../src/testing';

const err = (path: string) => expect.objectContaining({ path });

describe('终审修复：校验器不能被伪造的帧表绕过', () => {
  it('lEff 小于攻击圆实际最远距离时报错', () => {
    const { moves, frames } = makeTestPack();
    const b = frames.moves['5H']!;
    b.hit = b.hit.map(() => [{ x: 3000, y: 1200, r: 200 }]);
    expect(validateFighter(moves, frames).errors).toContainEqual(err('frames.json#moves.5H.lEff'));
  });
  it('受击延伸缺失时报错', () => {
    const { moves, frames } = makeTestPack();
    const b = frames.moves['5H']!;
    b.hurtExt = b.hurtExt.map(() => []);
    expect(validateFighter(moves, frames).errors).toContainEqual(err('frames.json#moves.5H.hurtExt'));
  });
  it('突进每帧位移超过 400 u 时报错（防止穿过对手）', () => {
    const { moves, frames } = makeTestPack();
    const m = moves.moves['6SP']!;
    if (m.block === 'rush') m.rush = { distance: 3000, fromFrame: 1, toFrame: 1 };
    expect(validateFighter(moves, frames).errors).toContainEqual(err('moves.json#moves.6SP.rush'));
  });
  it('对空技不能带取消（上升中取消会悬空）', () => {
    const { moves, frames } = makeTestPack();
    moves.moves['2SP']!.cancel = ['super'];
    expect(validateFighter(moves, frames).errors).toContainEqual(err('moves.json#moves.2SP.cancel'));
  });
});

describe('第二轮评审：飞行道具生成点', () => {
  it('spawn 帧早于生效段时报错', () => {
    const { moves, frames } = makeTestPack();
    frames.moves['5SP']!.spawn!.frame = 1;
    expect(validateFighter(moves, frames).errors).toContainEqual(err('frames.json#moves.5SP.spawn.frame'));
  });
  it('生成点超出申报射程时报错', () => {
    const { moves, frames } = makeTestPack();
    frames.moves['5SP']!.spawn!.x = 3000;
    expect(validateFighter(moves, frames).errors).toContainEqual(err('frames.json#moves.5SP.lEff'));
  });
});

describe('P0b 终审：背后的攻击距离', () => {
  it('攻击圆向后伸出时，按绝对距离核对 lEff', () => {
    const { moves, frames } = makeTestPack();
    const b = frames.moves['5L']!;
    b.hit = b.hit.map(() => [{ x: -2500, y: 1200, r: 100 }]);
    expect(validateFighter(moves, frames).errors).toContainEqual(err('frames.json#moves.5L.lEff'));
  });
});
