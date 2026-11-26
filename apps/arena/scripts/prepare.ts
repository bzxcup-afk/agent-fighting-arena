import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildFighter } from '@arena/bake';

const ROOT = resolve(import.meta.dirname, '../../..');
const FIGHTERS = join(ROOT, 'fighters');
const PUB = resolve(import.meta.dirname, '../public/fighters');
const rebuild = process.argv.includes('--rebuild');

const mtime = (p: string) => (existsSync(p) ? statSync(p).mtimeMs : 0);
/** 源文件（build.py、moves.json）比上次产物新，或产物不全时需要重建 */
function stale(dir: string): boolean {
  const out = join(dir, 'out');
  const built = mtime(join(out, 'frames.json'));
  if (!built || !existsSync(join(out, 'fighter.glb'))) return true;
  return Math.max(mtime(join(dir, 'build.py')), mtime(join(dir, 'moves.json'))) > built;
}

const ids = readdirSync(FIGHTERS, { withFileTypes: true })
  .filter(d => d.isDirectory() && existsSync(join(FIGHTERS, d.name, 'build.py')))
  .map(d => d.name)
  .sort();

rmSync(PUB, { recursive: true, force: true });
mkdirSync(PUB, { recursive: true });
const ok: string[] = [];
for (const id of ids) {
  const dir = join(FIGHTERS, id);
  if (rebuild || stale(dir)) {
    console.log(`构建 ${id} …`);
    const r = await buildFighter(dir);
    if (!r.ok) {
      console.error(`✗ ${id} 构建失败：\n` + r.errors.map(e => `  ${e.path}: ${e.allowed}`).join('\n'));
      process.exitCode = 1;
      continue;
    }
  }
  const dst = join(PUB, id);
  mkdirSync(dst, { recursive: true });
  for (const f of ['fighter.glb', 'frames.json', 'anim.json']) copyFileSync(join(dir, 'out', f), join(dst, f));
  copyFileSync(join(dir, 'moves.json'), join(dst, 'moves.json'));
  ok.push(id);
  console.log(`✓ ${id}`);
}
writeFileSync(join(PUB, 'index.json'), JSON.stringify(ok));
console.log(`共 ${ok.length} 个角色 → ${PUB}`);
