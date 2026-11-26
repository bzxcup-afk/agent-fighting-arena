import { describe, it, expect } from 'vitest';
import { moveDefSchema } from '../src/schema';
import { NON_STRIKING } from '../src/types';

const strike = { attackParts: [{ from: 'foreArm_R', to: 'hand_R', radius: 120 }], damage: 100, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 400, juggle: 1 };
const ok = (v: unknown) => moveDefSchema.safeParse(v);
const pathOf = (v: unknown) => { const r = ok(v); return r.success ? null : r.error.issues[0]!.path.join('.'); };

describe('P1 积木 Schema', () => {
  it('非打击积木列表', () => {
    expect(NON_STRIKING).toEqual(['command_grab', 'teleport', 'buff']);
  });
  it('当身：完整的打击字段 + 窗口', () => {
    expect(ok({ block: 'counter', ...strike, counter: { from: 2, to: 10 } }).success).toBe(true);
    expect(ok({ block: 'counter', ...strike }).success).toBe(false);
  });
  it('瞬移可以只写积木参数，打击字段由默认值补齐', () => {
    const r = ok({ block: 'teleport', teleport: { anchor: 'opponent', offset: 900 } });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toMatchObject({ attackParts: [], damage: 0, hitstun: 1, blockstun: 1, guard: 'mid', knockdown: 'none', pushback: 0, juggle: 0 });
  });
  it('瞬移写了伤害、攻击部位或取消：拒绝并给出路径', () => {
    expect(pathOf({ block: 'teleport', damage: 100, teleport: { anchor: 'self', offset: -1500 } })).toBe('damage');
    expect(pathOf({ block: 'teleport', attackParts: strike.attackParts, teleport: { anchor: 'self', offset: -1500 } })).toBe('attackParts');
    expect(ok({ block: 'teleport', cancel: ['super'], teleport: { anchor: 'self', offset: -1500 } }).success).toBe(false);
  });
  it('瞬移参数范围', () => {
    expect(ok({ block: 'teleport', teleport: { anchor: 'self', offset: 3001 } }).success).toBe(false);
    expect(ok({ block: 'teleport', teleport: { anchor: 'behind', offset: 900 } }).success).toBe(false);
  });
  it('增益：种类、倍率 101–120、持续 ≤ 300', () => {
    expect(ok({ block: 'buff', buff: { kind: 'damage', pct: 115, duration: 240 } }).success).toBe(true);
    expect(pathOf({ block: 'buff', buff: { kind: 'damage', pct: 121, duration: 240 } })).toBe('buff.pct');
    expect(pathOf({ block: 'buff', buff: { kind: 'defense', pct: 110, duration: 301 } })).toBe('buff.duration');
    expect(ok({ block: 'buff', buff: { kind: 'speed', pct: 110, duration: 100 } }).success).toBe(false);
  });
  it('指令投：必须写伤害，距离 500–1200，不能带攻击部位', () => {
    expect(ok({ block: 'command_grab', damage: 150, grab: { range: 900 } }).success).toBe(true);
    expect(pathOf({ block: 'command_grab', grab: { range: 900 } })).toBe('damage');
    expect(pathOf({ block: 'command_grab', damage: 150, grab: { range: 1300 } })).toBe('grab.range');
    expect(ok({ block: 'command_grab', damage: 150, grab: { range: 900 }, attackParts: strike.attackParts }).success).toBe(false);
  });
});

import { compileFighter, validateFighter } from '../src/validate';
import { EXTRA_MOVES, makeTestPack, bakeFor } from '../src/testing';
import { BAL_0, LIMITS, minFrames, moveCost } from '../src/balance';
import { findInfiniteCombo } from '../src/combo';
import { compileMoves } from '../src/compile';
import type { MoveDef } from '../src/types';

const err = (path: string) => expect.objectContaining({ path });
const packWith = (o: Parameters<typeof makeTestPack>[0]) => makeTestPack({ '5SP': null, '6SP': null, '2SP': null, super: null, ...o });

describe('P1 积木：校验与平衡', () => {
  it('带全部 4 种新积木的测试角色通过校验', () => {
    const a = packWith({ '5SP': EXTRA_MOVES.counter, '6SP': EXTRA_MOVES.teleportBehind, '2SP': EXTRA_MOVES.cgrab });
    expect(validateFighter(a.moves, a.frames, BAL_0).errors).toEqual([]);
    const b = packWith({ '5SP': EXTRA_MOVES.buff, '6SP': EXTRA_MOVES.teleportBack });
    expect(validateFighter(b.moves, b.frames, BAL_0).errors).toEqual([]);
  });
  it('当身窗口必须落在前摇内，且不超过 12 帧', () => {
    const p = packWith({ '5SP': EXTRA_MOVES.counter });
    const m = p.moves.moves['5SP'] as Extract<MoveDef, { block: 'counter' }>;
    m.counter = { from: 2, to: p.frames.moves['5SP']!.startup + 1 };
    expect(validateFighter(p.moves, p.frames).errors).toContainEqual(err('moves.json#moves.5SP.counter'));
    m.counter = { from: 1, to: 13 };
    p.frames.moves['5SP']!.startup = 20;
    expect(validateFighter(p.moves, p.frames).errors).toContainEqual(err('moves.json#moves.5SP.counter'));
  });
  it('当身落空的收招 ≥ 20', () => {
    const p = packWith({ '5SP': EXTRA_MOVES.counter });
    const b = p.frames.moves['5SP']!;
    b.recovery = 19;
    b.hurtExt = b.hurtExt.slice(0, b.startup + b.active + 19); // 总帧数跟着收招缩短，否则先报长度错误
    expect(validateFighter(p.moves, p.frames).errors).toContainEqual(err('frames.json#moves.5SP.recovery'));
  });
  it('指令投：前摇 ≥ 6、收招 ≥ 30、lEff ≥ 投技距离', () => {
    const p = packWith({ '2SP': EXTRA_MOVES.cgrab });
    const b = p.frames.moves['2SP']!;
    b.startup = 5; b.recovery = 29; b.lEff = 100;
    b.hurtExt = Array.from({ length: b.startup + b.active + b.recovery }, () => []);
    const errs = validateFighter(p.moves, p.frames).errors;
    expect(errs).toContainEqual(err('frames.json#moves.2SP.startup'));
    expect(errs).toContainEqual(err('frames.json#moves.2SP.recovery'));
    expect(errs).toContainEqual(err('frames.json#moves.2SP.lEff'));
  });
  it('瞬移：对手锚点 |offset| ≥ 600，自身锚点 ≥ 300，收招 ≥ 12', () => {
    const p = packWith({ '6SP': EXTRA_MOVES.teleportBehind });
    (p.moves.moves['6SP'] as Extract<MoveDef, { block: 'teleport' }>).teleport.offset = 500;
    expect(validateFighter(p.moves, p.frames).errors).toContainEqual(err('moves.json#moves.6SP.teleport.offset'));
    const q = packWith({ '6SP': EXTRA_MOVES.teleportBack });
    (q.moves.moves['6SP'] as Extract<MoveDef, { block: 'teleport' }>).teleport.offset = -200;
    const b = q.frames.moves['6SP']!;
    b.recovery = 11;
    b.hurtExt = Array.from({ length: b.startup + b.active + b.recovery }, () => []);
    const errs = validateFighter(q.moves, q.frames).errors;
    expect(errs).toContainEqual(err('moves.json#moves.6SP.teleport.offset'));
    expect(errs).toContainEqual(err('frames.json#moves.6SP.recovery'));
  });
  it('词条附加帧', () => {
    expect(minFrames('6SP', EXTRA_MOVES.teleportBehind.def, 0, BAL_0).startup).toBe(7);
    expect(minFrames('6SP', EXTRA_MOVES.teleportBack.def, 0, BAL_0).startup).toBe(3);
    expect(minFrames('5SP', EXTRA_MOVES.buff.def, 0, BAL_0).recovery).toBe(10);
  });
  it('成本公式', () => {
    const buff = bakeFor('5SP', EXTRA_MOVES.buff.def, EXTRA_MOVES.buff.geo, BAL_0);
    expect(moveCost('5SP', EXTRA_MOVES.buff.def, buff, BAL_0)).toBe(20 + 4 * 20 + 12);
    const behind = bakeFor('6SP', EXTRA_MOVES.teleportBehind.def, EXTRA_MOVES.teleportBehind.geo, BAL_0);
    const back = bakeFor('6SP', EXTRA_MOVES.teleportBack.def, EXTRA_MOVES.teleportBack.geo, BAL_0);
    expect(moveCost('6SP', EXTRA_MOVES.teleportBehind.def, behind, BAL_0)).toBeGreaterThan(moveCost('6SP', EXTRA_MOVES.teleportBack.def, back, BAL_0));
    const cg = bakeFor('2SP', EXTRA_MOVES.cgrab.def, EXTRA_MOVES.cgrab.geo, BAL_0);
    expect(cg.lEff).toBe(900);
    expect(cg.hit.every(h => h.length === 0)).toBe(true);
    expect(moveCost('2SP', EXTRA_MOVES.cgrab.def, cg, BAL_0)).toBe(75 + 27 + 2 * cg.active + 2 * Math.max(0, 15 - cg.startup) + 40);
  });
  it('组合检查能处理全部新积木（瞬移、增益不作为起点，新积木都不作为目标）', () => {
    const p = packWith({ '5SP': EXTRA_MOVES.counter, '6SP': EXTRA_MOVES.teleportBehind, '2SP': EXTRA_MOVES.cgrab, super: EXTRA_MOVES.buff });
    expect(findInfiniteCombo(compileMoves(p.moves.moves, p.frames.moves))).toBeNull();
  });
  it('compileFighter 用解析后的数据：省略的打击字段被补齐', () => {
    const p = packWith({ '6SP': EXTRA_MOVES.teleportBehind });
    const raw = JSON.parse(JSON.stringify(p.moves));
    raw.moves['6SP'] = { block: 'teleport', teleport: { anchor: 'opponent', offset: 900 } };
    const f = compileFighter('t', raw, p.frames);
    expect(f.moves['6SP']).toMatchObject({ damage: 0, attackParts: [], guard: 'mid', knockdown: 'none' });
  });
  it('硬性下限常量', () => {
    expect(LIMITS.counter).toEqual({ minRecovery: 20, maxWindow: 12 });
    expect(LIMITS.commandGrab).toEqual({ minStartup: 6, minRecovery: 30 });
    expect(LIMITS.teleport).toEqual({ minRecovery: 12, minOpponentOffset: 600, minSelfOffset: 300 });
  });
});
