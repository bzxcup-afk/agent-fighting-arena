import { describe, it, expect } from 'vitest';
import { ACTIVE_BALANCE, moveDefSchema } from '@arena/spec';
import { BLOCK_DOCS, blocksText } from '../src/block-examples';

const ALL = moveDefSchema.options.map(o => o.shape.block.value as string);

describe('机制积木文档', () => {
  it('覆盖 Schema 里的全部积木，一个不多一个不少', () => {
    expect(BLOCK_DOCS.map(b => b.block).sort()).toEqual([...ALL].sort());
  });
  it('每个示例都能通过 moveDefSchema', () => {
    for (const b of BLOCK_DOCS) {
      const r = moveDefSchema.safeParse(b.example);
      expect(r.success, `${b.block}: ${r.success ? '' : JSON.stringify(r.error.issues)}`).toBe(true);
      expect((b.example as { block: string }).block).toBe(b.block);
    }
  });
  it('积木专属字段名出现在说明和示例里，且与 Schema 一致', () => {
    for (const b of BLOCK_DOCS) {
      if (!b.key) continue;
      expect(b.fields, b.block).toContain(b.key);
      expect(b.example, b.block).toHaveProperty(b.key);
      const opt = moveDefSchema.options.find(o => o.shape.block.value === b.block)!;
      expect(Object.keys(opt.shape), b.block).toContain(b.key);
    }
  });
  it('文字里给出每个积木和公共打击字段', () => {
    const t = blocksText();
    for (const b of BLOCK_DOCS) expect(t).toContain(`### ${b.block}`);
    for (const f of ['attackParts', 'hitstun', 'blockstun', 'guard', 'knockdown', 'pushback', 'juggle']) expect(t).toContain(f);
  });
});

describe('积木文档的数字来自 Schema 与平衡限值（终审 I2、I3）', () => {
  const L = ACTIVE_BALANCE.limits;
  const t = blocksText();
  it('跨字段限制都写出来，且数值取自 ACTIVE_BALANCE.limits', () => {
    for (const s of [
      `|offset| ≥ ${L.teleport.minOpponentOffset}`, `≥ ${L.teleport.minSelfOffset}`, `≥ ${L.teleport.minRecovery}`,
      `≤ ${L.maxRushPerFrame} u`, `窗口 ≤ ${L.counter.maxWindow}`, `≥ ${L.counter.minRecovery}`,
      `≥ ${L.projectile.minStartup}`, `≥ ${L.projectile.minRecovery}`, `≥ ${L.invulnRecovery}`,
      `≥ ${L.commandGrab.minStartup}`, `≥ ${L.commandGrab.minRecovery}`,
      `${L.maxDamage.normal}`, `${L.maxDamage.special}`, `${L.maxDamage.super}`, `${L.budget}`,
      '前摇 + 2', '只有 anti_air',
    ]) expect(t, s).toContain(s);
  });
  it('字段取值范围取自 moveDefSchema', () => {
    const strike = moveDefSchema.options.find(o => o.shape.block.value === 'strike')!.shape as unknown as Record<string, { _def: { checks: { kind: string; value: number }[] } }>;
    const r = (k: string) => { const c = strike[k]!._def.checks; return `${c.find(x => x.kind === 'min')!.value}–${c.find(x => x.kind === 'max')!.value}`; };
    for (const k of ['hitstun', 'blockstun', 'pushback', 'juggle']) expect(t, k).toContain(`\`${k}\`：${r(k)}`);
  });
});
