import { describe, it, expect } from 'vitest';
import { createWorld, RULES, type World } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { fighterObs, mixSeed, ObsHistory, REACTION_DELAY } from '../src/index';

const world = (): World => createWorld(makeTestFighter('a'), makeTestFighter('b'));

describe('fighterObs', () => {
  it('站立时没有阶段，phaseFrame 是状态内帧数', () => {
    const w = world();
    w.fighters[0].t = 7;
    expect(fighterObs(w.fighters[0])).toMatchObject({ x: -1500, y: 0, facing: 1, hp: 1000, mode: 'stand', move: null, phase: null, phaseFrame: 7, air: false });
  });
  it('出招时给出槽位、阶段和阶段内帧号', () => {
    const w = world();
    const f = w.fighters[0];
    const m = f.def.moves['5H']!;
    Object.assign(f, { mode: 'attack', move: '5H', mf: 1 });
    expect(fighterObs(f)).toMatchObject({ move: '5H', phase: 'startup', phaseFrame: 1 });
    f.mf = m.startup + 1;
    expect(fighterObs(f)).toMatchObject({ phase: 'active', phaseFrame: 1 });
    f.mf = m.startup + m.active + 2;
    expect(fighterObs(f)).toMatchObject({ phase: 'recovery', phaseFrame: 2 });
  });
  it('投技也报告阶段', () => {
    const w = world();
    Object.assign(w.fighters[1], { mode: 'throw', mf: RULES.throw.startup + 1 });
    expect(fighterObs(w.fighters[1])).toMatchObject({ move: 'throw', phase: 'active', phaseFrame: 1 });
  });
});

describe('ObsHistory', () => {
  it('默认延迟 10 帧', () => {
    expect(new ObsHistory().delay).toBe(REACTION_DELAY);
  });
  it('自己是当前帧，对手是 delay 帧之前', () => {
    const w = world();
    const h = new ObsHistory(3);
    for (let i = 0; i < 6; i++) {
      w.fighters[1].x = 1500 - i * 10;
      w.fighters[0].x = -1500 + i * 10;
      w.frame = i;
      h.push(w);
    }
    const o = h.observe(w, 0);
    expect(o.self.x).toBe(-1450);
    expect(o.opponent.x).toBe(1500 - 2 * 10);
    expect(o.distance).toBe(1480 - -1450);
    expect(o.delay).toBe(3);
  });
  it('开局不足 delay 帧时，对手用最早的快照', () => {
    const w = world();
    const h = new ObsHistory(10);
    h.push(w);
    w.fighters[1].x = 900;
    h.push(w);
    expect(h.observe(w, 0).opponent.x).toBe(1500);
  });
  it('切换新回合时清空上一局历史，不会看到上一局残影', () => {
    const w = world();
    const h = new ObsHistory(5);
    w.fighters[1].x = 4000;
    h.push(w);
    w.round = 2;
    w.fighters[1].x = 1500;
    h.push(w);
    expect(h.observe(w, 0).opponent.x).toBe(1500);
  });
  it('观察者视角：P2 看到的 self 是自己，墙距按自己的朝向', () => {
    const w = world();
    const h = new ObsHistory(0);
    h.push(w);
    const o = h.observe(w, 1);
    expect(o.self.x).toBe(1500);
    expect(o.self.facing).toBe(-1);
    expect(o.wallFront).toBe(1500 + RULES.stageHalf);
    expect(o.wallBack).toBe(RULES.stageHalf - 1500);
  });
  it('飞行道具也延迟，并标出是不是自己的', () => {
    const w = world();
    const h = new ObsHistory(1);
    w.projectiles.push({ owner: 1, slot: '5SP', x: 500, y: 1200, vx: -60, r: 150, life: 50, hits: 1, cooldown: 0 });
    h.push(w);
    w.projectiles[0]!.x = 440;
    h.push(w);
    const o = h.observe(w, 0);
    expect(o.projectiles).toEqual([{ mine: false, x: 500, y: 1200, vx: -60, r: 150 }]);
    expect(h.observe(w, 1).projectiles[0]!.mine).toBe(true);
  });
  it('快照是拷贝，之后修改世界不影响已记录的历史', () => {
    const w = world();
    const h = new ObsHistory(1);
    h.push(w);
    w.fighters[1].x = 0;
    h.push(w);
    expect(h.observe(w, 0).opponent.x).toBe(1500);
  });
});

describe('mixSeed', () => {
  it('确定、32 位无符号、不同输入结果不同', () => {
    expect(mixSeed(1, 2)).toBe(mixSeed(1, 2));
    expect(mixSeed(1, 2)).not.toBe(mixSeed(1, 3));
    expect(mixSeed(1, 2)).not.toBe(mixSeed(2, 1));
    expect(Number.isInteger(mixSeed(7, 9)) && mixSeed(7, 9) >= 0 && mixSeed(7, 9) < 2 ** 32).toBe(true);
  });
});
