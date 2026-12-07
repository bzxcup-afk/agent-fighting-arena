import { describe, it, expect, afterAll } from 'vitest';
import { existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BlenderSession, blenderSpawn } from '../../src/blender-session';

const spec = blenderSpawn();
const s = spec ? new BlenderSession(spec) : null;
afterAll(() => s?.close());

describe.skipIf(!spec)('BlenderSession（真实 Blender 4.5）', () => {
  it('环境与 build.py 一致：kit、bpy、标准骨架都在', async () => {
    const r = await s!.request('exec', { code: "print(len(kit.armature().data.bones), bpy.app.version[:2])" });
    expect(r.error).toBeNull();
    expect(r.stdout.trim()).toBe('26 (4, 5)');
    // 与 runBlender 的正式构建相同：固定 Python 哈希种子
    expect((await s!.request('exec', { code: "import os; print(os.environ.get('PYTHONHASHSEED'))" })).stdout.trim()).toBe('0');
  });
  it('用户代码报错返回 Python 回溯，会话仍可用', async () => {
    const r = await s!.request('exec', { code: 'undefined_name' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/NameError/);
    expect((await s!.request('exec', { code: 'print(1)' })).ok).toBe(true);
  });
  it('跨调用保留状态；reset 后标准骨架还在、自定义物体消失', async () => {
    await s!.request('exec', { code: "kit.add_part('head', 'sphere', (0.1, 0.1, 0.1)); x = 7" });
    expect((await s!.request('exec', { code: 'print(x)' })).stdout.trim()).toBe('7');
    await s!.request('reset', {});
    const r = await s!.request('exec', { code: "print('x' in dir(), len(kit.armature().data.bones))" });
    expect(r.stdout.trim()).toBe('False 26');
  });
  it('load 执行示例角色的 build.py', async () => {
    const r = await s!.request('load', { dir: join(import.meta.dirname, '../../../../fighters/paper-crane') });
    expect(r.error).toBeNull();
    expect((await s!.request('exec', { code: "print('move_5L' in bpy.data.actions)" })).stdout.trim()).toBe('True');
  });
  it('render 写出 PNG（四个机位）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bview-'));
    for (const view of ['front', 'side', 'back', 'three_quarter']) {
      const p = join(dir, `${view}.png`);
      const r = await s!.request('render', { path: p, view, action: 'move_5L', frame: 12, size: 256 });
      expect(r.error, view).toBeNull();
      expect(existsSync(p) && statSync(p).size > 1000, view).toBe(true);
    }
  });
  it('render 在指定帧对准姿态骨骼；未知骨骼返回错误', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bview-close-'));
    const path = join(dir, 'close.png');
    const ok = await s!.request('render', { path, view: 'three_quarter', action: 'move_5L', frame: 12, size: 320, target: 'foreArm_L', distance: 0.6 });
    expect(ok.error).toBeNull();
    expect(existsSync(path) && statSync(path).size > 1000).toBe(true);
    const position = await s!.request('exec', { code: [
      'from mathutils import Vector',
      'arm = kit.armature()',
      "target = arm.matrix_world @ arm.pose.bones['foreArm_L'].head",
      'camera = bpy.context.scene.camera',
      "distance = (target - camera.location).length",
      "direction = camera.rotation_euler.to_quaternion() @ Vector((0, 0, -1))",
      'print(bpy.context.scene.frame_current, round(distance, 4), round(direction.dot((target - camera.location).normalized()), 4))',
    ].join('\n') });
    expect(position.stdout.trim()).toBe('12 0.6 1.0');
    const bad = await s!.request('render', { path: join(dir, 'bad.png'), view: 'front', size: 320, target: 'nope', distance: 0.6 });
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain('没有骨骼 nope');
  });

  it('render 使用材质颜色（红色部件中心像素 R 明显高于 G、B）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bview-color-'));
    const p = join(dir, 'red.png');
    await s!.request('reset', {});
    await s!.request('exec', { code: "kit.add_part('pelvis', 'sphere', (0.35, 0.35, 0.35), offset=(0, 0, 0.05), material=kit.material('red', color=(1, 0, 0)))" });
    const r = await s!.request('render', { path: p, view: 'front', size: 128 });
    expect(r.error).toBeNull();
    const [red, green, blue] = (r.data?.center ?? []) as number[];
    expect(red).toBeGreaterThan(0.3);
    expect(red).toBeGreaterThan(green! * 3);
    expect(red).toBeGreaterThan(blue! * 3);
  });
}, 600_000);
