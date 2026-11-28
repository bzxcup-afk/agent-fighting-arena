import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { submit } from '../src/submit';
import { Workspace } from '../src/workspace';
import { fakeBuilder, tmpWs, writeBuilt } from './fixtures';

describe('arena_submit', () => {
  it('在干净目录重建、冒烟一场、算哈希、冻结', async () => {
    const { ws, fightersRoot } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'DESIGN.md'), '# 甲\n');
    const s = await submit(ws, 'aa', { fightersRoot, builder: fakeBuilder, author: { model: 'm', host: 'h' } });
    expect(s.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(s.files).toEqual(['DESIGN.md', 'build.py', 'moves.json']);
    expect(s.dir).toBe(join(ws.root, '.arena', 'submission', 'aa'));
    expect(ws.state().submitted?.hash).toBe(s.hash);
    expect(JSON.parse(readFileSync(join(ws.root, '.arena', 'submission.json'), 'utf8')).hash).toBe(s.hash);
  }, 120_000);

  it('同样的源文件得到同样的哈希；改一个字节哈希就变', async () => {
    const a = tmpWs(); const b = tmpWs(); const c = tmpWs();
    for (const t of [a, b, c]) writeBuilt(t.ws.fighterDir('aa'));
    writeFileSync(join(c.ws.fighterDir('aa'), 'build.py'), '# 合成角色!\n');
    const h = await Promise.all([a, b, c].map(t => submit(t.ws, 'aa', { fightersRoot: t.fightersRoot, builder: fakeBuilder }).then(s => s.hash)));
    expect(h[0]).toBe(h[1]);
    expect(h[2]).not.toBe(h[0]);
  }, 120_000);

  it('哈希忽略 frames.json 的 glbHash；其他字段变了哈希就变', async () => {
    const withFrames = (mut: (f: Record<string, unknown>) => void) => async (dir: string, o?: { outDir?: string }) => {
      const r = await fakeBuilder(dir, o);
      const p = join(o?.outDir ?? join(dir, 'out'), 'frames.json');
      const f = JSON.parse(readFileSync(p, 'utf8')); mut(f); writeFileSync(p, JSON.stringify(f));
      return r;
    };
    const run = async (mut: (f: Record<string, unknown>) => void) => {
      const t = tmpWs(); writeBuilt(t.ws.fighterDir('aa'));
      return (await submit(t.ws, 'aa', { fightersRoot: t.fightersRoot, builder: withFrames(mut) })).hash;
    };
    const h1 = await run(f => { f.glbHash = 'aaaa'; });
    const h2 = await run(f => { f.glbHash = 'bbbb'; });
    const h3 = await run(f => { f.glbHash = 'aaaa'; (f as any).moves['5L'].windup.travel += 1; });
    expect(h1).toBe(h2);
    expect(h3).not.toBe(h1);
  }, 120_000);

  it('多余文件或子目录：拒绝并列出；out/ 不算', async () => {
    const { ws, fightersRoot } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'notes.txt'), 'x');
    mkdirSync(join(d, 'assets'));
    await expect(submit(ws, 'aa', { fightersRoot, builder: fakeBuilder })).rejects.toThrow(/notes\.txt[\s\S]*assets|assets[\s\S]*notes\.txt/);
    expect(ws.state().submitted).toBeNull();
  });

  it('重建失败：build_failed，不标记已报名', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const failing = async (dir: string, o?: { outDir?: string }) => ({ ...(await fakeBuilder(dir, o)), ok: false, errors: [{ path: 'build.py', actual: 'x', allowed: 'y' }] });
    await expect(submit(ws, 'aa', { fightersRoot, builder: failing })).rejects.toMatchObject({ code: 'build_failed' });
    expect(ws.state().submitted).toBeNull();
  });

  it('brain.js 的 init 出错：拒绝报名', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'), { brain: 'export function init(){ throw new Error("坏了"); } export function decide(){ return { dir: 5 }; }' });
    await expect(submit(ws, 'aa', { fightersRoot, builder: fakeBuilder })).rejects.toThrow(/brain\.js/);
    expect(ws.state().submitted).toBeNull();
  }, 120_000);

  it('已经报过名：第二次拒绝', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    await submit(ws, 'aa', { fightersRoot, builder: fakeBuilder });
    await expect(submit(ws, 'aa', { fightersRoot, builder: fakeBuilder })).rejects.toMatchObject({ code: 'submitted' });
  }, 120_000);

  it('报名不消耗 build 次数', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    await submit(ws, 'aa', { fightersRoot, builder: fakeBuilder });
    expect(ws.state().used.build).toBe(0);
  }, 120_000);

  it('并发报名：只有一个成功，另一个以 submitted 拒绝', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const slow = async (dir: string, o?: { outDir?: string }) => { await new Promise(r => setTimeout(r, 200)); return fakeBuilder(dir, o); };
    const rs = await Promise.allSettled([
      submit(ws, 'aa', { fightersRoot, builder: slow }),
      submit(ws, 'aa', { fightersRoot, builder: slow }),
    ]);
    expect(rs.filter(r => r.status === 'fulfilled').length).toBe(1);
    const rej = rs.find(r => r.status === 'rejected') as PromiseRejectedResult;
    expect(rej.reason).toMatchObject({ code: 'submitted' });
    expect(ws.state().submitted?.id).toBe('aa');
  }, 120_000);

  it('报名失败后守卫释放：可以再报', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const failing = async (dir: string, o?: { outDir?: string }) => ({ ...(await fakeBuilder(dir, o)), ok: false, errors: [] });
    await expect(submit(ws, 'aa', { fightersRoot, builder: failing })).rejects.toMatchObject({ code: 'build_failed' });
    await expect(submit(ws, 'aa', { fightersRoot, builder: fakeBuilder })).resolves.toMatchObject({ id: 'aa' });
  }, 120_000);

  it('墙钟时间用完：报名以 quota 拒绝，不标记已报名', async () => {
    const t = tmpWs({ limits: { wallMs: 1000 }, now: 0 });
    const ws = Workspace.open(t.ws.root, () => 5000);
    writeBuilt(ws.fighterDir('aa'));
    await expect(submit(ws, 'aa', { fightersRoot: t.fightersRoot, builder: fakeBuilder })).rejects.toMatchObject({ code: 'quota' });
    expect(ws.state().submitted).toBeNull();
  });
  it('没给 author 参数时从 manifest.json 读取', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'), { manifest: { specVersion: '0.3', name: '甲', author: { model: 'm-1', host: 'h-1' } } });
    const s = await submit(ws, 'aa', { fightersRoot, builder: fakeBuilder });
    expect(s.author).toEqual({ model: 'm-1', host: 'h-1' });
    expect(s.warnings).toEqual([]);
  }, 120_000);
  it('author 是空字符串占位：记为 null 并给警告', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'), { manifest: { specVersion: '0.3', name: '甲', author: { model: '', host: ' ' } } });
    const s = await submit(ws, 'aa', { fightersRoot, builder: fakeBuilder });
    expect(s.author).toBeNull();
    expect(s.warnings.join()).toMatch(/author/);
  }, 120_000);
  it('参数 author 优先于 manifest', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'), { manifest: { specVersion: '0.3', name: '甲', author: { model: 'm-1', host: 'h-1' } } });
    const s = await submit(ws, 'aa', { fightersRoot, builder: fakeBuilder, author: { model: 'm-2', host: 'h-2' } });
    expect(s.author).toEqual({ model: 'm-2', host: 'h-2' });
  }, 120_000);
});
