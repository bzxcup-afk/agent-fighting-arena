import { afterEach, describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { initWorkspace } from '../src/workspace';
import { BlenderSession } from '../src/blender-session';
import { callTool, TOOLS, type Ctx } from '../src/tools';
import { fakeBuilder, tmpWs, writeBuilt, writePool, writeRoster } from './fixtures';

const REPO = resolve(import.meta.dirname, '../../..');
const FAKE_BLENDER = { command: process.execPath, args: [resolve(import.meta.dirname, 'fake-blender.mjs')] };
const sessions: BlenderSession[] = [];
afterEach(() => { while (sessions.length) sessions.pop()?.close(); });
const fakeShooter = async (_u: string, shots: { name: string }[], out: string) => shots.map(s => { const p = join(out, s.name + '.png'); writeFileSync(p, 'png'); return p; });
const ctx = (): Ctx => {
  const t = tmpWs();
  let s: BlenderSession | null = null;
  return {
    ws: t.ws,
    repoRoot: REPO,
    fightersRoot: t.fightersRoot,
    builder: fakeBuilder,
    blender: () => {
      if (!s) { s = new BlenderSession(FAKE_BLENDER); sessions.push(s); }
      return s;
    },
    shooter: fakeShooter,
  };
};
const logs = (c: Ctx) => readFileSync(join(c.ws.root, '.arena', 'log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));

describe('工具表', () => {
  it('名字与 spec §8.1 本期范围一致', () => {
    expect(TOOLS.map(t => t.name)).toEqual(['arena_get_spec', 'arena_list_roster', 'arena_scaffold_fighter', 'arena_list_files', 'arena_read_file', 'arena_write_file', 'arena_validate', 'arena_build', 'arena_spar', 'arena_submit', 'blender_exec', 'blender_view', 'arena_render_preview', 'arena_status']);
  });
  it('blender_exec 经工具表执行并留档到 blender.jsonl', async () => {
    const c = ctx();
    expect(await callTool(c, 'blender_exec', { code: 'print:hi' })).toMatchObject({ ok: true, stdout: 'hi' });
    expect(readFileSync(join(c.ws.root, '.arena', 'blender.jsonl'), 'utf8')).toContain('print:hi');
  });
  it('完整流程：scaffold → build → validate → spar → submit → status', async () => {
    const c = ctx();
    await callTool(c, 'arena_scaffold_fighter', { id: 'aa', name: '甲' });
    // 假构建器写的是合成帧表，所以把模板的 moves.json 换成配套的合成招式（真实模板在集成测试里验证）
    writeBuilt(c.ws.fighterDir('aa'));
    expect(await callTool(c, 'arena_build', { id: 'aa' })).toMatchObject({ ok: true });
    expect(await callTool(c, 'arena_spar', { id: 'aa', opponent: 'spar-counter', n: 1 })).toMatchObject({ opponent: 'spar-counter' });
    expect(await callTool(c, 'arena_submit', { id: 'aa' })).toMatchObject({ id: 'aa' });
    expect(await callTool(c, 'arena_status', {})).toMatchObject({ used: { spar: 1, build: 1 } });
    expect(logs(c).map(l => l.tool)).toEqual(['arena_scaffold_fighter', 'arena_build', 'arena_spar', 'arena_submit', 'arena_status']);
  }, 180_000);
  it('参数错误与执行错误都记日志，ok=false', async () => {
    const c = ctx();
    await expect(callTool(c, 'arena_spar', { id: 'aa', opponent: 'spar-zoner', n: 'x' })).rejects.toMatchObject({ code: 'bad_input' });
    await expect(callTool(c, 'arena_validate', { id: 'ghost' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(callTool(c, 'arena_nope', {})).rejects.toMatchObject({ code: 'not_found' });
    expect(logs(c).map(l => [l.tool, l.ok])).toEqual([['arena_spar', false], ['arena_validate', false], ['arena_nope', false]]);
  });
  it('成功只记一条 result=ok；日志写入失败不会再记一条失败', async () => {
    const c = ctx();
    await callTool(c, 'arena_status', {});
    expect(logs(c)).toMatchObject([{ tool: 'arena_status', ok: true, result: 'ok' }]);
    const real = c.ws.log.bind(c.ws);
    let calls = 0;
    c.ws.log = (e) => { calls++; if (calls === 1) throw new Error('磁盘满'); real(e); };
    await expect(callTool(c, 'arena_status', {})).rejects.toThrow(/磁盘满/);
    expect(calls).toBe(1);
  });
  it('业务失败（ok:false）记 result=fail 并保留完整 errors，ok 仍表示调用完成', async () => {
    const c = ctx();
    const d = writeBuilt(c.ws.fighterDir('aa'));
    writeFileSync(join(d, 'moves.json'), '{"坏":');
    const r = await callTool(c, 'arena_validate', { id: 'aa' }) as { ok: boolean; errors: unknown[] };
    expect(r.ok).toBe(false);
    const l = logs(c)[0];
    expect(l).toMatchObject({ tool: 'arena_validate', ok: true, result: 'fail' });
    expect(l.errors).toEqual(JSON.parse(JSON.stringify(r.errors)));
    const fb = async (dir: string, o?: { outDir?: string }) => ({ ...(await fakeBuilder(dir, o)), ok: false, errors: Array.from({ length: 40 }, (_, i) => ({ path: 'p' + i, actual: 'x'.repeat(30), allowed: 'y' })) });
    await callTool({ ...c, builder: fb }, 'arena_build', { id: 'aa' });
    expect(logs(c)[1]).toMatchObject({ tool: 'arena_build', ok: true, result: 'fail' });
    expect(logs(c)[1].errors).toHaveLength(40);
  });
  it('产物过期时 arena_validate 的日志记 result=stale', async () => {
    const c = ctx();
    const d = writeBuilt(c.ws.fighterDir('aa'));
    const future = new Date(Date.now() + 60_000);
    utimesSync(join(d, 'moves.json'), future, future);
    const r = await callTool(c, 'arena_validate', { id: 'aa' }) as { stale: boolean };
    expect(r.stale).toBe(true);
    expect(logs(c)[0]).toMatchObject({ tool: 'arena_validate', ok: true, result: 'stale' });
  });
  it('ARENA_SUBMIT_MODE=container 时报名使用 containerBuilder，并记录 builder、image 与镜像 id', async () => {
    const c = ctx();
    writeBuilt(c.ws.fighterDir('aa'));
    process.env.ARENA_SUBMIT_MODE = 'container';
    try {
      const s = await callTool({ ...c, containerBuilder: fakeBuilder, imageId: () => 'sha256:abc' }, 'arena_submit', { id: 'aa' }) as { builder: string; image: string | null; imageId: string | null };
      expect(s.builder).toBe('container');
      expect(s.image).toBeTruthy();
      expect(s.imageId).toBe('sha256:abc');
    } finally {
      delete process.env.ARENA_SUBMIT_MODE;
    }
  });
  it('本地构建报名：imageId 为 null', async () => {
    const c = ctx();
    writeBuilt(c.ws.fighterDir('aa'));
    const s = await callTool({ ...c, imageId: () => 'sha256:abc' }, 'arena_submit', { id: 'aa' }) as { builder: string; imageId: string | null };
    expect(s.builder).toBe('local');
    expect(s.imageId).toBeNull();
  });
});

describe('练习对手（工具层）', () => {
  it('arena_list_roster：配了池就带练习条目，输出里没有 author / 来源 / 源码', async () => {
    const root = mkdtempSync(join(tmpdir(), 'toolp-'));
    const fightersRoot = writeRoster(join(root, 'repo'));
    const pool = writePool(join(root, 'pool'));
    const ws = initWorkspace(join(root, 'ws'), { practice: { dir: pool } });
    const out = (await callTool({ ws, repoRoot: root, fightersRoot } as Ctx, 'arena_list_roster', {})) as { id: string; role: string }[];
    expect(out.filter(x => x.role === 'practice').map(x => x.id)).toEqual(['practice-01', 'practice-02', 'practice-03']);
    const text = JSON.stringify(out);
    for (const leak of ['orig-campaign', 'orig-entry', 'SECRET-SOURCE', 'author', 'DESIGN']) expect(text).not.toContain(leak);
  });
  it('arena_spar 的 opponent 不再是静态枚举：未知对手到达运行时校验，报 not_found 而不是参数错误', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    await expect(callTool({ ws, repoRoot: REPO, fightersRoot } as Ctx, 'arena_spar', { id: 'aa', opponent: 'practice-09', n: 1 })).rejects.toMatchObject({ code: 'not_found' });
  });
});
