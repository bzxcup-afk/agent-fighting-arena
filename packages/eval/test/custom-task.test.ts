import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { BASE_TASK, buildTask } from '../src/custom/task';

describe('buildTask', () => {
  const t = buildTask({ sections: [{ title: '', body: '先说一句' }, { title: '招式', body: '- 掌心雷\n- 上勾拳' }] }, '通用说明\n');
  it('三部分按顺序：通用说明、委托要求、自由发挥', () => {
    const a = t.indexOf('通用说明'), b = t.indexOf('## 委托人的要求（必须做到）'), c = t.indexOf('## 没写到的部分');
    expect(a).toBe(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });
  it('各节降一级成 ###，正文原样；无标题节直接放', () => {
    expect(t).toContain('先说一句\n\n### 招式\n\n- 掌心雷\n- 上勾拳');
  });
  it('收尾说明提到自由发挥与 DESIGN.md 里的取舍', () => {
    expect(t).toMatch(/自由发挥/);
    expect(t).toMatch(/DESIGN\.md/);
  });
  it('通用说明文件存在，不含正式赛季的说法', () => {
    const base = readFileSync(BASE_TASK, 'utf8');
    expect(base).not.toMatch(/正式赛季，每个参赛者/);
    expect(base).toMatch(/定制/);
  });
});
