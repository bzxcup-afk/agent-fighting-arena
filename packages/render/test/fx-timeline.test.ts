import { describe, it, expect } from 'vitest';
import { BTN, createWorld, NEUTRAL, startMove, step } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import type { FxFile } from '@arena/spec';
import { FxTimeline } from '../src/fx-timeline';

const FX: FxFile = {
  specVersion: '0.3',
  moves: {
    '5L': {
      arc: { from: 'hand_R_tip', to: 'opponent', on: ['hit'], color: '#9fd8ff', width: 30, jitter: 0.3, branches: 1 },
      light: { bone: 'hand_R_tip', on: ['startup', 'active'], color: '#ff8800', intensity: 1.5, range: 1000, flicker: 'steady' },
      emissive: { material: 'core', curve: 'flash', peak: 3, on: ['hit'] },
    },
    '5SP': {
      light: { bone: 'hand_R_tip', on: ['startup'], color: '#ff4400', intensity: 1.2, range: 1000, flicker: 'fire' },
      projectile: {
        light: { color: '#ffaa00', intensity: 2, range: 1500, flicker: 'fire' },
      },
    },
  },
};

const W = () => createWorld(makeTestFighter('a'), makeTestFighter('b'));

describe('FxTimeline', () => {
  it('命中触发的电弧在第 8 帧后消失，flash 在第 10 帧后消失', () => {
    const tl = new FxTimeline();
    const w = W();
    w.frame = 10;
    w.events = [{ type: 'hit', attacker: 0, slot: '5L', damage: 40, counter: false, combo: 1 }];
    tl.step(w, [FX, null]);
    expect(tl.active(w).arcs).toHaveLength(1);
    expect(tl.active(w).arcs[0]!.age).toBe(0);
    expect(tl.active(w).emissive).toHaveLength(1);

    // 推进到第 17 帧（age = 7），电弧仍在
    w.events = [];
    for (let f = 11; f <= 17; f++) {
      w.frame = f;
      tl.step(w, [FX, null]);
    }
    expect(tl.active(w).arcs).toHaveLength(1);
    expect(tl.active(w).arcs[0]!.age).toBe(7);

    // 第 18 帧（age = 8），电弧消失，emissive(flash) 仍在（<10）
    w.frame = 18;
    tl.step(w, [FX, null]);
    expect(tl.active(w).arcs).toHaveLength(0);
    expect(tl.active(w).emissive).toHaveLength(1);

    // 第 20 帧（age = 10），flash 消失
    w.frame = 20;
    tl.step(w, [FX, null]);
    expect(tl.active(w).emissive).toHaveLength(0);
  });

  it('同一方先出招式光、再发飞行道具光，只保留后者；reset 后清空', () => {
    const tl = new FxTimeline();
    const w = W();
    const f = w.fighters[0];
    startMove(f, '5SP');
    w.frame = 1;
    tl.step(w, [FX, null]);
    let act = tl.active(w);
    expect(act.lights).toHaveLength(1);
    expect(act.lights[0]!.source).toBe('move');

    // 第 2 帧：飞行道具生成（后开覆盖先开）
    w.frame = 2;
    w.projectiles.push({ owner: 0, slot: '5SP', x: 0, y: 1200, vx: 60, r: 150, life: 90, hits: 1, cooldown: 0 });
    tl.step(w, [FX, null]);
    act = tl.active(w);
    expect(act.lights).toHaveLength(1);
    expect(act.lights[0]!.source).toBe('projectile');

    // reset 后什么都不剩
    tl.reset();
    const empty = W();
    expect(tl.active(empty)).toEqual({ arcs: [], lights: [], emissive: [] });
  });

  it('带 hit 的对局逐帧跑两遍，输出完全相同', () => {
    const runPass = () => {
      const tl = new FxTimeline();
      const w = W();
      w.fighters[0].x = -300;
      w.fighters[1].x = 300;
      const trace: unknown[] = [];
      for (let i = 0; i < 40; i++) {
        const inp0 = i === 0 ? { dir: 5, buttons: BTN.L } : NEUTRAL;
        step(w, [inp0, NEUTRAL]);
        tl.step(w, [FX, null]);
        trace.push(tl.active(w));
      }
      return trace;
    };
    const r1 = runPass();
    const r2 = runPass();
    expect(r1).toEqual(r2);
    expect(r1.some((x: unknown) => (x as { arcs: unknown[] }).arcs.length > 0)).toBe(true);
  });

  it('同一帧多次读取 active() 复用结果，推进或重置后重新计算', () => {
    const tl = new FxTimeline();
    const w = W();
    tl.step(w, [null, null]);
    const first = tl.active(w);
    expect(tl.active(w)).toBe(first);
    step(w, [NEUTRAL, NEUTRAL]);
    tl.step(w, [null, null]);
    expect(tl.active(w)).not.toBe(first);
    const second = tl.active(w);
    tl.reset();
    expect(tl.active(w)).not.toBe(second);
  });
});
