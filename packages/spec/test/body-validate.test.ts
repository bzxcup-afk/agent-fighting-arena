// packages/spec/test/body-validate.test.ts
import { describe, it, expect } from 'vitest';
import { BAL_0, BAL_2, compileFighter, STANDARD_STATS, validateFighter } from '../src';
import { makeTestPack } from '../src/testing';

const withBody = (body: unknown) => { const p = makeTestPack(); return { moves: p.moves, frames: { ...p.frames, body } }; };
const BIG = { height: 1200, arm: 1000, leg: 1000, wings: false, tail: false };

describe('体型进校验', () => {
  it('bal-2 = bal-0 + 体型系数', () => {
    expect(BAL_2.version).toBe('bal-2');
    expect({ ...BAL_2, version: 'bal-0', cost: { ...BAL_2.cost, body: undefined } }).toEqual({ ...BAL_0, cost: { ...BAL_0.cost, body: undefined } });
    expect(BAL_2.cost.body).toEqual({ heightUp: -40, heightDown: 30, armUp: 0, armDown: -17, legUp: 13, legDown: 0 });
  });
  it('bal-0 不支持改体型：非标准旋钮报错；只带尾巴可以', () => {
    const r = validateFighter(withBody(BIG).moves, withBody(BIG).frames, BAL_0);
    expect(r.errors.map(e => e.path)).toContain('frames.json#body');
    const t = withBody({ ...BIG, height: 1000, tail: true });
    expect(validateFighter(t.moves, t.frames, BAL_0).ok).toBe(true);
  });
  it('bal-2：体型成本计入总成本', () => {
    const std = makeTestPack();
    const base = validateFighter(std.moves, std.frames, BAL_2);
    const big = validateFighter(withBody(BIG).moves, withBody(BIG).frames, BAL_2);
    expect(big.bodyCost).toBe(4 * -40); // 身高 1.2：每档返 40 点
    expect(big.total).toBe(base.total - 160);
    expect(base.bodyCost).toBe(0);
  });
  it('负的体型成本是返点：降低总成本，让超预算的招式重新合法；超预算提示说明返点', () => {
    const rebate = { ...BAL_2, cost: { ...BAL_2.cost, body: { heightUp: 0, heightDown: 0, armUp: 0, armDown: -40, legUp: 0, legDown: 0 } } };
    const std = makeTestPack();
    const base = validateFighter(std.moves, std.frames, rebate);
    const tight = { ...rebate, limits: { ...rebate.limits, budget: base.total - 60 } };
    expect(validateFighter(std.moves, std.frames, tight).ok).toBe(false);
    const SHORT = { height: 1000, arm: 850, leg: 1000, wings: false, tail: false };
    const r = validateFighter(withBody(SHORT).moves, withBody(SHORT).frames, tight);
    expect(r.bodyCost).toBe(-120);
    expect(r.total).toBe(base.total - 120);
    expect(r.ok).toBe(true);
    const over = validateFighter(withBody(SHORT).moves, withBody(SHORT).frames, { ...tight, limits: { ...tight.limits, budget: base.total - 200 } });
    expect(over.errors.find(e => e.path === 'budget')!.hint).toMatch(/体型返还 120 点/);
  });
  it('编译：带上体型与推出的属性；没有体型时是标准属性', () => {
    const std = makeTestPack();
    expect(compileFighter('a', std.moves, std.frames).stats).toEqual(STANDARD_STATS);
    const f = compileFighter('b', withBody(BIG).moves, withBody(BIG).frames, BAL_2);
    expect(f.body).toEqual(BIG);
    expect(f.stats!.pushHalf).toBe(300);
  });
});
