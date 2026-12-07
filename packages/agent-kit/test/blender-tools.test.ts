import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BlenderSession } from '../src/blender-session';
import { blenderExec, blenderView, type BlenderCtx } from '../src/blender-tools';
import { Workspace } from '../src/workspace';
import { tmpWs, writeBuilt } from './fixtures';

const FAKE = { command: process.execPath, args: [resolve(import.meta.dirname, 'fake-blender.mjs')] };
let sess: BlenderSession | null = null;
afterEach(() => { sess?.close(); sess = null; });
const ctx = (ws: Workspace, timeoutMs?: number): BlenderCtx => ({ ws, session: () => (sess ??= new BlenderSession(FAKE, { timeoutMs })) });
/** 留档的全部记录（每次调用一条 start、一条 end） */
const allLog = (ws: Workspace) => readFileSync(join(ws.root, '.arena', 'blender.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
/** 只看每次调用的结果记录 */
const log = (ws: Workspace) => allLog(ws).filter(l => l.phase === 'end');

describe('blender_exec', () => {
  it('执行并完整留档（代码不截断）', async () => {
    const { ws } = tmpWs();
    const code = 'print:' + 'x'.repeat(5000);
    const r = await blenderExec(ctx(ws), { code });
    expect(r.ok).toBe(true);
    expect(log(ws)[0]).toMatchObject({ code, ok: true });
  });
  it('失败与超时也留档', async () => {
    const { ws } = tmpWs();
    await blenderExec(ctx(ws, 300), { code: 'throw:boom' });
    await blenderExec(ctx(ws, 300), { code: 'hang' });
    expect(log(ws).map(l => [l.code, l.ok])).toEqual([['throw:boom', false], ['hang', false]]);
  });
  it('墙钟超时：拒绝执行，但仍留档', async () => {
    const { ws } = tmpWs({ now: 0, limits: { wallMs: 10 } });
    const late = Workspace.open(ws.root, () => 1000);
    await expect(blenderExec(ctx(late), { code: 'print:x' })).rejects.toMatchObject({ code: 'quota' });
    expect(log(late)[0]).toMatchObject({ code: 'print:x', ok: false });
  });
  it('load 的角色不存在：not_found', async () => {
    const { ws } = tmpWs();
    await expect(blenderExec(ctx(ws), { code: '', load: 'ghost' })).rejects.toMatchObject({ code: 'not_found' });
  });
  it('reset / load 先执行再跑代码', async () => {
    const { ws } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    await blenderExec(ctx(ws), { code: 'inc' });
    expect((await blenderExec(ctx(ws), { code: 'inc', reset: true })).stdout).toBe('1');
    expect((await blenderExec(ctx(ws), { code: 'inc', load: 'aa' })).stdout).toBe('1');
  });
});

describe('终审修复', () => {
  it('I3：执行前就被拒绝的调用（角色不存在、找不到 Blender）也留档完整代码', async () => {
    const { ws } = tmpWs();
    await expect(blenderExec(ctx(ws), { code: 'print:a', load: 'ghost' })).rejects.toMatchObject({ code: 'not_found' });
    const noBlender: BlenderCtx = { ws, session: () => { throw new Error('找不到 Blender 4.5'); } };
    await expect(blenderExec(noBlender, { code: 'print:b' })).rejects.toThrow(/Blender/);
    const ends = log(ws);
    expect(ends.map(l => [l.code, l.ok])).toEqual([['print:a', false], ['print:b', false]]);
  });
  it('I3：执行前先写一条开始记录（服务中途崩溃也不丢代码）', async () => {
    const { ws } = tmpWs();
    await blenderExec(ctx(ws), { code: 'print:x' });
    expect(allLog(ws).map(l => [l.phase, l.code])).toEqual([['start', 'print:x'], ['end', 'print:x']]);
  });
  it('I4：并行调用不会穿插——reset 与随后的代码是一个整体', async () => {
    const { ws } = tmpWs();
    const c = ctx(ws);
    const rs = await Promise.all([blenderExec(c, { code: 'inc', reset: true }), blenderExec(c, { code: 'inc', reset: true })]);
    expect(rs.map(r => r.stdout)).toEqual(['1', '1']);
  });
  it('会话重启时结果里写明之前的状态已清空', async () => {
    const { ws } = tmpWs();
    await blenderExec(ctx(ws, 300), { code: 'hang' });
    const r = await blenderExec(ctx(ws, 300), { code: 'inc' });
    expect(r.restarted).toBe(true);
    expect(r.note).toMatch(/会话已重启/);
  });
});

describe('blender_view', () => {
  it('返回写到 views/ 下的图片路径，编号递增', async () => {
    const { ws } = tmpWs();
    const a = await blenderView(ctx(ws), { view: 'front' });
    const b = await blenderView(ctx(ws), {});
    expect(a.images[0]).toBe(join(ws.root, 'views', 'view-001-front.png'));
    expect(b.images[0]).toBe(join(ws.root, 'views', 'view-002-three_quarter.png'));
  });
  it('target / distance 透传给会话；缺省为 null 和 0.8', async () => {
    const { ws } = tmpWs();
    const calls: unknown[][] = [];
    const spy = { request: async (...args: unknown[]) => {
      calls.push(args);
      return { ok: true, error: null, restarted: false };
    } } as unknown as BlenderSession;
    const c = { ws, session: () => spy };
    await blenderView(c, { view: 'front', target: 'foreArm_L', distance: 0.6 });
    await blenderView(c, { view: 'front', target: 'foreArm_L' });
    expect(calls[0]?.[1]).toMatchObject({ target: 'foreArm_L', distance: 0.6 });
    expect(calls[1]?.[1]).toMatchObject({ target: 'foreArm_L', distance: 0.8 });
    await blenderView(c, { view: 'front', distance: 5 });
    expect(calls[2]?.[1]).toMatchObject({ target: null, distance: 0.8 });
  });

  it.each([0.29, 3.01, NaN, Infinity])('对准骨骼时 distance 无效（%s）：bad_input', async distance => {
    const { ws } = tmpWs();
    await expect(blenderView(ctx(ws), { target: 'head', distance })).rejects.toMatchObject({ code: 'bad_input' });
  });

  it('机位不合法：bad_input', async () => {
    const { ws } = tmpWs();
    await expect(blenderView(ctx(ws), { view: 'top' as never })).rejects.toMatchObject({ code: 'bad_input' });
  });
  it('容器模式：发给会话 /ws/... 路径，返回宿主路径', async () => {
    const { ws } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const calls: [string, Record<string, unknown>][] = [];
    const spy = {
      request: async (op: string, params: Record<string, unknown>) => {
        calls.push([op, params]);
        return { ok: true, stdout: '', error: null, restarted: false };
      },
    } as unknown as BlenderSession;
    await blenderExec({ ws, session: () => spy, container: true }, { code: 'print(1)', load: 'aa' });
    const v = await blenderView({ ws, session: () => spy, container: true }, { view: 'front' });
    expect(calls[0]).toEqual(['load', { dir: '/ws/fighters/aa' }]);
    expect(calls[2]).toEqual(['render', { path: '/ws/views/view-001-front.png', view: 'front', action: null, frame: 1, size: 640, target: null, distance: 0.8 }]);
    expect(v.images[0]).toBe(join(ws.root, 'views', 'view-001-front.png'));
  });
});
