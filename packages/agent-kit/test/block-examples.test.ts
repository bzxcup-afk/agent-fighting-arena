import { describe, it, expect } from 'vitest';
import { moveDefSchema } from '@arena/spec';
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
