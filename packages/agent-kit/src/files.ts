import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KitError } from './errors';
import { ALLOWED_FILES } from './submit';
import type { Workspace } from './workspace';

export const READABLE_EXTRA = ['out/report.json'] as const;
const MAX_BYTES = 200_000;
const RUN_FILE = /^spar-\d{3}-[a-z0-9-]+\.json$/;

export function listFiles(ws: Workspace, id: string): { files: { name: string; bytes: number; modified: number }[] } {
  const dir = ws.fighterDir(id, { mustExist: true });
  const files: { name: string; bytes: number; modified: number }[] = [];
  for (const name of [...ALLOWED_FILES, ...READABLE_EXTRA]) {
    const p = join(dir, name);
    if (!existsSync(p)) continue;
    const st = statSync(p);
    if (st.isFile()) files.push({ name, bytes: st.size, modified: Math.round(st.mtimeMs) });
  }
  return { files };
}

export function readFile(ws: Workspace, a: { id?: string; path: string }): { path: string; content: string; truncated: boolean } {
  let full: string;
  if (a.id !== undefined) {
    const dir = ws.fighterDir(a.id, { mustExist: true });
    if (!ALLOWED_FILES.includes(a.path) && !(READABLE_EXTRA as readonly string[]).includes(a.path)) {
      throw new KitError('bad_input', `不允许读取 "${a.path}"；只允许：${[...ALLOWED_FILES, ...READABLE_EXTRA].join('、')}`);
    }
    full = join(dir, a.path);
  } else {
    if (!RUN_FILE.test(a.path)) {
      throw new KitError('bad_input', `不传 id 时只能读取 runs/ 下的对练记录（spar-NNN-<对手>.json），收到 "${a.path}"`);
    }
    full = join(ws.root, 'runs', a.path);
  }
  if (!existsSync(full)) throw new KitError('not_found', `文件不存在：${a.path}`);
  const raw = readFileSync(full, 'utf8');
  const truncated = raw.length > MAX_BYTES;
  return { path: a.path, content: truncated ? raw.slice(0, MAX_BYTES) : raw, truncated };
}

/** AI 题（只写 AI）里能写的文件 */
export const AI_WRITABLE = ['brain.js', 'manifest.json', 'DESIGN.md'];

export function writeFile(ws: Workspace, a: { id: string; path: string; content: string }): { path: string; bytes: number } {
  const dir = ws.fighterDir(a.id, { mustExist: true });
  if (ws.state().task?.kind === 'ai' && !AI_WRITABLE.includes(a.path)) {
    throw new KitError('bad_input', `本题只写 AI：只能写 ${AI_WRITABLE.join('、')}；角色的招式、外形和构建产物是公共的，不能改`);
  }
  if (!ALLOWED_FILES.includes(a.path)) {
    throw new KitError('bad_input', `不允许写入 "${a.path}"；只允许角色根目录白名单文件：${ALLOWED_FILES.join('、')}`);
  }
  const bytes = Buffer.byteLength(a.content, 'utf8');
  if (bytes > MAX_BYTES) {
    throw new KitError('bad_input', `文件 "${a.path}" 过大（${bytes} 字节），单文件上限 ${MAX_BYTES} 字节`);
  }
  writeFileSync(join(dir, a.path), a.content, 'utf8');
  return { path: a.path, bytes };
}
