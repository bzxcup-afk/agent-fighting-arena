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
const log = (ws: Workspace) => readFileSync(join(ws.root, '.arena', 'blender.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));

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

describe('blender_view', () => {
  it('返回写到 views/ 下的图片路径，编号递增', async () => {
    const { ws } = tmpWs();
    const a = await blenderView(ctx(ws), { view: 'front' });
    const b = await blenderView(ctx(ws), {});
    expect(a.images[0]).toBe(join(ws.root, 'views', 'view-001-front.png'));
    expect(b.images[0]).toBe(join(ws.root, 'views', 'view-002-three_quarter.png'));
  });
  it('机位不合法：bad_input', async () => {
    const { ws } = tmpWs();
    await expect(blenderView(ctx(ws), { view: 'top' as never })).rejects.toMatchObject({ code: 'bad_input' });
  });
});
