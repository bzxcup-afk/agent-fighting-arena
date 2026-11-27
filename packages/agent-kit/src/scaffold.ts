import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { KitError } from './errors';
import type { Workspace } from './workspace';

export const TEMPLATE_DIR = resolve(import.meta.dirname, '../template');

export function scaffold(ws: Workspace, id: string, name: string): { id: string; dir: string; files: string[] } {
  const dir = ws.fighterDir(id);
  const nm = name.trim();
  if (!nm || [...nm].length > 32) throw new KitError('bad_input', '角色名不能为空，最多 32 个字符');
  if (existsSync(dir)) throw new KitError('bad_input', `角色 ${id} 已存在，不会覆盖`);
  mkdirSync(dir, { recursive: true });
  const files = readdirSync(TEMPLATE_DIR);
  for (const f of files) {
    const text = readFileSync(join(TEMPLATE_DIR, f), 'utf8').replaceAll('{{NAME}}', f.endsWith('.json') ? JSON.stringify(nm).slice(1, -1) : nm);
    writeFileSync(join(dir, f), text);
  }
  return { id, dir, files };
}
