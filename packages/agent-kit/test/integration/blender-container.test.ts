import { describe, it, expect, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BlenderSession, containerSpawn } from '../../src/blender-session';
import { blenderExec, blenderView } from '../../src/blender-tools';
import { IMAGE } from '../../src/container';
import { initWorkspace } from '../../src/workspace';

function hasDockerImage(): boolean {
  try {
    execFileSync('docker', ['version'], { stdio: 'ignore', timeout: 5000, windowsHide: true });
    execFileSync('docker', ['image', 'inspect', IMAGE], { stdio: 'ignore', timeout: 5000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!hasDockerImage())('BlenderSession（断网容器）', () => {
  const ws = initWorkspace(join(mkdtempSync(join(tmpdir(), 'bcont-')), 'ws'));
  let sess: BlenderSession | null = null;
  const ctx = () => ({ ws, session: () => (sess ??= new BlenderSession(() => containerSpawn(ws.root))), container: true });
  afterAll(() => sess?.close());

  it('v2 会话启动即选定骨架，挂载目录和镜像都不含新增样板', async () => {
    vi.stubEnv('ARENA_SKELETON', 'arena-humanoid-2');
    const v2 = new BlenderSession(() => containerSpawn(ws.root));
    try {
      const r = await blenderExec({ ws, session: () => v2, container: true }, { code: `
from pathlib import Path
assert len(kit.armature().data.bones) == 30
assert Path('/kit/examples/v09_actions.py').is_file()
assert Path('/arena/packages/agent-kit/examples/ember-monk/build.py').is_file()
for root in (Path('/kit'), Path('/arena/packages')):
    for pattern in ('p1b_*', 'test/fixtures', 'custom'):
        found = list(root.rglob(pattern))
        assert not found, found
` });
      expect(r.ok, r.error ?? r.stdout).toBe(true);
    } finally {
      vi.unstubAllEnvs();
      v2.close();
    }
  });

  it('骨骼数为 26，/ws 读写互通宿主工作区，看不到宿主仓库路径', async () => {
    const r1 = await blenderExec(ctx(), { code: 'print(len(kit.armature().data.bones))' });
    expect(r1.ok).toBe(true);
    expect(r1.stdout.trim()).toBe('26');

    const r2 = await blenderExec(ctx(), { code: "open('/ws/probe.txt', 'w').write('ok')" });
    expect(r2.ok).toBe(true);
    expect(readFileSync(join(ws.root, 'probe.txt'), 'utf8')).toBe('ok');

    const r3 = await blenderExec(ctx(), { code: "import os; print(os.path.exists('/arena/fighters'), os.path.exists('/mnt/e'))" });
    expect(r3.ok).toBe(true);
    expect(r3.stdout.trim()).toBe('False False');
  }, 120_000);

  it('blender_view 将 PNG 写到宿主 views/ 目录', async () => {
    const v = await blenderView(ctx(), { view: 'front' });
    expect(v.ok).toBe(true);
    expect(v.images[0]).toBe(join(ws.root, 'views', 'view-001-front.png'));
    expect(existsSync(v.images[0]!) && statSync(v.images[0]!).size > 1000).toBe(true);
  }, 120_000);
});
