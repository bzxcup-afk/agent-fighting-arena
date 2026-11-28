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
}, 600_000);
