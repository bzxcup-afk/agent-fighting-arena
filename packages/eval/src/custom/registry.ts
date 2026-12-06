import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Usage } from '@arena/agent-kit';
import { loadPack } from '@arena/harness';
import { REPO_ROOT } from '../anchors';

/** 定制作品根目录：custom/<id>/ 是作品（不进 git），custom/orders/ 是需求单 */
export const CUSTOM_DIR = join(REPO_ROOT, 'custom');

/** custom/<id>/custom.json：定制作品的溯源记录 */
export interface CustomMeta {
  kind: 'custom'; id: string; name: string; fighterId: string; host: string; model: string; effort?: string;
  orderHash: string; packHash: string; submissionHash: string;
  engine: { commit: string; dirty: boolean } | null; imageId: string | null; manual: boolean;
  usage: Usage | null; wallMs: number; finishedAt: string;
}

/** 已有的定制作品（只收有 custom.json 的子目录）；根目录不存在返回空 */
export function listCustom(root = CUSTOM_DIR): { id: string; dir: string; meta: CustomMeta }[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter(d => d.isDirectory() && existsSync(join(root, d.name, 'custom.json')))
    .map(d => ({ id: d.name, dir: join(root, d.name), meta: JSON.parse(readFileSync(join(root, d.name, 'custom.json'), 'utf8')) as CustomMeta }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** 正式流程（锚点、参赛作品、练习池）里出现定制作品就抛错：目录有 custom.json，或帧表哈希与某件定制作品相同 */
export function assertNotCustom(dirs: { label: string; dir: string }[], root = CUSTOM_DIR): void {
  const byPack = new Map(listCustom(root).map(c => [c.meta.packHash, c.id]));
  for (const { label, dir } of dirs) {
    if (existsSync(join(dir, 'custom.json'))) throw new Error(`${label} 是定制作品（目录里有 custom.json）：定制角色不参加正式赛`);
    if (!byPack.size) continue;
    const hit = byPack.get(loadPack(dir).packHash);
    if (hit) throw new Error(`${label} 与定制作品 ${hit} 是同一个角色（帧表哈希相同）：定制角色不参加正式赛`);
  }
}
