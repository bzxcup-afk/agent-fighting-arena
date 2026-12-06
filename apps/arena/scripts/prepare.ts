import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildFighter } from '@arena/bake';
import { prepareCustom } from './custom-prepare';
import { needsBuild } from './freshness';

const ROOT = resolve(import.meta.dirname, '../../..');
const FIGHTERS = join(ROOT, 'fighters');
const PUB = resolve(import.meta.dirname, '../public/fighters');
const rebuild = process.argv.includes('--rebuild');

/** 这些目录里的改动（骨架、kit、烘焙器、协议）都会影响产物 */
const TOOLCHAIN = ['packages/blender-kit', 'packages/bake/src', 'packages/spec/src'].map(p => join(ROOT, p));

const ids = readdirSync(FIGHTERS, { withFileTypes: true })
  .filter(d => d.isDirectory() && existsSync(join(FIGHTERS, d.name, 'build.py')))
  .map(d => d.name)
  .sort();

rmSync(PUB, { recursive: true, force: true });
mkdirSync(PUB, { recursive: true });
const ok: { id: string; files: string[] }[] = [];
for (const id of ids) {
  const dir = join(FIGHTERS, id);
  if (rebuild || needsBuild(dir, TOOLCHAIN)) {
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
  const files = ['brain.js', 'manifest.json', 'fx.json'].filter(f => existsSync(join(dir, f)));
  for (const f of files) copyFileSync(join(dir, f), join(dst, f));
  ok.push({ id, files });
  console.log(`✓ ${id}${files.length ? `（${files.join('、')}）` : ''}`);
}
writeFileSync(join(PUB, 'index.json'), JSON.stringify(ok));
console.log(`共 ${ok.length} 个角色 → ${PUB}`);
const custom = prepareCustom(join(ROOT, 'custom'), resolve(import.meta.dirname, '../public/custom'));
console.log(`定制角色 ${custom.length} 个${custom.length ? `：${custom.map(c => c.id).join('、')}` : ''}`);
