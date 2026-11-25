import { describe, it, expect } from 'vitest';
import { DUMMY_MOVES, makeTestFighter } from '@arena/spec/testing';
import type { MoveDef } from '@arena/spec';
import { IN, N, duel } from './helpers';
import { step } from '../src/step';
import { hashWorld } from '../src/hash';
import type { Side, World } from '../src/types';

describe('第二轮评审修复', () => {
  it('双方同时突进对冲：不会在地面互相穿过', () => {
    const r = { def: { ...DUMMY_MOVES['6SP'].def, rush: { distance: 1600, fromFrame: 4, toFrame: 7 } } as MoveDef, geo: DUMMY_MOVES['6SP'].geo };
    const w = duel(1050, makeTestFighter('a', { '6SP': r }), makeTestFighter('b', { '6SP': r }));
    step(w, [IN(6, 'SP'), IN(4, 'SP')]);
    for (let k = 0; k < 6; k++) {
      step(w, [N, N]);
      expect(w.fighters[0].x).toBeLessThan(w.fighters[1].x);
    }
  });

  const freeFrame = (w: World, s: Side) => {
    for (let k = 0; k < 80; k++) { step(w, [N, N]); if (w.fighters[s].mode === 'stand') return w.frame; }
    return -1;
  };
  it('投技：P1 主投与 P2 主投的收招帧数相同', () => {
    const a = duel(400); step(a, [IN(5, 'G'), N]);
    const b = duel(400); step(b, [N, IN(5, 'G')]);
    expect(freeFrame(a, 0)).toBe(freeFrame(b, 1));
  });
  it('拆投：P1 主投与 P2 主投后双方恢复帧数相同', () => {
    const run = (t: Side) => {
      const w = duel(400);
      step(w, t === 0 ? [IN(5, 'G'), N] : [N, IN(5, 'G')]);
      while (w.fighters[1 - t]!.mode !== 'thrown') step(w, [N, N]);
      step(w, t === 0 ? [N, IN(5, 'G')] : [IN(5, 'G'), N]);
      return [freeFrame(w, t), w.fighters[1 - t]!.mode];
    };
    expect(run(0)).toEqual(run(1));
  });
  it('哈希包含输入缓冲：停顿中按键不同则哈希不同', () => {
    const a = duel(); const b = duel();
    a.hitstop = 5; b.hitstop = 5;
    step(a, [IN(5, 'L'), N]); step(b, [N, N]);
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });
  it('哈希包含飞行道具的槽位', () => {
    const a = duel(); const b = duel();
    const p = { owner: 0 as const, x: 0, y: 1200, vx: 60, r: 150, life: 50, hits: 1, cooldown: 0 };
    a.projectiles.push({ ...p, slot: '5SP' }); b.projectiles.push({ ...p, slot: 'super' });
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });
});
