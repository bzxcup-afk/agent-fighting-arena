import { describe, it, expect, beforeAll, vi, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildFighter } from '@arena/bake';
import { callTool, initWorkspace, type Ctx } from '../../src';

const REPO = resolve(import.meta.dirname, '../../../..');
const FIGHTERS = join(REPO, 'fighters');

describe('agent 流程（真实 Blender）', () => {
  beforeAll(async () => {
    for (const id of ['spar-pressure', 'spar-zoner']) {
      if (!existsSync(join(FIGHTERS, id, 'out', 'frames.json'))) expect((await buildFighter(join(FIGHTERS, id))).ok).toBe(true);
    }
  }, 600_000);

  afterEach(() => vi.unstubAllEnvs());
  it.each(['arena-humanoid-1', 'arena-humanoid-2'])('%s 模板角色：scaffold → build 通过（默认人偶）→ validate ok → spar 2 场 → submit 得到哈希', async (version) => {
    vi.stubEnv('ARENA_SKELETON', version);
    const ws = initWorkspace(join(mkdtempSync(join(tmpdir(), 'agent-flow-')), 'ws'));
    const c: Ctx = { ws, repoRoot: REPO, fightersRoot: FIGHTERS };
    await callTool(c, 'arena_scaffold_fighter', { id: 'tpl', name: '模板' });
    const b = await callTool(c, 'arena_build', { id: 'tpl' }) as { ok: boolean; defaultBody: boolean; errors: unknown[] };
    expect(b.errors).toEqual([]);
    expect(b.ok).toBe(true);
    expect(b.defaultBody).toBe(true);
    const skeleton = (dir: string) => JSON.parse(readFileSync(join(dir, 'out', 'anim.json'), 'utf8')).skeleton;
    expect(skeleton(ws.fighterDir('tpl', { mustExist: true }))).toBe(version);
    expect(await callTool(c, 'arena_validate', { id: 'tpl' })).toMatchObject({ ok: true, stale: false });
    const s = await callTool(c, 'arena_spar', { id: 'tpl', opponent: 'spar-zoner', n: 2 }) as { matches: unknown[]; ai: { errors: number } };
    expect(s.matches).toHaveLength(2);
    expect(s.ai.errors).toBe(0);
    const sub = await callTool(c, 'arena_submit', { id: 'tpl' }) as { hash: string; dir: string };
    expect(skeleton(sub.dir)).toBe(version);
    expect(sub.hash).toMatch(/^[0-9a-f]{64}$/);
    // 同一份源文件再重建一次，frames.json（去掉 glbHash）必须相同
    const again = await buildFighter(sub.dir, { outDir: join(sub.dir, 'out2') });
    expect(again.ok).toBe(true);
    // GLB 导出不是逐字节确定的，所以比较时去掉 glbHash（报名哈希同理）
    const frames = (d: string) => { const f = JSON.parse(readFileSync(join(sub.dir, d, 'frames.json'), 'utf8')); delete f.glbHash; return f; };
    expect(frames('out2')).toEqual(frames('out'));
  }, 900_000);
});
