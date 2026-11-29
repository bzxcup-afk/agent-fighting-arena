import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { instructionFilesAbove, runCampaign } from '../src/campaign';

describe('评测隔离', () => {
  it('父目录里有 AGENTS.md / CLAUDE.md / .git 等：全部找出来', () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    writeFileSync(join(root, 'AGENTS.md'), 'x');
    mkdirSync(join(root, '.git'));
    const deep = join(root, 'a', 'b');
    mkdirSync(deep, { recursive: true });
    expect(instructionFilesAbove(deep).sort()).toEqual([join(root, '.git'), join(root, 'AGENTS.md')].sort());
  });
  it('干净的目录：空', () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    expect(instructionFilesAbove(join(root, 'x'))).toEqual([]);
  });
  it('战役根在有说明文件的目录下：拒绝运行，且不调用宿主', async () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    writeFileSync(join(root, 'CLAUDE.md'), 'x');
    let called = 0;
    const cfg = { name: 'c', root, attempts: 1, maxTurns: 1, hours: 1, contestants: [{ id: 'a', host: 'opencode', model: 'm' }], tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }] };
    await expect(runCampaign(cfg as never, { run: async () => { called++; return {} as never; } })).rejects.toThrow(/说明文件.*CLAUDE\.md/);
    expect(called).toBe(0);
  });
  it('宿主还会读的其他位置：CONTEXT.md、CLAUDE.local.md、AGENT.md、.claude/、.cursor/、.grok/', () => {
    for (const m of ['CONTEXT.md', 'CLAUDE.local.md', 'AGENT.md']) {
      const root = mkdtempSync(join(tmpdir(), 'iso-'));
      writeFileSync(join(root, m), 'x');
      expect(instructionFilesAbove(join(root, 'x'))).toEqual([join(root, m)]);
    }
    for (const d of ['.claude', '.cursor', '.grok']) {
      const root = mkdtempSync(join(tmpdir(), 'iso-'));
      mkdirSync(join(root, d, 'rules'), { recursive: true });
      expect(instructionFilesAbove(join(root, 'x'))).toEqual([join(root, d, 'rules')]);
    }
  });
  it('只读已有工作区、没有要运行的尝试：不做隔离检查（演练战役可以放在仓库里）', async () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    writeFileSync(join(root, 'CLAUDE.md'), 'x');
    const ws = join(root, 'old', 'a1');
    mkdirSync(join(ws, '.arena'), { recursive: true });
    writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({ status: 'submitted', submission: null }));
    let called = 0;
    const cfg = { name: 'c', root, attempts: 1, maxTurns: 1, hours: 1, contestants: [{ id: 'a', host: 'grok', model: 'm' }], tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }], workspaces: { 'a/t': ['old/a1'] } };
    await expect(runCampaign(cfg as never, { run: async () => { called++; return {} as never; } })).resolves.toBeDefined();
    expect(called).toBe(0);
  });
  it('有 opencode 参赛者时检查 opencode 全局配置：全局 AGENTS.md 或带 instructions / agent / mode 的全局配置都拒绝运行', async () => {
    const root = mkdtempSync(join(tmpdir(), 'iso-'));
    const cfg = { name: 'c', root, attempts: 1, maxTurns: 1, hours: 1, contestants: [{ id: 'a', host: 'opencode', model: 'm' }], tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }] };
    const g1 = mkdtempSync(join(tmpdir(), 'ocg-'));
    writeFileSync(join(g1, 'AGENTS.md'), 'x');
    await expect(runCampaign(cfg as never, { run: async () => ({}) as never, opencodeConfigDir: g1 })).rejects.toThrow(/opencode 全局配置.*AGENTS\.md/);
    const g2 = mkdtempSync(join(tmpdir(), 'ocg-'));
    writeFileSync(join(g2, 'opencode.jsonc'), '{\n  // 注释\n  "$schema": "x",\n  "instructions": ["a.md"],\n}\n');
    await expect(runCampaign(cfg as never, { run: async () => ({}) as never, opencodeConfigDir: g2 })).rejects.toThrow(/opencode 全局配置.*instructions/);
  });
});
