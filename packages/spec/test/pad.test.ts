import { describe, expect, it } from 'vitest';
import { BAL_3, BAL_4, minFrames } from '../src/balance';
import { padMove, padProjectiles, sourceFrame } from '../src/pad';
import { makeTestFighter } from '../src/testing';
import type { CompiledMove } from '../src/types';

const F = makeTestFighter('t', {}, BAL_3);
const proj = F.moves['5SP'] as CompiledMove;

describe('飞行道具补帧', () => {
  it('补到 bal-4 基准：前摇 = 最小 + 4，收招 = 最小 + 18', () => {
    expect(proj.block).toBe('projectile');
    const mn = minFrames('5SP', proj, proj.lEff, BAL_4);
    const p = padProjectiles(F).moves['5SP']!;
    expect(p.startup).toBe(Math.max(proj.startup, mn.startup + 4));
    expect(p.recovery).toBe(Math.max(proj.recovery, mn.recovery + 18));
    expect(p.active).toBe(proj.active);
    expect(p.hit).toEqual(proj.hit);
    expect(p.spawn!.frame).toBe(proj.spawn!.frame + (p.startup - proj.startup));
    expect(p.hurtExt.length).toBe(p.startup + p.active + p.recovery);
    expect(p.pad).toEqual({ startup: p.startup - proj.startup, recovery: p.recovery - proj.recovery });
  });

  it('补的帧定格：前摇定在原前摇最后一帧，收招定在生效段最后一帧', () => {
    const m = { ...proj, startup: 3, active: 2, recovery: 2, hurtExt: [[], [], [{ x: 1, y: 1, r: 1 }], [{ x: 2, y: 2, r: 2 }], [{ x: 3, y: 3, r: 3 }], [], []], spawn: { frame: 4, x: 0, y: 0 } } as CompiledMove;
    const p = padMove(m, { startup: 5, recovery: 3 });
    expect(p.hurtExt.map(cs => cs[0]?.x ?? 0)).toEqual([0, 0, 1, 1, 1, 2, 3, 3, 0, 0]);
    expect(p.spawn!.frame).toBe(6);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(mf => sourceFrame(p, mf))).toEqual([1, 2, 3, 3, 3, 4, 5, 5, 6, 7]);
  });

  it('不快于基准的不补；没有飞行道具的角色原样返回', () => {
    const slow = { ...proj, startup: 99, recovery: 99, hurtExt: Array(99 + proj.active + 99).fill([]), spawn: { ...proj.spawn!, frame: 100 } } as CompiledMove;
    expect(padMove(slow, { startup: 20, recovery: 40 })).toBe(slow);
    const noProj = { ...F, moves: { ...F.moves, '5SP': undefined } };
    expect(padProjectiles(noProj)).toBe(noProj);
  });

  it('超必杀槽位的飞行道具同样补帧', () => {
    const sup = { ...proj, slot: 'super' as const };
    const f = { ...F, moves: { ...F.moves, super: sup } };
    const mn = minFrames('super', sup, sup.lEff, BAL_4);
    expect(padProjectiles(f).moves.super!.recovery).toBe(Math.max(sup.recovery, mn.recovery + 18));
  });

  it('没有补帧的招式 sourceFrame 不变', () => {
    expect(sourceFrame(F.moves['5L']!, 7)).toBe(7);
  });
});
