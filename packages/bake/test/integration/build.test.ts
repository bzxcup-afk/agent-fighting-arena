import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, it, expect } from 'vitest';
import { buildFighter } from '../../src/build';
import { findBlender } from '../../src/blender';
import { readRig } from '../../src/gltf';

const blender = findBlender();
const MINI = fileURLToPath(new URL('./mini/', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'arena-build-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe.skipIf(!blender)('构建流水线（需要 Blender 4.5）', () => {
  it('最小角色：Blender 重建 → 烘焙 → 校验全部通过', async () => {
    const r = await buildFighter(MINI, { blender: blender!, outDir: join(tmp, 'mini') });
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.defaultBody).toBe(true);
    expect(r.defaults).toHaveLength(15);
    const rig = await readRig(new Uint8Array(readFileSync(join(tmp, 'mini', 'fighter.glb'))));
    expect([...rig.anims.keys()]).toEqual(expect.arrayContaining(['move_5L', 'move_j.H', 'idle', 'win']));
  });
  it('真实 Blender 导出的 5L：攻击圆在身前约 0.68 m、肩高 1.42 m', async () => {
    const frames = JSON.parse(readFileSync(join(tmp, 'mini', 'frames.json'), 'utf8'));
    const m = frames.moves['5L'];
    expect([m.startup, m.active, m.recovery]).toEqual([20, 3, 30]);
    expect(m.lEff).toBeGreaterThan(760);
    expect(m.lEff).toBeLessThan(800);
    const tip = m.hit[0].at(-1);
    expect(Math.abs(tip.y - 1420)).toBeLessThan(5);
  });
  it('build.py 抛异常时返回 build.py 错误，不让进程崩溃', async () => {
    const dir = join(tmp, 'broken');
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(MINI, 'moves.json'), join(dir, 'moves.json'));
    writeFileSync(join(dir, 'build.py'), "raise RuntimeError('boom-from-build')\n");
    const r = await buildFighter(dir, { blender: blender!, outDir: join(tmp, 'broken-out') });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('build.py');
    expect(String(r.errors[0]!.actual)).toContain('boom-from-build');
  });
  it('角色目录缺少 moves.json 时直接报错', async () => {
    const dir = join(tmp, 'nomoves');
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(MINI, 'build.py'), join(dir, 'build.py'));
    const r = await buildFighter(dir, { blender: blender!, outDir: join(tmp, 'nomoves-out') });
    expect(r.errors[0]!.path).toBe('moves.json');
  });
  it('体型角色：缩放骨架通过校验，frames.json 带 body，手长了 5L 打得更远，尾巴能作攻击部位', async () => {
    const BT = fileURLToPath(new URL('./bodytail/', import.meta.url));
    const r = await buildFighter(BT, { blender: blender!, outDir: join(tmp, 'bodytail') });
    expect(r.errors.map(e => e.path)).toEqual(['frames.json#body']);
    const frames = JSON.parse(readFileSync(join(tmp, 'bodytail', 'frames.json'), 'utf8'));
    expect(frames.body).toEqual({ height: 1100, arm: 1050, leg: 1000, wings: false, tail: true });
    const mini = JSON.parse(readFileSync(join(tmp, 'mini', 'frames.json'), 'utf8'));
    expect(frames.moves['5L'].lEff).toBeGreaterThan(mini.moves['5L'].lEff * 1.1); // 身高 1.1 × 手臂 1.05 ≈ 1.155
    expect(frames.moves['5H'].hit.length).toBeGreaterThan(0);
  });
});
