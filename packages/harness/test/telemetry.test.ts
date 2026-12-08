import { describe, it, expect } from 'vitest';
import { createWorld, R06, type Projectile, type World } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { TelemetryTracker } from '../src/telemetry';

const world = (): World => createWorld(makeTestFighter('a'), makeTestFighter('b'));
const endRound = (w: World, t: TelemetryTracker) => {
  w.events = [{ type: 'round_end', winner: 0, reason: 'ko' }];
  w.timer = 3000;
  t.observe(w);
  return t.rounds.at(-1)!;
};

describe('TelemetryTracker', () => {
  it('出招一次、挥空一次', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    Object.assign(w.fighters[0], { mode: 'attack', move: '5H', mf: 1, contact: false });
    t.observe(w);
    Object.assign(w.fighters[0], { mf: 5 });
    t.observe(w);
    Object.assign(w.fighters[0], { mode: 'stand', move: null, mf: 0 });
    t.observe(w);
    const r = endRound(w, t);
    expect(r.sides[0].slots['5H']).toEqual({ uses: 1, hit: 0, block: 0, whiff: 1, damage: 0 });
  });
  it('被打断不算挥空', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    Object.assign(w.fighters[0], { mode: 'attack', move: '5H', mf: 1, contact: false });
    t.observe(w);
    Object.assign(w.fighters[0], { mode: 'hitstun', move: null, mf: 0 });
    t.observe(w);
    expect(endRound(w, t).sides[0].slots['5H']!.whiff).toBe(0);
  });
  it('命中、被防（含磨血）、伤害与承伤', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    w.events = [{ type: 'hit', attacker: 0, slot: '5H', damage: 100, counter: false, combo: 1 }];
    t.observe(w);
    w.events = [{ type: 'block', attacker: 0, slot: '5H', chip: 5 }];
    t.observe(w);
    w.events = [{ type: 'hit', attacker: 1, slot: 'throw', damage: 120, counter: false, combo: 1 }];
    t.observe(w);
    const r = endRound(w, t);
    expect(r.sides[0].slots['5H']).toMatchObject({ hit: 1, block: 1, damage: 105 });
    expect(r.sides[0].damageDealt).toBe(105);
    expect(r.sides[0].damageTaken).toBe(120);
    expect(r.sides[1].damageTaken).toBe(105);
    expect(r.sides[1].slots.throw).toMatchObject({ hit: 1, damage: 120 });
  });
  it('收招中被打记为被惩罚，并记下位置', () => {
    const w = world(); const t = new TelemetryTracker();
    const m = w.fighters[1].def.moves['5H']!;
    Object.assign(w.fighters[1], { mode: 'attack', move: '5H', mf: m.startup + m.active + 1, x: 900 });
    t.observe(w);
    Object.assign(w.fighters[1], { mode: 'hitstun', move: null, mf: 0 });
    w.events = [{ type: 'hit', attacker: 0, slot: '5L', damage: 40, counter: false, combo: 1 }];
    t.observe(w);
    expect(endRound(w, t).sides[1].punished).toEqual([900]);
  });
  it('局结束时产出战报和事实解说，下一局重新计数且不误记上一局挥空', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    w.events = [{ type: 'hit', attacker: 0, slot: '5H', damage: 100, counter: false, combo: 1 }];
    t.observe(w);
    // 假设 P2 在第 1 局结束帧处于未接触攻击状态
    Object.assign(w.fighters[1], { mode: 'attack', move: '5L', mf: 2, contact: false });
    const r = endRound(w, t);
    expect(r).toMatchObject({ round: 1, winner: 0, reason: 'ko', frames: 600 });
    expect(r.facts).toContain('P1 伤害主要来自 5H（100）');
    w.round = 2;
    Object.assign(w.fighters[1], { mode: 'stand', move: null, mf: 0 });
    w.events = [];
    t.observe(w);
    w.events = [{ type: 'round_end', winner: null, reason: 'time' }];
    w.timer = 0;
    t.observe(w);
    expect(t.rounds).toHaveLength(2);
    expect(t.rounds[1]!.sides[0].damageDealt).toBe(0);
    expect(t.rounds[1]!.sides[1].slots['5L']).toBeUndefined();
  });
  it('挥空 3 次以上才写进事实', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    for (let k = 0; k < 3; k++) {
      Object.assign(w.fighters[1], { mode: 'attack', move: '2L', mf: 1, contact: false });
      t.observe(w);
      Object.assign(w.fighters[1], { mode: 'crouch', move: null, mf: 0 });
      t.observe(w);
    }
    expect(endRound(w, t).facts).toContain('P2 的 2L 挥空 3 次');
  });
  it('每回合记录距离：frames、sum、far（> 2000 u）', () => {
    const w = world(); const t = new TelemetryTracker();
    t.observe(w);
    t.observe(w);
    w.fighters[0].x = -500; w.fighters[1].x = 500;
    t.observe(w);
    const r = endRound(w, t); // endRound 里还会 observe 一次（距离 1000）
    expect(r.spacing).toEqual({ frames: 4, sum: 3000 + 3000 + 1000 + 1000, far: 2 });
  });
  it('打法指标分别统计中跳、大跳、空中攻击、中距离普通技和收招反击', () => {
    const w = world(); const t = new TelemetryTracker();
    const [a, b] = w.fighters;
    w.fighters[0].x = -900; w.fighters[1].x = 900;
    a.mode = 'prejump'; t.observe(w);
    Object.assign(a, { mode: 'air', air: true, hop: true }); t.observe(w);
    Object.assign(a, { mode: 'attack', move: 'j.H', mf: 1 }); t.observe(w);
    Object.assign(a, { mode: 'prejump', air: false, hop: false }); t.observe(w);
    Object.assign(a, { mode: 'air', air: true }); t.observe(w);
    Object.assign(a, { mode: 'attack', air: false, move: '5H', mf: 1 }); t.observe(w);
    const heavy = b.def.moves['5H']!;
    Object.assign(b, { mode: 'attack', move: '5H', mf: heavy.startup + heavy.active + 1 }); t.observe(w);
    // 收招反击只认模拟器的 whiff 标记：没有标记的 counter（前摇中被打）不算
    w.events = [{ type: 'hit', attacker: 0, slot: '5H', damage: 48, counter: true, combo: 1 }];
    t.observe(w);
    w.events = [{ type: 'hit', attacker: 0, slot: '5H', damage: 48, counter: true, combo: 1, whiff: true }];
    t.observe(w);
    expect(endRound(w, t).sides[0].style).toMatchObject({
      hops: 1, jumps: 1, airAttacks: 1, normals: 1, midNormals: 1, recoveryCounters: 1,
    });
  });
  it('统计推防、前后滚，以及滚动无敌结束后被打中', () => {
    const w = world(); const t = new TelemetryTracker();
    const [a, b] = w.fighters;
    t.observe(w);
    w.events = [{ type: 'pushblock', side: 1 }]; t.observe(w);
    w.events = [];
    Object.assign(a, { mode: 'knockdown' }); t.observe(w);
    Object.assign(a, { mode: 'roll', t: 0, rollDir: -1 }); t.observe(w); // P1 朝右，向左滚 = 后滚
    Object.assign(a, { t: R06.roll.invuln - 1 }); t.observe(w);
    // 无敌帧内被打（实际不会发生，这里只验证计数口径）不算，无敌结束后才算
    w.events = [{ type: 'hit', attacker: 1, slot: '5L', damage: 30, counter: false, combo: 1 }];
    Object.assign(a, { t: R06.roll.invuln }); t.observe(w);
    w.events = [{ type: 'hit', attacker: 1, slot: '5L', damage: 30, counter: false, combo: 1 }];
    Object.assign(a, { mode: 'hitstun', t: 0 }); t.observe(w);
    w.events = [];
    Object.assign(b, { mode: 'knockdown' }); t.observe(w);
    Object.assign(b, { mode: 'roll', t: 0, rollDir: -1 }); t.observe(w); // P2 朝左，向左滚 = 前滚
    const r = endRound(w, t);
    expect(r.sides[0].style).toMatchObject({ rollsBack: 1, rollsFwd: 0, rollPunished: 1, pushblocks: 0 });
    expect(r.sides[1].style).toMatchObject({ rollsBack: 0, rollsFwd: 1, pushblocks: 1 });
  });
  it('只统计同一颗飞行道具从脚下穿过，中心重合帧不丢失穿越', () => {
    const w = world(); const t = new TelemetryTracker();
    const fighter = w.fighters[0];
    Object.assign(fighter, { mode: 'air', air: true, x: 0, y: 600 });
    const projectile: Projectile = { owner: 1, slot: '5SP', x: 100, y: 300, vx: -100, r: 100, life: 10, hits: 1, cooldown: 0 };
    const under = { ...projectile };
    const above = { ...projectile, y: 900 };
    const replaced = { ...projectile };
    w.projectiles = [under, above, replaced]; t.observe(w);
    under.x = 0; above.x = -100; w.projectiles.pop(); t.observe(w);
    under.x = -100; w.projectiles.push({ ...replaced, x: -100 }); t.observe(w);
    expect(endRound(w, t).sides[0].style?.projJumped).toBe(1);
  });
  it('被打飞时飞行道具从身下穿过不算跳过', () => {
    const w = world(); const t = new TelemetryTracker();
    Object.assign(w.fighters[0], { mode: 'launched', air: true, x: 0, y: 600 });
    const shot: Projectile = { owner: 1, slot: '5SP', x: 100, y: 300, vx: -100, r: 100, life: 10, hits: 1, cooldown: 0 };
    w.projectiles = [shot]; t.observe(w);
    shot.x = -100; t.observe(w);
    expect(endRound(w, t).sides[0].style?.projJumped).toBe(0);
  });
});
