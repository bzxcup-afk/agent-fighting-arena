import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** S3 起要求写在 DESIGN.md 末尾的一节（D1，docs/specs/2026-12-05-s3-design-log-idea.md） */
export const DESIGN_LOG_HEADING = '## 设计与修改记录';

/**
 * DESIGN.md 里有没有写「设计与修改记录」：缺文件、缺这一节、或这一节下面没有内容时返回提醒，否则返回 null。
 * 只给 warning，不判失败。
 */
export function designLogWarning(dir: string): string | null {
  const file = join(dir, 'DESIGN.md');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(l => /^##\s*设计与修改记录\s*$/.test(l.trim()));
  if (at >= 0) {
    const body = lines.slice(at + 1);
    const end = body.findIndex(l => /^#{1,2}\s/.test(l));
    if ((end >= 0 ? body.slice(0, end) : body).some(l => l.trim() && !/^<!--.*-->$/.test(l.trim()))) return null;
  }
  return `DESIGN.md 末尾还没有写「${DESIGN_LOG_HEADING.slice(3)}」：按时间顺序记下每次较大的改动（改了什么、为什么改、放弃了什么方案、改完的效果），最后总结核心思路和自认的弱点`;
}
