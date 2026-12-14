import { describe, it, expect } from 'vitest';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { runAttempt } from '@arena/agent-kit';
import { antigravityGlobalLeaks, assertHostIsolation, instructionFilesAbove, planCampaign, runCampaign } from '../src/campaign';
import { writePoolFor } from './fixtures';

type RunOpts = Parameters<typeof runAttempt>[0];
const cfg = (root: string) => ({
  name: 'c1', root,
  contestants: [{ id: 'a@grok', host: 'grok' as const, model: 'm1', effort: 'xhigh' }, { id: 'b@claude', host: 'claude' as const, model: 'm2' }],
  tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }], attempts: 3, maxTurns: 300, hours: 3,
});
/** 假 runAttempt：建工作区、写 attempt.json；failOn 为第几次调用时只建目录然后抛错（模拟中断） */
function fakeRun(failOn?: number) {
  const calls: RunOpts[] = [];
  const run = (async (o: RunOpts) => {
    calls.push(o);
    const ws = resolve(o.outRoot, `${o.host}-a${o.attempt}`);
    mkdirSync(join(ws, '.arena'), { recursive: true });
    if (calls.length === failOn) throw new Error('电脑重启了');
    const r = { host: o.host, model: o.model ?? null, workspace: ws, status: 'submitted', exitCode: 0, startedAt: 0, endedAt: 1,
      usage: { inputTokens: 1, outputTokens: 1, costUsd: null, model: null, turns: 1 }, nonArenaToolCalls: [], submission: null };
    writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify(r));
    return r;
  }) as unknown as typeof runAttempt;
  return { run, calls };
}

describe('战役运行', () => {
  it('展开计划：2 个参赛 × 1 题 × 3 次 = 6 行，全部 pending', () => {
    const rows = planCampaign(cfg(mkdtempSync(join(tmpdir(), 'camp-'))));
    expect(rows).toHaveLength(6);
    expect(rows.every(r => r.status === 'pending')).toBe(true);
  });
  it('参赛配置自己的 attempts 覆盖战役的 attempts', () => {
    const c = cfg(mkdtempSync(join(tmpdir(), 'camp-')));
    const rows = planCampaign({ ...c, contestants: [c.contestants[0]!, { ...c.contestants[1]!, attempts: 1 }] });
    expect(rows.map(r => `${r.contestant}#${r.attempt}`)).toEqual(['a@grok#1', 'a@grok#2', 'a@grok#3', 'b@claude#1']);
  });
  it('工作区固定战役的 rules 与 balance（ACTIVE_BALANCE 升级后追加尝试仍按战役版本）', async () => {
    const c = { ...cfg(mkdtempSync(join(tmpdir(), 'camp-'))), rules: 'rules-0.9' as const, balance: 'bal-6' };
    const { run, calls } = fakeRun();
    await runCampaign(c, { run });
    expect(calls[0]).toMatchObject({ rules: 'rules-0.9', balance: 'bal-6' });
    const d = cfg(mkdtempSync(join(tmpdir(), 'camp-')));
    const other = fakeRun();
    await runCampaign(d, { run: other.run });
    expect(other.calls[0]!.balance).toBeUndefined();
  });
  it('依次运行全部尝试，参数与配置一致，写出 campaign.json', async () => {
    const c = cfg(mkdtempSync(join(tmpdir(), 'camp-')));
    const { run, calls } = fakeRun();
    const rows = await runCampaign(c, { run });
    expect(calls).toHaveLength(6);
    expect(calls[0]).toMatchObject({ host: 'grok', model: 'm1', effort: 'xhigh', attempt: 1, maxTurns: 300, wallMs: 3 * 3_600_000 });
    expect(calls[0]!.outRoot).toBe(join(c.root, 'runs', 'campaigns', 'c1', 'a@grok', 't'));
    expect(rows.every(r => r.status === 'submitted')).toBe(true);
    expect(JSON.parse(readFileSync(join(c.root, 'runs', 'campaigns', 'c1', 'campaign.json'), 'utf8'))).toHaveLength(6);
  });
  it('续跑：中断的尝试记为 interrupted、不重跑；已完成的不重跑；其余继续', async () => {
    const c = cfg(mkdtempSync(join(tmpdir(), 'camp-')));
    const first = fakeRun(3);
    await expect(runCampaign(c, { run: first.run })).rejects.toThrow(/重启/);
    expect(first.calls).toHaveLength(3);
    const second = fakeRun();
    const rows = await runCampaign(c, { run: second.run });
    expect(second.calls.map(x => `${x.host}-a${x.attempt}`)).toEqual(['claude-a1', 'claude-a2', 'claude-a3']);
    expect(rows.find(r => r.contestant === 'a@grok' && r.attempt === 3)!.status).toBe('interrupted');
  });
  it('dryRun 不调用；only 只跑指定参赛配置', async () => {
    const c = cfg(mkdtempSync(join(tmpdir(), 'camp-')));
    const a = fakeRun();
    await runCampaign(c, { run: a.run, dryRun: true });
    expect(a.calls).toHaveLength(0);
    const b = fakeRun();
    await runCampaign(c, { run: b.run, only: 'b@claude' });
    expect(b.calls.every(x => x.host === 'claude')).toBe(true);
    expect(existsSync(join(c.root, 'runs', 'campaigns', 'c1', 'a@grok'))).toBe(false);
  });
  it('模型还是占位符（<…>）时拒绝运行，dryRun 照常', async () => {
    const c = { ...cfg(mkdtempSync(join(tmpdir(), 'camp-'))), contestants: [{ id: 'a@grok', host: 'grok' as const, model: '<待确认>' }] };
    const { run, calls } = fakeRun();
    await expect(runCampaign(c, { run })).rejects.toThrow(/占位/);
    expect(calls).toHaveLength(0);
    expect(await runCampaign(c, { run, dryRun: true })).toHaveLength(3);
  });
  it('workspaces 映射：直接取已有工作区，不运行', async () => {
    const root = mkdtempSync(join(tmpdir(), 'camp-'));
    const ws = join(root, 'old', 'grok-a1');
    mkdirSync(join(ws, '.arena'), { recursive: true });
    writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({ status: 'submitted' }));
    const c = { ...cfg(root), contestants: [cfg(root).contestants[0]!], attempts: 1, workspaces: { 'a@grok/t': ['old/grok-a1'] } };
    const { run, calls } = fakeRun();
    const rows = await runCampaign(c, { run });
    expect(calls).toHaveLength(0);
    expect(rows).toEqual([expect.objectContaining({ contestant: 'a@grok', attempt: 1, workspace: ws, status: 'submitted' })]);
  });
});

describe('练习池', () => {
  const aiCfg = (root: string) => ({ ...cfg(root), tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md', kind: 'ai' as const, fighter: 'paper-crane' }] });
  const campRoot = () => mkdtempSync(join(tmpdir(), 'camp-'));
  it('配了池：开跑前校验通过，每次 run 收到 practice.dir；没配池：run 的参数里没有 practice 键', async () => {
    const pool = writePoolFor(campRoot(), 'fp1', 'fighter');
    const a = fakeRun();
    await runCampaign({ ...cfg(campRoot()), practice: 'fp1' } as never, { run: a.run, practiceRoot: pool.root, anchors: [] });
    expect(a.calls).toHaveLength(6);
    expect(a.calls.every(c => c.practice?.dir === pool.dir)).toBe(true);
    const b = fakeRun();
    await runCampaign(cfg(campRoot()) as never, { run: b.run });
    expect(b.calls.every(c => !('practice' in c))).toBe(true);
    const c = fakeRun();
    await runCampaign({ ...cfg(campRoot()), practice: 'none' } as never, { run: c.run });
    expect(c.calls.every(x => !('practice' in x))).toBe(true);
  });
  it('池不存在 / 条目被改 / 类型与题型不符 / 与锚点相同：开跑前拒绝，一次尝试都没跑', async () => {
    const f = fakeRun();
    const base = { run: f.run, anchors: [] as { id: string; dir: string }[] };
    await expect(runCampaign({ ...cfg(campRoot()), practice: 'nope' } as never, { ...base, practiceRoot: campRoot() })).rejects.toThrow(/nope/);

    const tampered = writePoolFor(campRoot(), 'fp1', 'fighter');
    writeFileSync(join(tampered.dir, 'practice-01', 'brain.js'), '// tampered');
    await expect(runCampaign({ ...cfg(campRoot()), practice: 'fp1' } as never, { ...base, practiceRoot: tampered.root })).rejects.toThrow(/practice-01/);

    const wrong = writePoolFor(campRoot(), 'fp1', 'fighter');
    await expect(runCampaign({ ...aiCfg(campRoot()), practice: 'fp1' } as never, { ...base, practiceRoot: wrong.root })).rejects.toThrow(/只写 AI.*fighter/);

    const clash = writePoolFor(campRoot(), 'fp1', 'fighter');
    const anchor = join(campRoot(), 'anchor-x');
    cpSync(join(clash.dir, 'practice-02'), anchor, { recursive: true });
    await expect(runCampaign({ ...cfg(campRoot()), practice: 'fp1' } as never, { ...base, practiceRoot: clash.root, anchors: [{ id: 'x', dir: anchor }] })).rejects.toThrow(/practice-02.*锚点/);
    expect(f.calls).toHaveLength(0);
  });
  it('续跑：已有尝试记录的池与现在的池不一致（含一边有一边没有）：开跑前拒绝', async () => {
    const pool = writePoolFor(campRoot(), 'fp1', 'fighter');
    const root = campRoot();
    const ws = join(root, 'runs', 'campaigns', 'c1', 'a@grok', 't', 'grok-a1');
    mkdirSync(join(ws, '.arena'), { recursive: true });
    const old = { host: 'grok', status: 'timeout', submission: null, practice: { id: 'fp1', hash: '0'.repeat(64), kind: 'fighter' } };
    writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify(old));
    const f = fakeRun();
    await expect(runCampaign({ ...cfg(root), practice: 'fp1' } as never, { run: f.run, practiceRoot: pool.root, anchors: [] })).rejects.toThrow(/已有尝试/);
    writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({ ...old, practice: undefined }));
    await expect(runCampaign({ ...cfg(root), practice: 'fp1' } as never, { run: f.run, practiceRoot: pool.root, anchors: [] })).rejects.toThrow(/已有尝试/);
    writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({ ...old, practice: { id: 'fp1', hash: pool.hash, kind: 'fighter' } }));
    await expect(runCampaign({ ...cfg(root), practice: 'fp1' } as never, { run: f.run, practiceRoot: pool.root, anchors: [] })).resolves.toBeTruthy();
    // 没配池，但已有尝试用过池
    const root2 = campRoot();
    const ws2 = join(root2, 'runs', 'campaigns', 'c1', 'a@grok', 't', 'grok-a1');
    mkdirSync(join(ws2, '.arena'), { recursive: true });
    writeFileSync(join(ws2, '.arena', 'attempt.json'), JSON.stringify(old));
    await expect(runCampaign(cfg(root2) as never, { run: fakeRun().run })).rejects.toThrow(/已有尝试/);
  });
  it('dryRun 只展开计划，不检查池', async () => {
    const rows = await runCampaign({ ...cfg(campRoot()), practice: 'nope' } as never, { dryRun: true });
    expect(rows).toHaveLength(6);
  });
});

describe('antigravity 手动宿主的隔离检查', () => {
  it('全局规则 ~/.gemini/GEMINI.md 会注入每个对话：有就报出来；没有就是空', () => {
    const home = mkdtempSync(join(tmpdir(), 'agy-home-'));
    expect(antigravityGlobalLeaks(home)).toEqual([]);
    mkdirSync(join(home, '.gemini'), { recursive: true });
    writeFileSync(join(home, '.gemini', 'GEMINI.md'), '# 全局规则');
    expect(antigravityGlobalLeaks(home)).toEqual([join(home, '.gemini', 'GEMINI.md')]);
  });
  it('父目录里的 GEMINI.md 与 .agents 的 rules / workflows 也算说明来源', () => {
    const root = mkdtempSync(join(tmpdir(), 'agy-above-'));
    writeFileSync(join(root, 'GEMINI.md'), 'x');
    mkdirSync(join(root, '.agents', 'rules'), { recursive: true });
    mkdirSync(join(root, '.agents', 'workflows'), { recursive: true });
    const ws = join(root, 'camp', 'ws');
    mkdirSync(ws, { recursive: true });
    expect(instructionFilesAbove(ws)).toEqual(expect.arrayContaining([join(root, 'GEMINI.md'), join(root, '.agents', 'rules'), join(root, '.agents', 'workflows')]));
  });
});

describe('assertHostIsolation', () => {
  it('父目录有说明文件时报错，干净目录放行', () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    expect(() => assertHostIsolation(join(root, 'a', 'b'), ['claude'], { home: root })).not.toThrow();
    writeFileSync(join(root, 'AGENTS.md'), 'x');
    expect(() => assertHostIsolation(join(root, 'a', 'b'), ['claude'], { home: root })).toThrow(/说明文件/);
  });
  it('antigravity 全局规则只在有 antigravity 宿主时检查', () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    const home = mkdtempSync(join(tmpdir(), 'home-'));
    mkdirSync(join(home, '.gemini'));
    writeFileSync(join(home, '.gemini', 'GEMINI.md'), 'x');
    expect(() => assertHostIsolation(join(root, 'w'), ['claude'], { home })).not.toThrow();
    expect(() => assertHostIsolation(join(root, 'w'), ['antigravity'], { home })).toThrow(/Antigravity/);
  });
});
