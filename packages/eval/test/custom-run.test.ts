import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { submissionHash, type runAttempt } from '@arena/agent-kit';
import { runOrder } from '../src/custom/run';
import { FILES, fighter } from './fixtures';

type RunOpts = Parameters<typeof runAttempt>[0];
const ORDER = `---\nid: thunder-monk\nhost: claude\nmodel: claude-opus-5-5\neffort: xhigh\nhours: 2\nspar: 30\n---\n## 招式\n- 掌心雷\n`;

/** customRoot 下放 config.json（root 指向临时运行根）和需求单 */
function env(order = ORDER) {
  const base = mkdtempSync(join(tmpdir(), 'order-'));
  const customRoot = join(base, 'custom'), runRoot = join(base, 'runs-root');
  mkdirSync(join(customRoot, 'orders'), { recursive: true });
  writeFileSync(join(customRoot, 'config.json'), JSON.stringify({ root: runRoot }));
  const file = join(customRoot, 'orders', 'thunder-monk.md');
  writeFileSync(file, order);
  return { customRoot, runRoot, file, opts: { customRoot, home: base, checkImage: () => {} } };
}

/** 假 runAttempt：submitted 时在报名目录放合成角色；tamper 时报名后改文件 */
function fakeRun(status: 'submitted' | 'timeout' | 'throw', tamper = false) {
  const calls: RunOpts[] = [];
  const run = (async (o: RunOpts) => {
    calls.push(o);
    const ws = resolve(o.outRoot, `${o.host}-a${o.attempt}`);
    mkdirSync(join(ws, '.arena'), { recursive: true });
    if (status === 'throw') throw new Error('宿主崩了');
    let submission = null;
    if (status === 'submitted') {
      const dir = join(ws, '.arena', 'submission', 'monk');
      fighter(dir, 'm');
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: '雷霆武僧' }));
      const files = [...FILES, 'manifest.json'];
      submission = { id: 'monk', hash: submissionHash(files, dir, 2), hashVersion: 2, files, dir, imageId: 'img1' };
      if (tamper) writeFileSync(join(dir, 'build.py'), '# 改过\n');
    }
    return { host: o.host, model: o.model, workspace: ws, status, exitCode: 0, startedAt: 0, endedAt: 5000,
      usage: { inputTokens: 1, outputTokens: 2, costUsd: 0.1, model: null, turns: 3 }, nonArenaToolCalls: [], submission };
  }) as unknown as typeof runAttempt;
  return { run, calls };
}

describe('runOrder', () => {
  it('dry-run：返回拼好的任务说明，不建工作区、不调用宿主', async () => {
    const e = env(); const f = fakeRun('submitted');
    const r = await runOrder(e.file, { ...e.opts, run: f.run, dryRun: true });
    expect(r.kind).toBe('dry-run');
    expect(r.kind === 'dry-run' && r.task).toContain('- 掌心雷');
    expect(f.calls).toHaveLength(0);
    expect(existsSync(join(e.runRoot, 'runs'))).toBe(false);
  });
  it('参数与需求单一致；报名成功后落盘 custom/<id>/', async () => {
    const e = env(); const f = fakeRun('submitted');
    const r = await runOrder(e.file, { ...e.opts, run: f.run, now: () => new Date('2026-12-06T00:00:00Z') });
    expect(f.calls[0]).toMatchObject({ host: 'claude', model: 'claude-opus-5-5', effort: 'xhigh', attempt: 1, maxTurns: 300, wallMs: 2 * 3_600_000, spar: 30 });
    expect(f.calls[0]!.outRoot).toBe(join(e.runRoot, 'runs', 'custom', 'thunder-monk'));
    expect(f.calls[0]!.task).toContain('## 委托人的要求（必须做到）');
    expect(r.kind).toBe('submitted');
    const dir = join(e.customRoot, 'thunder-monk');
    for (const p of ['build.py', 'moves.json', 'manifest.json', 'out/frames.json', 'out/fighter.glb', 'out/anim.json', 'order.md', 'custom.json']) expect(existsSync(join(dir, p))).toBe(true);
    expect(readFileSync(join(dir, 'order.md'), 'utf8')).toBe(ORDER);
    const meta = JSON.parse(readFileSync(join(dir, 'custom.json'), 'utf8'));
    expect(meta).toMatchObject({ kind: 'custom', id: 'thunder-monk', name: '雷霆武僧', fighterId: 'monk', host: 'claude', model: 'claude-opus-5-5', effort: 'xhigh', imageId: 'img1', manual: false, wallMs: 5000, finishedAt: '2026-12-06T00:00:00.000Z' });
    expect(meta.packHash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('custom/<id>/ 已存在时拒绝，不调用宿主', async () => {
    const e = env(); const f = fakeRun('submitted');
    mkdirSync(join(e.customRoot, 'thunder-monk'));
    await expect(runOrder(e.file, { ...e.opts, run: f.run })).rejects.toThrow(/已存在/);
    expect(f.calls).toHaveLength(0);
  });
  it('工作区已存在时拒绝', async () => {
    const e = env(); const f = fakeRun('submitted');
    mkdirSync(join(e.runRoot, 'runs', 'custom', 'thunder-monk'), { recursive: true });
    await expect(runOrder(e.file, { ...e.opts, run: f.run })).rejects.toThrow(/已存在/);
  });
  it('文件名以 _ 开头时拒绝', async () => {
    const e = env();
    const t = join(e.customRoot, 'orders', '_template.md');
    writeFileSync(t, ORDER);
    await expect(runOrder(t, e.opts)).rejects.toThrow(/模板/);
  });
  it('未报名：返回 failed，custom/ 里不写任何东西', async () => {
    const e = env(); const f = fakeRun('timeout');
    const r = await runOrder(e.file, { ...e.opts, run: f.run });
    expect(r).toMatchObject({ kind: 'failed', status: 'timeout' });
    expect(existsSync(join(e.customRoot, 'thunder-monk'))).toBe(false);
  });
  it('run 抛错不写 custom', async () => {
    const e = env(); const f = fakeRun('throw');
    await expect(runOrder(e.file, { ...e.opts, run: f.run })).rejects.toThrow(/崩了/);
    expect(existsSync(join(e.customRoot, 'thunder-monk'))).toBe(false);
  });
  it('run 抛错时报错里带工作区路径，并说明删掉工作区才能用同一个 id 重跑', async () => {
    const e = env(); const f = fakeRun('throw');
    const err = await runOrder(e.file, { ...e.opts, run: f.run }).catch((x: Error) => x);
    expect((err as Error).message).toContain(join(e.runRoot, 'runs', 'custom', 'thunder-monk'));
    expect((err as Error).message).toMatch(/删掉/);
  });
  it('哈希不符：拒绝落盘', async () => {
    const e = env(); const f = fakeRun('submitted', true);
    await expect(runOrder(e.file, { ...e.opts, run: f.run })).rejects.toThrow(/哈希/);
    expect(existsSync(join(e.customRoot, 'thunder-monk'))).toBe(false);
  });
  it('镜像检查失败时 dry-run 也报错', async () => {
    const e = env();
    await expect(runOrder(e.file, { ...e.opts, dryRun: true, checkImage: () => { throw new Error('镜像旧了'); } })).rejects.toThrow(/镜像旧了/);
  });
});
