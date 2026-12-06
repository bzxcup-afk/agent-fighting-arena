import { join } from 'node:path';
import { REPO_ROOT } from '../anchors';
import type { Order } from './order';

/** 定制角色的通用造角色说明（与赛季无关的部分） */
export const BASE_TASK = join(REPO_ROOT, 'eval', 'tasks', 'public', 'custom-base.md');

const TAIL = [
  '## 没写到的部分',
  '',
  '- 以上没写到的部分，包括外形细节、其余招式和 AI 打法，都由你自由发挥。',
  '- 要求和招式预算或规则冲突时，在规则内尽量贴近原意，并在 `DESIGN.md` 写明怎么取舍。',
].join('\n');

/** TASK.md = 通用说明 + 委托人的要求（需求单各节降一级）+ 自由发挥说明 */
export function buildTask(order: Pick<Order, 'sections'>, base: string): string {
  const req = order.sections.map(s => (s.title ? `### ${s.title}\n\n${s.body}` : s.body)).join('\n\n');
  return `${base.trim()}\n\n## 委托人的要求（必须做到）\n\n${req}\n\n${TAIL}\n`;
}
