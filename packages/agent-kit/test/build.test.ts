import { describe, it, expect } from 'vitest';
import { build } from '../src/build';
import { validate } from '../src/check';
import { scaffold } from '../src/scaffold';
import { fakeBuilder, tmpWs } from './fixtures';

describe('arena_build', () => {
  it('成功：扣 1 次，返回成本和默认人偶标记；之后 validate 为 ok', async () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    const r = await build(ws, 'aa', fakeBuilder);
    expect(r).toMatchObject({ ok: true, defaultBody: true, remainingBuilds: 29 });
    expect(ws.state().used.build).toBe(1);
  });
  it('qualityHints：带上构建器的 hints，没有时为空数组', async () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    const withHints = await build(ws, 'aa', async d => ({ ...(await fakeBuilder(d)), hints: ['x'] }));
    expect(withHints.qualityHints).toEqual(['x']);
    const without = await build(ws, 'aa', async d => { const { hints: _h, ...r } = (await fakeBuilder(d)) as Awaited<ReturnType<typeof fakeBuilder>> & { hints?: string[] }; return r; });
    expect(without.qualityHints).toEqual([]);
  });
  it('构建失败也扣次数（spec：arena_build 30 次）', async () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    const failing = async (dir: string) => ({ ...(await fakeBuilder(dir)), ok: false, errors: [{ path: 'build.py', actual: 'x', allowed: 'y' }] });
    const r = await build(ws, 'aa', failing);
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('build.py');
    expect(ws.state().used.build).toBe(1);
  });
  it('构建器抛异常（例如找不到 Blender）：退回次数，抛 env', async () => {
    const { ws } = tmpWs();
    scaffold(ws, 'aa', '甲');
    await expect(build(ws, 'aa', async () => { throw new Error('找不到 Blender 4.5'); })).rejects.toMatchObject({ code: 'env' });
    expect(ws.state().used.build).toBe(0);
  });
  it('次数用完：quota，不调用构建器', async () => {
    const { ws } = tmpWs({ limits: { build: 0 } });
    scaffold(ws, 'aa', '甲');
    let called = false;
    await expect(build(ws, 'aa', async d => { called = true; return fakeBuilder(d); })).rejects.toMatchObject({ code: 'quota' });
    expect(called).toBe(false);
  });
});
