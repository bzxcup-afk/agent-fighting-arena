import { describe, expect, it } from 'vitest';
import { ACTIVE_BALANCE, BAL_4, BAL_5, BALANCE_VERSION, minFrames, moveCost, projectileBase } from '../src/balance';
import { capProjectileSpeed } from '../src/pad';
import { bakeFor, DUMMY_MOVES, makeTestFighter, makeTestPack } from '../src/testing';
import type { MoveDef } from '../src/types';
import { validateFighter } from '../src/validate';

const pr = DUMMY_MOVES['5SP'];
if (pr.def.block !== 'projectile') throw new Error('测试角色缺少飞行道具');
const def = pr.def;
const baked = bakeFor('5SP', def, pr.geo, BAL_5);
const withSpeed = (speed: number): MoveDef => ({ ...def, projectile: { ...def.projectile, speed } } as MoveDef);

describe('bal-5', () => {
  it('版本号为 bal-5', () => {
    expect(BAL_5.version).toBe('bal-5');
    expect(BAL_5.version).not.toBe(BALANCE_VERSION);
    expect(ACTIVE_BALANCE).not.toBe(BAL_5);
  });

  it('弹速超过 60 的部分每 1 u/帧多收 1.5 点', () => {
    // 60 → 80：原有的 0.2 点/1 照收（16 − 12 = 4），另加 20 × 1.5 = 30
    expect(moveCost('5SP', withSpeed(80), baked, BAL_5) - moveCost('5SP', withSpeed(60), baked, BAL_5)).toBe(34);
  });

  it('飞行道具最小前摇比 bal-4 多 4 帧，收招下限不变；基准仍是 +4 / +18', () => {
    const m4 = minFrames('5SP', def, baked.lEff, BAL_4);
    const m5 = minFrames('5SP', def, baked.lEff, BAL_5);
    expect(m5.startup - m4.startup).toBe(4);
    expect(m5.recovery).toBe(m4.recovery);
    expect(projectileBase('5SP', def, baked, BAL_5)).toEqual({ startup: m5.startup + 4, recovery: m5.recovery + 18 });
  });

  it('买回：前摇每帧 8 点，收招每帧 6 点；全部买满 4 × 8 + 18 × 6 = 140 点', () => {
    const b = projectileBase('5SP', def, baked, BAL_5)!;
    const at = (s: number, r: number) => moveCost('5SP', def, { ...baked, startup: s, recovery: r }, BAL_5);
    const base = at(b.startup, b.recovery);
    expect(at(b.startup - 1, b.recovery) - base).toBe(8);
    expect(at(b.startup, b.recovery - 1) - base).toBe(6);
    // 前摇短于 15 帧另有 startupW 收费；测试角色的最小前摇不低于 15 帧时，差值只来自买回
    const mn = minFrames('5SP', def, baked.lEff, BAL_5);
    if (mn.startup >= 15) expect(at(mn.startup, mn.recovery) - base).toBe(140);
  });

  it('弹速上限 80：超过报错，bal-4 不限', () => {
    const pack = makeTestPack({}, BAL_5);
    const mv = pack.moves as { moves: Record<string, { projectile: { speed: number } }> };
    mv.moves['5SP']!.projectile.speed = 81;
    expect(validateFighter(pack.moves, pack.frames, BAL_5).errors.some(e => e.path.includes('projectile.speed'))).toBe(true);
    expect(validateFighter(pack.moves, pack.frames, BAL_4).errors.some(e => e.path.includes('projectile.speed'))).toBe(false);
  });

  it('capProjectileSpeed：压到上限，寿命按原射程拉长；不超的原样返回', () => {
    const f = makeTestFighter('f', {}, BAL_4);
    const m = f.moves['5SP']!;
    if (m.block !== 'projectile') throw new Error('x');
    const fast = { ...f, moves: { ...f.moves, '5SP': { ...m, projectile: { ...m.projectile, speed: 150, lifetime: 67 } } } };
    const c = capProjectileSpeed(fast, 100).moves['5SP']!;
    if (c.block !== 'projectile') throw new Error('x');
    expect(c.projectile.speed).toBe(100);
    expect(c.projectile.lifetime).toBe(101);
    const slow = { ...f, moves: { ...f.moves, '5SP': { ...m, projectile: { ...m.projectile, speed: 80 } } } };
    expect(capProjectileSpeed(slow, 100)).toBe(slow);
  });
});
