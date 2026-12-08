import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildFighter } from '@arena/bake';
import { ALLOWED_FILES, submissionHash, type Builder } from '@arena/agent-kit';

/** 冻结的锚点对手：每次循环赛都在场，让不同战役的分数可比 */
export interface Anchor {
  id: string;
  /** 来自哪次验收 / 试跑 */
  source: string;
  model: string;
  host: string;
  /** v2 报名哈希（源文件 + 完整 out/frames.json） */
  hash: string;
  /** 冻结时的平衡版本：锚点按它校验、原样出场（缺省 FROZEN_BALANCE，即 S2 的 bal-2） */
  balance?: string;
}

export const REPO_ROOT = resolve(import.meta.dirname, '../../..');
export const ANCHORS_DIR = join(REPO_ROOT, 'eval', 'anchors');

export function loadAnchors(dir = ANCHORS_DIR): Anchor[] {
  return JSON.parse(readFileSync(join(dir, 'anchors.json'), 'utf8')) as Anchor[];
}

/** 角色目录里参与报名哈希的源文件（与 arena_submit 相同：白名单里实际存在的文件） */
export function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile() && ALLOWED_FILES.includes(e.name)).map(e => e.name).sort();
}

/** 没有构建产物就构建；然后按 v2 哈希核对冻结记录，不一致就抛错 */
export async function ensureAnchorsBuilt(dir = ANCHORS_DIR, builder: Builder = buildFighter): Promise<{ id: string; dir: string }[]> {
  const out: { id: string; dir: string }[] = [];
  for (const a of loadAnchors(dir)) {
    const d = join(dir, a.id);
    if (!existsSync(join(d, 'out', 'frames.json'))) {
      const r = await builder(d);
      if (!r.ok) throw new Error(`锚点 ${a.id} 构建失败`);
    }
    const hash = submissionHash(sourceFiles(d), d, 2);
    if (hash !== a.hash) throw new Error(`锚点 ${a.id} 与冻结时不一致（记录 ${a.hash.slice(0, 12)}，现在 ${hash.slice(0, 12)}）`);
    out.push({ id: a.id, dir: d });
  }
  return out;
}
