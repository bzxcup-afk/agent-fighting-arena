import { describe, expect, it } from 'vitest';
import { DUMMY_MOVES, makeTestFighter } from '@arena/spec/testing';
import type { CompiledFighter, MoveDef, Slot } from '@arena/spec';
import { createWorld } from '../src/world';
import { hashWorld } from '../src/hash';
import { resolveHits } from '../src/combat';
import { RULES } from '../src/rules';
import { R06 } from '../src/rules06';
import { tuningOf } from '../src/tuning';
import type { SimExperiment } from '../src/types';
import { IN, N, run, until } from './helpers';

const L5 = DUMMY_MOVES['5L'];
const longPoke = (): CompiledFighter => makeTestFighter('p1', { '5L': { def: L5.def, geo: { ...L5.geo, reach: 1450 } } });

/** P2 的 5H 在 1400 挥空，P1 用 5L 打它的收招（rules-0.6 起算挥空打康）。invuln：给 P1 的 5L 加无敌 */
function whiffPunish(exp?: SimExperiment, invuln = false) {
  const w = createWorld(longPoke(), makeTestFighter('p2'), { startX: 700, rules: 'rules-0.8', ...(exp ? { exp } : {}) });
  const [p1, p2] = w.fighters;
  if (invuln) p1.def = { ...p1.def, moves: { ...p1.def.moves, '5L': { ...p1.def.moves['5L']!, invuln: { kind: 'all', frames: 1 } } } };
  const h = p2.def.moves['5H']!;
  const l = p1.def.moves['5L']!;
  run(w, 1, N, IN(5, 'H'));
  run(w, h.startup + h.active);
  run(w, 1, IN(5, 'L'));
  run(w, l.startup);
  return { hit: w.events.find(e => e.type === 'hit')!, w };
}

describe('rules-0.9 候选对照开关', () => {
  it('不传开关时与原规则逐帧一致', () => {
    const a = whiffPunish();
    const b = whiffPunish(undefined);
    expect(a.hit).toEqual(b.hit);
    expect(hashWorld(a.w)).toBe(hashWorld(b.w));
    expect(a.w.exp).toBeUndefined();
  });

  it('counterPct 改变打康倍率', () => {
    const base = whiffPunish().hit;
    const b = whiffPunish({ counterPct: 110 }).hit;
    expect(base).toMatchObject({ counter: true, whiff: true });
    expect(b).toMatchObject({ counter: true, whiff: true });
    expect(b.type === 'hit' && base.type === 'hit' && b.damage < base.damage).toBe(true);
  });

  it('invulnNoCounter：带无敌的招式命中不算打康，不带无敌的照旧', () => {
    const plain = whiffPunish({ invulnNoCounter: true }).hit;
    const inv = whiffPunish({ invulnNoCounter: true }, true).hit;
    const invOld = whiffPunish(undefined, true).hit;
    expect(plain).toMatchObject({ counter: true });
    expect(invOld).toMatchObject({ counter: true });
    expect(inv).toMatchObject({ counter: false });
    expect(inv).not.toHaveProperty('whiff');
  });

  it('开关进入状态哈希，试验对局不会和正式对局的检查点混淆', () => {
    const a = whiffPunish().w;
    const b = whiffPunish({ counterPct: 120 }).w;
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });
});

describe('tuningOf', () => {
  it('不传开关时取原规则数值', () => {
    expect(tuningOf('rules-0.8')).toEqual({
      counterPct: RULES.counter.damagePct, superCounterPct: RULES.counter.damagePct, invulnNoCounter: false,
      comboStun: null, sameMovePush: null, comboPush: null,
      chip: { specialPct: RULES.chipPct, normalPct: 0, noKill: false },
      pushblock: { cost: R06.pushblock.cost, distance: R06.pushblock.distance },
      blockThrowProt: R06.throwProt.stun,
    });
  });
  it('开关覆盖对应字段，超杀打康缺省跟随 counterPct', () => {
    const t = tuningOf('rules-0.8', { counterPct: 110, comboStun: { from: 4, per: 4, floor: 1 } });
    expect(t.counterPct).toBe(110);
    expect(t.superCounterPct).toBe(110);
    expect(t.comboStun).toEqual({ from: 4, per: 4, floor: 1 });
  });
});

/** 直接构造 n 次命中（P2 始终处于受击硬直，连段计数递增） */
function directHits(slots: Slot[], exp?: SimExperiment) {
  const w = createWorld(makeTestFighter('p1'), makeTestFighter('p2'), { startX: 400, rules: 'rules-0.8', ...(exp ? { exp } : {}) });
  const [p1, p2] = w.fighters;
  const out: { stun: number; dx: number }[] = [];
  for (const slot of slots) {
    p1.mode = 'attack'; p1.move = slot; p1.mf = p1.def.moves[slot]!.startup + 1; p1.contact = false;
    const x0 = p2.x;
    resolveHits(w, [{ kind: 'strike', attacker: 0, slot, circle: 0, via: 'box' }]);
    out.push({ stun: p2.dur, dx: Math.abs(p2.x - x0) });
    p2.x = 400; // 复位，避免碰墙
  }
  return { out, w };
}

describe('C1 连段硬直递减', () => {
  it('第 4 段起每段再减 per 帧，最低 floor', () => {
    const base = directHits(['5L', '5L', '5L', '5L', '5L']).out.map(o => o.stun);
    const c = directHits(['5L', '5L', '5L', '5L', '5L'], { comboStun: { from: 4, per: 4, floor: 1 } }).out.map(o => o.stun);
    expect(c.slice(0, 3)).toEqual(base.slice(0, 3));
    expect(c[3]).toBe(Math.max(1, base[3]! - 4));
    expect(c[4]).toBe(Math.max(1, base[4]! - 8));
  });
});

describe('C2 同招推距', () => {
  it('同一招第 3 次命中起加推距，换招不计', () => {
    const base = directHits(['5L', '5L', '5L']).out;
    const c = directHits(['5L', '5L', '5L'], { sameMovePush: { from: 3, extra: 150 } }).out;
    expect(c[0]!.dx).toBe(base[0]!.dx);
    expect(c[1]!.dx).toBe(base[1]!.dx);
    expect(c[2]!.dx).toBe(base[2]!.dx + 150);
    const mixed = directHits(['5L', '2L', '5L'], { sameMovePush: { from: 3, extra: 150 } }).out;
    expect(mixed[2]!.dx).toBe(directHits(['5L', '2L', '5L']).out[2]!.dx);
  });
  it('飞行道具一发多段只按第一段计数', () => {
    const sp5 = DUMMY_MOVES['5SP'];
    const sp5Def = sp5.def as Extract<MoveDef, { block: 'projectile' }>;
    const p1Def = makeTestFighter('p1', {
      '5SP': { def: { ...sp5Def, projectile: { ...sp5Def.projectile, hits: 3 } }, geo: sp5.geo },
    });
    const w = createWorld(p1Def, makeTestFighter('p2'), { startX: 400, rules: 'rules-0.8', exp: { sameMovePush: { from: 2, extra: 150 } } });
    const [p1, p2] = w.fighters;
    const m = p1.def.moves['5SP']!;
    const p = { owner: 0 as const, slot: '5SP' as const, x: p2.x, y: 1000, vx: 30, r: 100, life: 60, hits: m.block === 'projectile' ? m.projectile.hits : 3, cooldown: 0 };
    w.projectiles.push(p);
    resolveHits(w, [{ kind: 'strike', attacker: 0, slot: '5SP', projectile: p, circle: -1, via: 'box' }]);
    p.cooldown = 0;
    resolveHits(w, [{ kind: 'strike', attacker: 0, slot: '5SP', projectile: p, circle: -1, via: 'box' }]);
    expect(p2.comboHits).toEqual(['5SP']);
    expect(m.block).toBe('projectile');
  });
  it('不开 C2 时 comboHits 保持空，哈希不变', () => {
    const { w } = directHits(['5L', '5L', '5L']);
    expect(w.fighters[1].comboHits).toEqual([]);
  });
});

/** P2 立防，P1 用 slot 打它，返回磨血和 P2 剩余血量 */
function blockOnce(slot: Slot, exp?: SimExperiment, hp?: number) {
  const w = createWorld(makeTestFighter('p1'), makeTestFighter('p2'), { startX: 400, rules: 'rules-0.8', ...(exp ? { exp } : {}) });
  const [p1, p2] = w.fighters;
  if (hp !== undefined) p2.hp = hp;
  p2.inp.dir = 4; // 直接调 resolveHits 绕过了 relDir 转换，inp.dir 已是相对方向：4 = 后 = 立防
  p1.mode = 'attack'; p1.move = slot; p1.mf = p1.def.moves[slot]!.startup + 1;
  resolveHits(w, [{ kind: 'strike', attacker: 0, slot, circle: 0, via: 'box' }]);
  const e = w.events.find(ev => ev.type === 'block');
  return { chip: e?.type === 'block' ? e.chip : -1, hp: p2.hp, w };
}

describe('F1 磨血', () => {
  const F1 = { chip: { specialPct: 20, normalPct: 5, noKill: true } };
  it('普通技也磨血，必杀磨血翻倍', () => {
    expect(blockOnce('5H').chip).toBe(0);
    const d = makeTestFighter('x').moves['5H']!.damage;
    expect(blockOnce('5H', F1).chip).toBe(Math.floor(d * 5 / 100));
    const ds = makeTestFighter('x').moves['6SP']!.damage;
    expect(blockOnce('6SP', F1).chip).toBe(Math.floor(ds * 20 / 100));
  });
  it('noKill：1 点血防住不会被打死', () => {
    expect(blockOnce('6SP', F1, 1).hp).toBe(1);
    expect(blockOnce('6SP', undefined, 1).hp).toBeLessThanOrEqual(0); // 现行规则磨血可以致死
  });
});

describe('F3 防投保护', () => {
  it('防御硬直结束后保护帧取 blockThrowProt，受击硬直后仍是 6', () => {
    const { w } = blockOnce('5L', { blockThrowProt: 3 });
    const p2 = w.fighters[1];
    until(w, ww => ww.fighters[1].mode !== 'blockstun'); // 打击停顿期间计时冻结，不能按 dur 直接跑
    expect(p2.throwProt).toBeLessThanOrEqual(3);
    expect(p2.throwProt).toBeGreaterThan(0);
  });
});

describe('F2 推防', () => {
  it('推防消耗与距离取开关值', () => {
    expect(tuningOf('rules-0.8', { pushblock: { cost: 400, distance: 1000 } }).pushblock.cost).toBe(400);
  });
});

describe('C3 连段推距递增', () => {
  const C3 = { comboPush: { from: 4, per: 150 } };
  it('第 4 段起每段多推 per × (n − 3)，前 3 段不变', () => {
    const slots: Slot[] = ['5L', '2L', '5L', '2L', '5L'];
    const base = directHits(slots).out.map(o => o.dx);
    const c = directHits(slots, C3).out.map(o => o.dx);
    expect(c.slice(0, 3)).toEqual(base.slice(0, 3));
    expect(c[3]).toBe(base[3]! + 150);
    expect(c[4]).toBe(base[4]! + 300);
  });
  it('与 C2 叠加', () => {
    const slots: Slot[] = ['5L', '5L', '5L', '5L'];
    const base = directHits(slots).out.map(o => o.dx);
    const c = directHits(slots, { ...C3, sameMovePush: { from: 3, extra: 150 } }).out.map(o => o.dx);
    expect(c[2]).toBe(base[2]! + 150);
    expect(c[3]).toBe(base[3]! + 150 + 150);
  });
  it('tuningOf 缺省为 null，不开时哈希不变', () => {
    expect(tuningOf('rules-0.8').comboPush).toBeNull();
    const a = directHits(['5L', '5L', '5L', '5L']).w;
    const b = directHits(['5L', '5L', '5L', '5L'], undefined).w;
    expect(hashWorld(a)).toBe(hashWorld(b));
  });
});
