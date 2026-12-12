import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { needsBuild } from './freshness';

const OUTPUTS = ['fighter.glb', 'frames.json', 'anim.json'] as const;
const OPTIONAL = ['brain.js', 'manifest.json', 'fx.json'] as const;

/** 把角色目录构建到 outDir；null 表示本机没有 Blender（不能重建） */
export type FighterBuilder = ((dir: string, outDir: string) => Promise<{ ok: boolean; errors: { path: string; allowed: string }[] }>) | null;

export interface PrepareFightersOptions {
  fightersRoot: string;
  pubDir: string;
  /** 这些目录比产物新时角色视为过期 */
  toolchain: readonly string[];
  builder: FighterBuilder;
  /** 强制全部重建；没有构建器时直接报错 */
  rebuild?: boolean;
  log?: (s: string) => void;
  warn?: (s: string) => void;
  error?: (s: string) => void;
}

export interface PrepareFightersResult {
  list: { id: string; files: string[] }[];
  /** 重建成功的角色 */
  built: string[];
  /** 过期但本机没有 Blender，沿用已有产物的角色 */
  stale: string[];
  /** 构建失败或没有产物的角色 */
  failed: string[];
  /** 构建失败但保留了上次产物、照常发布的角色（failed 的子集） */
  kept: string[];
}

const hasOutputs = (dir: string) => OUTPUTS.every(f => existsSync(join(dir, 'out', f)));

/**
 * 把 fighters/<id>/ 的产物发布到网页目录。先逐个决定发布哪些角色（必要时重建），最后才清空并重写网页目录，
 * 所以构建抛异常或本机没有 Blender 时，已有的角色不会被清掉。
 * 没有 Blender 时过期角色沿用上次的产物（打警告），没有产物的角色跳过。
 */
export async function prepareFighters(o: PrepareFightersOptions): Promise<PrepareFightersResult> {
  const log = o.log ?? console.log, warn = o.warn ?? console.warn, error = o.error ?? console.error;
  if (o.rebuild && !o.builder) {
    throw new Error('--rebuild 需要本机 Blender 4.5（设置 ARENA_BLENDER）。网页角色目录没有改动');
  }
  const ids = readdirSync(o.fightersRoot, { withFileTypes: true })
    .filter(d => d.isDirectory() && existsSync(join(o.fightersRoot, d.name, 'build.py')))
    .map(d => d.name)
    .sort();

  const res: PrepareFightersResult = { list: [], built: [], stale: [], failed: [], kept: [] };
  const publish: string[] = [];
  for (const id of ids) {
    const dir = join(o.fightersRoot, id);
    if (o.rebuild || needsBuild(dir, o.toolchain)) {
      if (!o.builder) {
        if (hasOutputs(dir)) {
          warn(`! ${id} 产物比工具链旧，本机没有 Blender，沿用上次的产物`);
          res.stale.push(id);
        } else {
          error(`✗ ${id} 没有产物，本机也没有 Blender 可以构建，已跳过`);
          res.failed.push(id);
          continue;
        }
      } else {
        log(`构建 ${id} …`);
        // 先构建到临时目录：buildFighter 开工就删产物，失败了不能把上次能用的产物也搭进去
        const tmp = join(dir, 'out.tmp');
        rmSync(tmp, { recursive: true, force: true });
        mkdirSync(tmp, { recursive: true });
        let problem: string | null = null;
        try {
          const r = await o.builder(dir, tmp);
          if (!r.ok) problem = '构建失败：\n' + r.errors.map(e => `  ${e.path}: ${e.allowed}`).join('\n');
          else if (!OUTPUTS.every(f => existsSync(join(tmp, f)))) problem = '构建报告成功但产物不全';
        } catch (e) {
          problem = `构建出错：${(e as Error).message}`;
        }
        if (problem) {
          rmSync(tmp, { recursive: true, force: true });
          res.failed.push(id);
          if (!hasOutputs(dir)) { error(`✗ ${id} ${problem}`); continue; }
          error(`✗ ${id} ${problem}\n  保留并发布上次的产物`);
          res.kept.push(id);
        } else {
          mkdirSync(join(dir, 'out'), { recursive: true });
          for (const f of readdirSync(tmp)) copyFileSync(join(tmp, f), join(dir, 'out', f));
          rmSync(tmp, { recursive: true, force: true });
          res.built.push(id);
        }
      }
    }
    publish.push(id);
  }

  rmSync(o.pubDir, { recursive: true, force: true });
  mkdirSync(o.pubDir, { recursive: true });
  for (const id of publish) {
    const dir = join(o.fightersRoot, id), dst = join(o.pubDir, id);
    mkdirSync(dst, { recursive: true });
    for (const f of OUTPUTS) copyFileSync(join(dir, 'out', f), join(dst, f));
    copyFileSync(join(dir, 'moves.json'), join(dst, 'moves.json'));
    const files = OPTIONAL.filter(f => existsSync(join(dir, f)));
    for (const f of files) copyFileSync(join(dir, f), join(dst, f));
    res.list.push({ id, files });
    log(`✓ ${id}${files.length ? `（${files.join('、')}）` : ''}`);
  }
  writeFileSync(join(o.pubDir, 'index.json'), JSON.stringify(res.list));
  return res;
}
