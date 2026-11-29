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
});
