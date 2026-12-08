import { describe, expect, it } from 'vitest';
import { createWorld, R06, RULES, type RulesId, type World } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { fighterObs, gameInfo, ObsHistory } from '../src/index';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
const world = (rules: RulesId = 'rules-0.6'): World => createWorld(A, B, { rules });

describe('S3 观测：起身、滚动、连防、推防', () => {
  it('站立时新字段取默认值', () => {
    expect(fighterObs(world().fighters[0])).toMatchObject({ left: 0, knockdown: null, rollDir: 0, blockChain: 0, pushblock: false });
  });
  it('倒地给出种类与剩余帧，起身、滚动给出剩余帧和滚动方向', () => {
    const f = world().fighters[0];
    Object.assign(f, { mode: 'knockdown', kd: 'soft', t: 26, dur: R06.knockdown.soft });
    expect(fighterObs(f)).toMatchObject({ mode: 'knockdown', knockdown: 'soft', left: 4 });
    Object.assign(f, { mode: 'rise', t: 2, dur: R06.rise });
    expect(fighterObs(f)).toMatchObject({ mode: 'rise', knockdown: null, left: R06.rise - 2 });
    Object.assign(f, { mode: 'roll', t: 5, dur: R06.roll.frames, rollDir: -1 });
    expect(fighterObs(f)).toMatchObject({ mode: 'roll', rollDir: -1, left: R06.roll.frames - 5, phaseFrame: 5 });
  });
  it('推防可用：近身攻击的防御硬直、本段未用、能量够；任一条件不满足都是 false', () => {
    const f = world().fighters[1];
    Object.assign(f, { mode: 'blockstun', t: 1, dur: 12, blockChain: 2, pbUsed: false, pbMelee: true, meter: R06.pushblock.cost });
    expect(fighterObs(f)).toMatchObject({ pushblock: true, blockChain: 2, left: 11 });
    expect(fighterObs({ ...f, meter: R06.pushblock.cost - 1 }).pushblock).toBe(false);
    expect(fighterObs({ ...f, pbUsed: true }).pushblock).toBe(false);
    expect(fighterObs({ ...f, pbMelee: false }).pushblock).toBe(false);
    expect(fighterObs({ ...f, mode: 'hitstun' }).pushblock).toBe(false);
  });
  it('rules-0.5 下同样的状态不能推防', () => {
    const f = world('rules-0.5').fighters[1];
    Object.assign(f, { mode: 'blockstun', t: 1, dur: 12, pbMelee: true, meter: 1000 });
    expect(fighterObs(f).pushblock).toBe(false);
  });
});

describe('S3 观测：推防事件', () => {
  it('开局历史不满时，对手事件也只报一次', () => {
    const w = world();
    const h = new ObsHistory(3);
    w.events = [{ type: 'pushblock', side: 1 }];
    h.push(w);
    let seen = h.observe(w, 0).events.length;
    w.events = [];
    for (let i = 0; i < 6; i++) {
      h.push(w);
      seen += h.observe(w, 0).events.length;
    }
    expect(seen).toBe(1);
  });
  it('自己的推防当帧可见，对手的推防延迟 delay 帧', () => {
    const w = world();
    const h = new ObsHistory(3);
    for (let i = 0; i < 3; i++) h.push(w);
    w.events = [{ type: 'pushblock', side: 1 }];
    h.push(w);
    expect(h.observe(w, 1).events).toEqual([{ type: 'pushblock', by: 'self' }]);
    // 延迟窗口内对手还看不到；第 delay 帧之后才看到
    for (let i = 0; i < 2; i++) {
      w.events = [];
      h.push(w);
      expect(h.observe(w, 0).events).toEqual([]);
    }
    w.events = [];
    h.push(w);
    expect(h.observe(w, 0).events).toEqual([{ type: 'pushblock', by: 'opponent' }]);
    expect(h.observe(w, 1).events).toEqual([]);
    w.events = [];
    h.push(w);
    expect(h.observe(w, 0).events).toEqual([]);
  });
});

describe('S3 GameInfo.defense', () => {
  it('rules-0.6 给出防守数值，rules-0.5 为 null', () => {
    const info = gameInfo(A, B, 0, 10, 'rules-0.6');
    expect(info.defense).toEqual({
      knockdown: { soft: 30, hard: 50 }, rise: 12, roll: { frames: 24, invuln: 16, back: 1200, fwd: 1000 },
      pushblock: { cost: 250, distance: 1000 }, throwSlide: { distance: 1000, frames: 15 }, buffer: RULES.buffer,
    });
    expect(gameInfo(A, B, 0, 10, 'rules-0.5').defense).toBeNull();
  });
});
