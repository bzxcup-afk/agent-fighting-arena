import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../anchors';
import { ID_RE } from '../campaign-config';
import { TEMPLATE_ID } from './order';

export const ORDERS_DIR = join(REPO_ROOT, 'custom', 'orders');
const TEMPLATE = join(ORDERS_DIR, '_template.md');

/** 复制模板成 `<ordersDir>/<id>.md`，填好 id（以及给出的宿主、模型）；返回文件路径 */
export function newOrder(id: string, o: { host?: string; model?: string; ordersDir?: string } = {}): string {
  if (!ID_RE.test(id) || id === TEMPLATE_ID) throw new Error(`id 不合法：${id}（只能用小写字母、数字和 . @ _ -，且以字母或数字开头）`);
  const dir = o.ordersDir ?? ORDERS_DIR;
  const p = join(dir, `${id}.md`);
  if (existsSync(p)) throw new Error(`需求单已存在：${p}`);
  let text = readFileSync(TEMPLATE, 'utf8').replace(/^id: \S+/m, `id: ${id}`);
  if (o.host) text = text.replace(/^host: \S+/m, `host: ${o.host}`);
  if (o.model) text = text.replace(/^model: \S+/m, `model: ${o.model}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(p, text);
  return p;
}
