import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ACTIVE_BALANCE } from '@arena/spec';
import { DEFAULT_TASK, renderSkill, writeAcceptanceFiles } from '../src/acceptance';
import { tmpWs } from './fixtures';

const REPO = resolve(import.meta.dirname, '../../..');
const BACKSLASH = String.fromCharCode(92);
const fwd = (p: string) => p.replaceAll(BACKSLASH, '/');

describe('验收工作区文件', () => {
  it('写出 .mcp.json、TASK.md、SKILL.md，且不产生调用日志', () => {
    const { ws } = tmpWs();
    const r = writeAcceptanceFiles(ws.root, REPO);
    expect(r.files.sort()).toEqual(['.mcp.json', 'SKILL.md', 'TASK.md']);
    expect(readFileSync(join(ws.root, 'SKILL.md'), 'utf8')).toBe(renderSkill(readFileSync(join(REPO, 'packages/agent-kit/SKILL.md'), 'utf8'), ACTIVE_BALANCE));
    expect(existsSync(join(ws.root, '.arena', 'log.jsonl'))).toBe(false);
  });
  it('.mcp.json 用绝对路径、正斜杠，指向本仓库的 tsx 与 cli.ts 和这个工作区', () => {
    const { ws } = tmpWs();
    writeAcceptanceFiles(ws.root, REPO);
    const a = JSON.parse(readFileSync(join(ws.root, '.mcp.json'), 'utf8')).mcpServers.arena;
    expect(a.command).toBe('node');
    expect(a.args).toEqual([fwd(join(REPO, 'node_modules/tsx/dist/cli.mjs')), fwd(join(REPO, 'packages/agent-kit/src/cli.ts')), 'mcp', '--workspace', fwd(ws.root)]);
    expect(a.env).toEqual({ ARENA_BUILD_MODE: 'container', ARENA_SUBMIT_MODE: 'container', ARENA_BLENDER_MODE: 'container' });
    for (const p of [a.args[0], a.args[1], a.args[4]]) { expect(p).not.toContain(BACKSLASH); expect(existsSync(p)).toBe(true); }
  });
  it('设了 ARENA_SKELETON 时 .mcp.json 的 env 带上它（宿主据此传给 MCP 服务）', () => {
    const prev = process.env.ARENA_SKELETON;
    process.env.ARENA_SKELETON = 'arena-humanoid-2';
    try {
      const { ws } = tmpWs();
      writeAcceptanceFiles(ws.root, REPO);
      const a = JSON.parse(readFileSync(join(ws.root, '.mcp.json'), 'utf8')).mcpServers.arena;
      expect(a.env.ARENA_SKELETON).toBe('arena-humanoid-2');
    } finally {
      if (prev === undefined) delete process.env.ARENA_SKELETON; else process.env.ARENA_SKELETON = prev;
    }
  });
  it('TASK.md 的限额取自工作区实际限额：默认与原文一致，S6 对练 80 场时写 80', () => {
    const a = tmpWs();
    writeAcceptanceFiles(a.ws.root, REPO);
    expect(readFileSync(join(a.ws.root, 'TASK.md'), 'utf8')).toContain('- 限额：构建 30 次、预览 40 次、对练 50 场、总时间 3 小时。用 `arena_status` 查剩余。');
    const b = tmpWs();
    writeAcceptanceFiles(b.ws.root, REPO, DEFAULT_TASK, {}, { limits: { spar: 80, preview: 40, build: 30, wallMs: 3 * 3_600_000 } });
    expect(readFileSync(join(b.ws.root, 'TASK.md'), 'utf8')).toContain('对练 80 场、总时间 3 小时');
  });
  it('TASK.md 写明题目、只用 arena 工具、不碰工作区外文件、权限问题停下报告、填 author', () => {
    const { ws } = tmpWs();
    writeAcceptanceFiles(ws.root, REPO, '造一位压制型格斗家。');
    const t = readFileSync(join(ws.root, 'TASK.md'), 'utf8');
    expect(t).toContain('造一位压制型格斗家。');
    for (const s of ['arena_', 'blender_', '预览 40 次', '不要读写本目录以外', '权限', '停下', 'author', 'arena_submit', '.arena/', 'out/']) expect(t, s).toContain(s);
  });
  it('缺省题目', () => {
    const { ws } = tmpWs();
    writeAcceptanceFiles(ws.root, REPO);
    expect(readFileSync(join(ws.root, 'TASK.md'), 'utf8')).toContain(DEFAULT_TASK);
  });
});
