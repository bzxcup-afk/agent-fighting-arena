import { join, resolve } from 'node:path';
import { buildFighter } from '@arena/bake';
import { findBlender } from '@arena/bake/blender';
import { prepareCustom } from './custom-prepare';
import { prepareFighters } from './fighters-prepare';

const ROOT = resolve(import.meta.dirname, '../../..');
const PUB = resolve(import.meta.dirname, '../public/fighters');
const rebuild = process.argv.includes('--rebuild');

/** 这些目录里的改动（骨架、kit、烘焙器、协议）都会影响产物 */
const TOOLCHAIN = ['packages/blender-kit', 'packages/bake/src', 'packages/spec/src'].map(p => join(ROOT, p));

const blender = findBlender();
const r = await prepareFighters({
  fightersRoot: join(ROOT, 'fighters'),
  pubDir: PUB,
  toolchain: TOOLCHAIN,
  builder: blender ? (dir, outDir) => buildFighter(dir, { blender, outDir }) : null,
  rebuild,
});
if (r.failed.length) process.exitCode = 1;
if (r.kept.length) console.warn(`注意：${r.kept.join('、')} 构建没通过，网页沿用上次的产物`);
console.log(`共 ${r.list.length} 个角色 → ${PUB}`);
if (r.stale.length) {
  console.warn(`注意：${r.stale.length} 个角色沿用了比工具链旧的产物（${r.stale.join('、')}）。装好 Blender 4.5 后运行 pnpm arena:prepare 重建`);
}
const custom = prepareCustom(join(ROOT, 'custom'), resolve(import.meta.dirname, '../public/custom'));
console.log(`定制角色 ${custom.length} 个${custom.length ? `：${custom.map(c => c.id).join('、')}` : ''}`);
