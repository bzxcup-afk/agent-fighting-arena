import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TOOLS } from '../src/tools';
import { SPEC_SECTIONS } from '../src/spec-sections';
import { DEFAULT_LIMITS } from '../src/workspace';
import { ALLOWED_FILES } from '../src/submit';

const skill = readFileSync(resolve(import.meta.dirname, '../SKILL.md'), 'utf8');

describe('SKILL.md 与实现一致', () => {
  it('提到每一个工具', () => { for (const t of TOOLS) expect(skill, t.name).toContain(t.name); });
  it('提到每一个规范分节', () => { for (const s of SPEC_SECTIONS) expect(skill, s.id).toContain(`\`${s.id}\``); });
  it('外形制作入口说明衣物积木和近景', () => {
    expect(skill).toContain('`looks`');
    expect(skill).toContain('`kit.add_sleeve`');
    expect(skill).toContain('`kit.add_skirt`');
  });
  it('写明限额初值', () => {
    expect(skill).toContain(`${DEFAULT_LIMITS.spar} 场`);
    expect(skill).toContain(`${DEFAULT_LIMITS.preview} 次`);
    expect(skill).toContain(`${DEFAULT_LIMITS.build} 次`);
    expect(skill).toContain('3 小时');
  });
  it('写明允许的文件', () => { for (const f of ALLOWED_FILES) expect(skill, f).toContain(f); });
});
