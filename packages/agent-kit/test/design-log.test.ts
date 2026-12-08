import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { designLogWarning } from '../src/design-log';

const dir = (design?: string) => {
  const d = mkdtempSync(join(tmpdir(), 'design-log-'));
  if (design !== undefined) writeFileSync(join(d, 'DESIGN.md'), design);
  return d;
};

describe('设计与修改记录检查（D1）', () => {
  it('缺 DESIGN.md、缺这一节、这一节只有注释或为空：给提醒', () => {
    expect(designLogWarning(dir())).toMatch(/设计与修改记录/);
    expect(designLogWarning(dir('# 甲\n\n## 设计意图\n快攻'))).toMatch(/设计与修改记录/);
    expect(designLogWarning(dir('# 甲\n\n## 设计与修改记录\n\n<!-- 按时间顺序记 -->\n'))).toMatch(/设计与修改记录/);
    expect(designLogWarning(dir('# 甲\n\n## 设计与修改记录\n\n## 附录\n内容'))).toMatch(/设计与修改记录/);
  });
  it('这一节有内容（含 Windows 换行、### 小标题）：不提醒', () => {
    expect(designLogWarning(dir('# 甲\n\n## 设计与修改记录\n\n- 第 2 版：5SP 伤害 140→220，对练 0:2 后加强\n'))).toBeNull();
    expect(designLogWarning(dir('# 甲\r\n\r\n## 设计与修改记录\r\n### 第 1 版\r\n初版\r\n'))).toBeNull();
  });
});
