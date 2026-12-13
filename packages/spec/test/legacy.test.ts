import { describe, expect, it } from 'vitest';
import { BAL_5, BAL_6, correctLegacy, fighterCost, frameAdvantage, invulnRecoveryFloor } from '../src';
import { DUMMY_MOVES, makeTestFighter, type MoveSrc } from '../src/testing';
import type { CompiledFighter, MoveDef } from '../src/types';

const uppercut = (frames: number, extra: Partial<MoveDef> = {}, geo: Partial<MoveSrc['geo']> = {}): MoveSrc => ({
  def: { ...DUMMY_MOVES['2SP'].def, invuln: { kind: 'all', frames }, antiAir: { rise: 500 }, ...extra } as MoveDef,
  geo: { ...DUMMY_MOVES['2SP'].geo, ...geo },
});
const legacy = (src: MoveSrc, balance: string | null = 'bal-5', body?: CompiledFighter['body']): CompiledFighter => {
  const f = makeTestFighter('old', { '2SP': src }, BAL_5);
  const out: CompiledFighter = { ...f, ...(body ? { body } : {}) };
  if (balance === null) delete out.balance;
  else out.balance = balance;
  return out;
};

describe('correctLegacy', () => {
  it('bal-6 作品原样返回同一个对象', () => {
    const f = { ...makeTestFighter('new', {}, BAL_6), balance: 'bal-6' };
    const r = correctLegacy(f);
    expect(r.def).toBe(f);
    expect(r.report).toBeNull();
  });

  it('硬限制：V5 截无敌帧、R 补收招、V3 减防御硬直', () => {
    const f = legacy(uppercut(22, { damage: 200, blockstun: 50 }, { extraStartup: 14, extraRecovery: 0 }));
    const { def, report } = correctLegacy(f);
    const m = def.moves['2SP']!;
    const L = BAL_6.limits;
    expect(m.invuln!.frames).toBe(Math.min(f.moves['2SP']!.startup - L.specialInvuln!.startupMinus, L.specialInvuln!.max));
    expect(m.recovery).toBeGreaterThanOrEqual(invulnRecoveryFloor('2SP', m, m.lEff, BAL_6)!);
    expect(m.pad?.recovery).toBe(m.recovery - f.moves['2SP']!.recovery);
    expect(frameAdvantage(m.blockstun, m)).toBeLessThanOrEqual(L.invulnMaxBlockAdv!);
    expect(report!.changes.length).toBeGreaterThanOrEqual(3);
  });

  it('差额补缴：从伤害扣回，k 为千分整数，所有招式统一缩放', () => {
    const tall = { height: 1200, arm: 900, leg: 1000, wings: false, tail: false };
    const f = legacy(uppercut(6, {}, { extraStartup: 12, extraRecovery: 30 }), 'bal-5', tall);
    const { def, report } = correctLegacy(f);
    expect(report!.delta).toBeGreaterThan(0);
    expect(report!.due).toBe(Math.max(0, report!.delta - report!.slack));
    if (report!.due > 0) {
      expect(report!.damagePermille).toBeLessThan(1000);
      expect(def.moves['5L']!.damage).toBe(Math.floor(f.moves['5L']!.damage * report!.damagePermille / 1000));
      expect(fighterCost(f, BAL_6) - fighterCost(def, BAL_6)).toBeGreaterThanOrEqual(report!.due - report!.unpaid);
    }
    expect(def.body).toEqual(f.body);
  });

  it('差额为负不返点', () => {
    const f = legacy(uppercut(6, { damage: 80 }, { extraStartup: 12, extraRecovery: 40 }));
    const { def, report } = correctLegacy(f);
    if (report && report.delta <= 0) {
      expect(report.damagePermille).toBe(1000);
      expect(def.moves['5L']!.damage).toBe(f.moves['5L']!.damage);
    }
  });

  it('版本未知按 bal-2 算余量、按 bal-5 当参照，不会被当成 bal-6 跳过', () => {
    const f = legacy(uppercut(22, {}, { extraStartup: 14 }), null);
    const { report } = correctLegacy(f);
    expect(report).not.toBeNull();
    expect(report!.own).toBe('bal-2');
    expect(report!.ref).toBe('bal-5');
  });

  it('补不齐时 k 落在 [0, 1000]，报告未补齐的点数', () => {
    const f = legacy(uppercut(6, {}, { extraStartup: 12, extraRecovery: 30 }));
    const { report } = correctLegacy({ ...f, body: { height: 1200, arm: 900, leg: 1000, wings: false, tail: false } }, { ...BAL_6, cost: { ...BAL_6.cost, body: { heightUp: 400, heightDown: 0, armUp: 0, armDown: 0, legUp: 0, legDown: 0 } } });
    expect(report!.damagePermille).toBeGreaterThanOrEqual(0);
    expect(report!.damagePermille).toBeLessThanOrEqual(1000);
    expect(report!.unpaid).toBeGreaterThan(0);
  });
});
