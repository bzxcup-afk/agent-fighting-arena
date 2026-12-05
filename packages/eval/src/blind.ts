import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Board, BoardWork, VersionEntry } from './publish';

/** 盲评用的作品别名：由作品哈希派生，页面上看不出是谁的作品；出分时按同一规则反查 */
export const blindAlias = (hash: string) => createHash('sha256').update(`blind:${hash}`).digest('hex').slice(0, 12);

export interface BlindEntry { id: string; files: string[]; base: string }
export interface BlindPick { alias: string; work: BoardWork }

/** 只拷渲染需要的文件：不拷 manifest（名字、作者）、DESIGN.md、brain.js */
const BLIND_FILES = ['fighter.glb', 'frames.json', 'anim.json', 'moves.json'];
const BLIND_OPTIONAL = ['fx.json'];
const readJson = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

/** 参加盲评的作品：有作品哈希、没用默认人偶（spec D9）。别名重复时报错 */
export function blindWorks(board: Board): { picked: BlindPick[]; excluded: { key: string; reason: string }[] } {
  const picked: BlindPick[] = [];
  const excluded: { key: string; reason: string }[] = [];
  for (const w of board.works) {
    if (w.kind === 'anchor') { excluded.push({ key: w.key, reason: '赛季锚点，只评正式参赛作品' }); continue; }
    if (!w.hash) { excluded.push({ key: w.key, reason: '没有作品哈希' }); continue; }
    if (w.defaultBody === true) { excluded.push({ key: w.key, reason: '使用默认人偶（不进美术榜，spec D9）' }); continue; }
    picked.push({ alias: blindAlias(w.hash), work: w });
  }
  const seen = new Set<string>();
  for (const p of picked) {
    if (seen.has(p.alias)) throw new Error(`盲评别名重复（${p.alias}）：有两件作品的哈希相同`);
    seen.add(p.alias);
  }
  return { picked, excluded };
}

/** 读战役最新发布的版本 */
export function latestBoard(publicDir: string, name: string): { v: number; dir: string; board: Board } {
  const root = join(publicDir, 'campaigns', name);
  const vf = join(root, 'versions.json');
  if (!existsSync(vf)) throw new Error(`战役 ${name} 还没有发布：先运行 pnpm eval publish eval/campaigns/${name}.json`);
  const v = Math.max(...readJson<VersionEntry[]>(vf).map(e => e.v));
  const dir = join(root, `v${v}`);
  return { v, dir, board: readJson<Board>(join(dir, 'board.json')) };
}

/**
 * 把临时目录改名到位。Windows 上开发服务器（Vite）监视着 public/，刚写好的目录常被占用，改名报 EPERM / EBUSY / EACCES；
 * 这时退回复制一份（调用方的 finally 会删掉临时目录）
 */
export function moveDir(from: string, to: string, rename: typeof renameSync = renameSync): void {
  try {
    rename(from, to);
  } catch (e) {
    if (!['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e;
    cpSync(from, to, { recursive: true });
  }
}

/** 从最新发布的版本生成盲评集 public/campaigns/<名>/blind/（整体替换；先写临时目录再改名） */
export function prepareBlind(publicDir: string, name: string): { v: number; entries: BlindEntry[]; excluded: { key: string; reason: string }[] } {
  const { v, dir, board } = latestBoard(publicDir, name);
  const { picked, excluded } = blindWorks(board);
  const root = join(publicDir, 'campaigns', name);
  const tmp = join(root, `.tmp-blind-${process.pid}-${randomUUID().slice(0, 8)}`);
  const entries: BlindEntry[] = [];
  try {
    for (const p of picked) {
      const src = join(dir, 'fighters', p.work.entryId);
      const dst = join(tmp, p.alias);
      mkdirSync(dst, { recursive: true });
      for (const f of BLIND_FILES) copyFileSync(join(src, f), join(dst, f));
      const files = BLIND_OPTIONAL.filter(f => existsSync(join(src, f)));
      for (const f of files) copyFileSync(join(src, f), join(dst, f));
      entries.push({ id: p.alias, files, base: `/campaigns/${name}/blind/${p.alias}/` });
    }
    entries.sort((a, b) => a.id.localeCompare(b.id));
    mkdirSync(tmp, { recursive: true });
    writeFileSync(join(tmp, 'index.json'), JSON.stringify(entries));
    rmSync(join(root, 'blind'), { recursive: true, force: true });
    moveDir(tmp, join(root, 'blind'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return { v, entries, excluded };
}
