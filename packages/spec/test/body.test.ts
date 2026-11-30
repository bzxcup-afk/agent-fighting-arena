// packages/spec/test/body.test.ts
import { describe, it, expect } from 'vitest';
import { bodyCost, bodyFileSchema, bodyStats, isStandardBody, isStandardShape, STANDARD_BODY, STANDARD_STATS, toBody, validateManifest } from '../src';

describe('体型', () => {
  it('缺省是标准体型；小数换成千分整数（容忍浮点误差）', () => {
    expect(toBody(undefined)).toEqual(STANDARD_BODY);
    expect(toBody({ height: 1.15, arm: 0.85, leg: 1.1, tail: true })).toEqual({ height: 1150, arm: 850, leg: 1100, wings: false, tail: true });
  });
  it('标准体型推出的属性等于 rules-0.3 的常数', () => {
    expect(STANDARD_STATS).toEqual({
      hurt: { stand: { w: 600, h: 1700 }, crouch: { w: 600, h: 1100 }, air: { w: 600, h: 1400 } },
      pushHalf: 250, walkF: 40, walkB: 32, dashF: 1500, dashB: 1200, throwRange: 900,
    });
    expect(bodyStats(STANDARD_BODY)).toEqual(STANDARD_STATS);
  });
  it('大个子：框大、走得慢、投得远；长腿稍快', () => {
    const big = bodyStats(toBody({ height: 1.2 }));
    expect(big.hurt.stand).toEqual({ w: 720, h: 2040 });
    expect(big.pushHalf).toBe(300);
    expect(big.walkF).toBe(33); // 速度系数 1000×1000÷1200 = 833
    expect(big.throwRange).toBe(1080);
    const legs = bodyStats(toBody({ leg: 1.15 }));
    expect(legs.walkF).toBe(43); // 速度系数 1000+75 = 1075
    expect(legs.hurt.stand.h).toBe(1819); // 头顶 1800+127=1927，比例 1070
  });
  it('蹲下、空中受击框只随身高缩放，不随腿长变化（腿是折叠的）', () => {
    const legs = bodyStats(toBody({ leg: 1.15 }));
    expect(legs.hurt.crouch).toEqual({ w: 600, h: 1100 });
    expect(legs.hurt.air).toEqual({ w: 600, h: 1400 });
    const short = bodyStats(toBody({ leg: 0.85 }));
    expect(short.hurt.crouch.h).toBe(1100);
    const big = bodyStats(toBody({ height: 1.2, leg: 1.15 }));
    expect(big.hurt.crouch).toEqual({ w: 720, h: 1320 });
    expect(big.hurt.air).toEqual({ w: 720, h: 1680 });
  });
  it('体型成本可以为负：变弱的方向返点', () => {
    const c = { heightUp: 8, heightDown: 0, armUp: -4, armDown: -5, legUp: 3, legDown: 0 };
    expect(bodyCost(toBody({ arm: 0.85 }), c)).toBe(-15);
    expect(bodyCost(toBody({ height: 1.1, arm: 1.1 }), c)).toBe(2 * 8 + 2 * -4);
  });
  it('短腿：负数整除向零截断', () => {
    const s = bodyStats(toBody({ leg: 0.85 }));
    expect(s.hurt.stand.h).toBe(1579); // 头顶 1800−127=1673，比例 929
    expect(s.walkF).toBe(37); // 速度系数 925
  });
  it('体型成本：每档 × 系数，变大变小分开计', () => {
    const c = { heightUp: 8, heightDown: 6, armUp: 5, armDown: 2, legUp: 4, legDown: 3 };
    expect(bodyCost(STANDARD_BODY, c)).toBe(0);
    expect(bodyCost(toBody({ height: 1.2, arm: 0.9, leg: 1.05, wings: true }), c)).toBe(4 * 8 + 2 * 2 + 1 * 4);
  });
  it('isStandardBody 看翅膀尾巴，isStandardShape 只看旋钮', () => {
    const t = toBody({ tail: true });
    expect(isStandardShape(t)).toBe(true);
    expect(isStandardBody(t)).toBe(false);
  });
  it('manifest：越界、不在步长上、未知字段都报错', () => {
    const base = { specVersion: '0.3', name: 'x' };
    expect(validateManifest({ ...base, body: { height: 1.2, arm: 1, leg: 0.85, wings: true, tail: false } }).ok).toBe(true);
    for (const body of [{ height: 1.25 }, { arm: 0.8 }, { arm: 0.85 }, { leg: 1.149 }, { height: 1.12 }, { size: 1 }]) {
      const r = validateManifest({ ...base, body });
      expect(r.ok, JSON.stringify(body)).toBe(false);
      expect(r.errors[0]!.path).toMatch(/^manifest\.json#body/);
    }
  });
  it('乘积限制：身高×手臂、身高×腿都要在 0.85–1.20（排除"又矮又短臂""又高又长臂"这类极端组合）', () => {
    const base = { specVersion: '0.3', name: 'x' };
    for (const body of [{ height: 0.85 }, { height: 1.2 }, { arm: 0.9 }, { arm: 1.15 }, { height: 0.85, arm: 1.15, leg: 1.15 }, { height: 1.2, arm: 0.9, leg: 0.85 }]) {
      expect(validateManifest({ ...base, body }).ok, JSON.stringify(body)).toBe(true);
    }
    for (const body of [{ height: 0.85, arm: 0.95 }, { height: 1.2, arm: 1.05 }, { height: 0.85, leg: 0.85 }, { height: 1.15, leg: 1.1 }]) {
      const r = validateManifest({ ...base, body });
      expect(r.ok, JSON.stringify(body)).toBe(false);
      expect(r.errors[0]!.path).toBe('manifest.json#body');
      expect(r.errors[0]!.allowed).toMatch(/身高 × (手臂|腿长).*0\.85–1\.2/);
    }
    expect(bodyFileSchema.safeParse({ height: 1200, arm: 1150, leg: 1000, wings: false, tail: false }).success).toBe(false);
    expect(bodyFileSchema.safeParse({ height: 1200, arm: 1000, leg: 1000, wings: false, tail: false }).success).toBe(true);
  });
});
