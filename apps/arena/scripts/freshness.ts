import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const OUTPUTS = ['fighter.glb', 'frames.json', 'anim.json'] as const;
const SKIP = new Set(['node_modules', '__pycache__', 'out', 'test']);

const mtime = (p: string) => (existsSync(p) ? statSync(p).mtimeMs : 0);

/** 目录里（递归）最新的文件修改时间；跳过依赖、缓存和测试目录 */
export function newestIn(dir: string): number {
  if (!existsSync(dir)) return 0;
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newestIn(p) : mtime(p));
  }
  return t;
}

/**
 * 是否需要重新构建角色：
 * - 上次构建报告缺失、损坏或不是 ok（构建失败时 frames.json 仍会写出，不能只看它）；
 * - 产物不全；
 * - 角色源文件或工具链（blender-kit、bake 等）比上次构建报告新。
 */
export function needsBuild(dir: string, toolchain: readonly string[]): boolean {
  const out = join(dir, 'out');
  const reportPath = join(out, 'report.json');
  try {
    if ((JSON.parse(readFileSync(reportPath, 'utf8')) as { ok?: unknown }).ok !== true) return true;
  } catch {
    return true;
  }
  if (OUTPUTS.some(f => !existsSync(join(out, f)))) return true;
  const built = mtime(reportPath);
  const src = Math.max(mtime(join(dir, 'build.py')), mtime(join(dir, 'moves.json')), ...toolchain.map(newestIn));
  return src > built;
}
