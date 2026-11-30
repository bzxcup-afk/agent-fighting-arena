// packages/balance/test/body.test.ts
import { describe, it, expect } from 'vitest';
import { BAL_2, bodyFileSchema, slotClass, STANDARD_BODY, toBody, type Slot } from '@arena/spec';
import { BODY_CASES, fillToBudget, planBodyJobs, scaleGenome } from '../src/body';
import { evaluate, randomGenome } from '../src/genome';

describe('体型标定', () => {
  it('16 种体型：6 个单旋钮极端（验收 45%–55%）+ 10 个允许区域内的角（验收 40%–60%），全部合法', () => {
    expect(BODY_CASES).toHaveLength(16);
    expect(BODY_CASES.filter(c => c.kind === 'single')).toHaveLength(6);
    expect(BODY_CASES.filter(c => c.kind === 'corner')).toHaveLength(10);
    const ids = BODY_CASES.map(c => c.id);
    expect(new Set(ids).size).toBe(16);
    for (const id of ['h850-a1150-l1150', 'h850-a1000-l1150', 'h1000-a900-l1150', 'h1200-a900-l850', 'h1200-a1000-l850']) expect(ids).toContain(id);
    for (const id of ['h850-a850-l850', 'h1200-a1150-l1150', 'h1000-a850-l1000', 'h1000-a850-l1150']) expect(ids).not.toContain(id);
    for (const c of BODY_CASES) expect(bodyFileSchema.safeParse(c.body).success, c.id).toBe(true);
    expect(BODY_CASES.find(c => c.kind === 'single')!.band).toEqual([0.45, 0.55]);
    expect(BODY_CASES.find(c => c.kind === 'corner')!.band).toEqual([0.4, 0.6]);
  });
  it('对局种子只由（基因、体型）决定：加减别的体型不改变这一档的对局', () => {
    const A = BODY_CASES[2]!, B = BODY_CASES[9]!;
    const base = { bal: BAL_2, count: 3, seed: 7, startXs: [1500, 2500], repeats: 1 };
    const pick = (r: ReturnType<typeof planBodyJobs>) => r.jobs.filter(j => j.p1.key.endsWith(A.id) || j.p2.key.endsWith(A.id)).map(j => `${j.p1.key}|${j.p2.key}|${j.startX}|${j.seed}`);
    const only = pick(planBodyJobs({ ...base, cases: [A] }));
    expect(only.length).toBeGreaterThan(0);
    expect(pick(planBodyJobs({ ...base, cases: [B, A] }))).toEqual(only);
  });
  it('标准体型不改几何；身高 1.2、手 1.15：高位招的 reach 乘 1.38', () => {
    const g = randomGenome(7, BAL_2);
    expect(scaleGenome(g, STANDARD_BODY)).toEqual(g);
    const s = scaleGenome(g, toBody({ height: 1.2, arm: 1.15 }));
    const hi = Object.keys(g).find(k => g[k as keyof typeof g]!.geo.y >= 600) as keyof typeof g;
    expect(s[hi]!.geo.reach).toBe(Math.trunc(g[hi]!.geo.reach * 1380 / 1000));
  });
  it('长腿把上身抬高：高位招的高度先加抬升量再乘身高；低位招按腿长再乘身高', () => {
    const g = randomGenome(7, BAL_2);
    const s = scaleGenome(g, toBody({ height: 1.2, leg: 1.15 }));
    for (const k of Object.keys(g) as (keyof typeof g)[]) {
      const y = g[k]!.geo.y;
      const want = y >= 600 ? Math.trunc((y + 127) * 1200 / 1000) : Math.trunc(Math.trunc(y * 1150 / 1000) * 1200 / 1000);
      expect(s[k]!.geo.y, String(k)).toBe(want);
    }
  });
  it('压满预算：先放大伤害，伤害到顶后再放大硬直（帧优势）；返点的孪生能多拿伤害或硬直', () => {
    const rebate = { ...BAL_2, cost: { ...BAL_2.cost, body: { heightUp: 0, heightDown: 0, armUp: 0, armDown: -30, legUp: 0, legDown: 0 } } };
    const SHORT = toBody({ arm: 0.9 });
    const dmg = (g: ReturnType<typeof randomGenome>) => Object.values(g).reduce((a, s) => a + s!.def.damage + s!.def.hitstun + s!.def.blockstun, 0);
    let tested = 0;
    for (let i = 0; i < 8; i++) {
      const g = randomGenome(100 + i, rebate);
      const std = fillToBudget(g, rebate, STANDARD_BODY);
      if (!std) continue; // 与伤害无关的校验错误（标定时同样跳过）
      tested++;
      const r = evaluate(std, rebate).report;
      expect(r.ok, `基因 ${i}`).toBe(true);
      // 要么用到预算的 97% 以上，要么伤害和硬直都已到上限（再多点数也花不出去）
      const capped = Object.entries(std).every(([s, m]) => (m!.def.damage === 0 || m!.def.damage === rebate.limits.maxDamage[slotClass(s as Slot)])
        && (m!.def.hitstun <= 1 || m!.def.hitstun === 60) && (m!.def.blockstun <= 1 || m!.def.blockstun === 40));
      expect(capped || r.total > rebate.limits.budget * 0.97, `基因 ${i}：${r.total}`).toBe(true);
      const short = fillToBudget(scaleGenome(g, SHORT), rebate, SHORT)!;
      expect(evaluate(short, rebate, SHORT).report.ok).toBe(true);
      if (!capped) expect(dmg(short), `基因 ${i}`).toBeGreaterThan(dmg(std));
    }
    expect(tested).toBeGreaterThanOrEqual(3);
  });
});
