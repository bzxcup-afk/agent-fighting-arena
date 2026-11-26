import { describe, it, expect } from 'vitest';
import { BAL_0, ALL_SLOTS } from '@arena/spec';
import { attribute, evaluate, fighterOf, fitBudget, packOf, randomGenome } from '../src/genome';
import { normals, projectile, cgrab, rush, strike } from '../src/templates';

describe('合成角色', () => {
  it('普通技模板通过校验', () => {
    expect(evaluate(normals(), BAL_0).report.errors).toEqual([]);
  });
  it('帧数正好卡在最小帧数上', () => {
    const { frames, report } = evaluate(normals(), BAL_0);
    for (const s of ['5L', '5H', '2L', 'j.H'] as const) expect(frames.moves[s]!.startup).toBe(report.minFrames[s]!.startup);
  });
  it('超预算时逐步压低最贵招式的伤害，直到合法', () => {
    const fat = { ...normals({ dmg: 75 }), '5SP': projectile({ speed: 150, damage: 200, lifetime: 120 }), '6SP': rush({ distance: 2000, damage: 170 }), '2SP': cgrab({ range: 1200, damage: 220 }), super: strike({ damage: 300, reach: 1000 }) };
    expect(evaluate(fat, BAL_0).report.ok).toBe(false);
    const fit = fitBudget(fat, BAL_0)!;
    expect(fit).not.toBeNull();
    const r = evaluate(fit, BAL_0).report;
    expect(r.ok).toBe(true);
    expect(r.total).toBeLessThanOrEqual(1000);
  });
  it('100 个随机种子：拟合后至少 90 个合法，且合法的都在预算内', () => {
    let ok = 0;
    for (let i = 0; i < 100; i++) {
      const g = fitBudget(randomGenome(i, BAL_0), BAL_0);
      if (!g) continue;
      const r = evaluate(g, BAL_0).report;
      expect(r.ok, `种子 ${i}`).toBe(true);
      ok++;
    }
    expect(ok).toBeGreaterThanOrEqual(90);
  });
  it('随机角色是确定的', () => {
    expect(packOf(randomGenome(7, BAL_0), BAL_0)).toEqual(packOf(randomGenome(7, BAL_0), BAL_0));
  });
  it('编译成可上场的角色', () => {
    const f = fighterOf('c1', normals(), BAL_0);
    expect(f.id).toBe('c1');
    expect(Object.keys(f.moves).every(s => ALL_SLOTS.includes(s as never))).toBe(true);
  });
  it('归因：最贵的必杀积木决定旋钮组', () => {
    expect(attribute({ ...normals(), '5SP': projectile({ speed: 150 }) }, BAL_0)).toBe('projectile');
    expect(attribute({ ...normals(), '2SP': cgrab({ range: 1200, damage: 200 }) }, BAL_0)).toBe('grab');
    expect(attribute(normals({ reach: 1500 }), BAL_0)).toBe('reach');
  });
});
