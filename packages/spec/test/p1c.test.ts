import { describe, it, expect } from 'vitest';
import { validateFighter } from '../src/validate';
import { makeTestPack } from '../src/testing';

describe('帧表 parts', () => {
  it('测试角色带全 0 的 parts，并通过校验', () => {
    const { moves, frames } = makeTestPack();
    expect(frames.moves['5L']!.parts).toEqual(frames.moves['5L']!.hit.map(cs => cs.map(() => 0)));
    expect(validateFighter(moves, frames).errors).toEqual([]);
  });
  it('没有 parts 的旧帧表照样通过', () => {
    const { moves, frames } = makeTestPack();
    for (const b of Object.values(frames.moves)) delete b!.parts;
    expect(validateFighter(moves, frames).ok).toBe(true);
  });
  it('形状不一致或部位下标越界时报错', () => {
    const { moves, frames } = makeTestPack();
    frames.moves['5L']!.parts = [[0]];
    expect(validateFighter(moves, frames).errors).toContainEqual(expect.objectContaining({ path: 'frames.json#moves.5L.parts' }));
    const q = makeTestPack();
    q.frames.moves['5H']!.parts = q.frames.moves['5H']!.hit.map(cs => cs.map(() => 3));
    expect(validateFighter(q.moves, q.frames).errors).toContainEqual(expect.objectContaining({ path: 'frames.json#moves.5H.parts' }));
  });
});
