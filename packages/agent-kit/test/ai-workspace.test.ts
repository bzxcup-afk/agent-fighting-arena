import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initWorkspace, AI_FIGHTER_ID } from '../src/workspace';
import { callTool, toolsFor, AI_DISABLED_TOOLS } from '../src/tools';
import { writeRoster } from './fixtures';
import { isFresh } from '../src/check';

export function aiWs() {
  const root = mkdtempSync(join(tmpdir(), 'aiws-'));
  const fightersRoot = writeRoster(root);
  const ws = initWorkspace(join(root, 'ws'), { ai: { fighter: 'paper-crane', fightersRoot } });
  return { ws, fightersRoot, ctx: { ws, fightersRoot } as never };
}

describe('AI 工作区', () => {
  it('初始化时拷入公共角色（含构建产物，保留修改时间），状态里记题型', () => {
    const { ws, fightersRoot } = aiWs();
    const d = join(ws.root, 'fighters', AI_FIGHTER_ID);
    for (const f of ['build.py', 'moves.json', 'out/frames.json', 'out/report.json']) {
      expect(readFileSync(join(d, f), 'utf8')).toBe(readFileSync(join(fightersRoot, 'paper-crane', f), 'utf8'));
    }
    // 构建产物必须算"新鲜"：对练不会要求先构建
    expect(isFresh(d)).toBe(true);
    expect(statSync(join(d, 'out/frames.json')).mtimeMs).toBeGreaterThanOrEqual(statSync(join(d, 'moves.json')).mtimeMs);
    expect(existsSync(join(d, 'DESIGN.md'))).toBe(false);
    expect(ws.state().task).toEqual({ kind: 'ai', fighter: 'paper-crane', id: AI_FIGHTER_ID });
  });

  it('公共角色不存在或没有构建产物：报错', () => {
    const root = mkdtempSync(join(tmpdir(), 'aiws-'));
    const fightersRoot = writeRoster(root);
    expect(() => initWorkspace(join(root, 'ws'), { ai: { fighter: 'nobody', fightersRoot } })).toThrow(/公共角色/);
  });

  it('工具列表里没有建角色、构建、Blender、预览；直接调用报"本题只写 AI"', async () => {
    const { ws, ctx } = aiWs();
    const names = toolsFor(ws).map(t => t.name);
    for (const n of AI_DISABLED_TOOLS) expect(names).not.toContain(n);
    expect(names).toEqual(expect.arrayContaining(['arena_get_spec', 'arena_read_file', 'arena_write_file', 'arena_spar', 'arena_submit', 'arena_status']));
    await expect(callTool(ctx, 'arena_build', { id: AI_FIGHTER_ID })).rejects.toThrow(/本题只写 AI/);
  });

  it('AI 工作区只能写 brain.js、manifest.json、DESIGN.md', async () => {
    const { ctx } = aiWs();
    await callTool(ctx, 'arena_write_file', { id: AI_FIGHTER_ID, path: 'brain.js', content: 'export default {}' });
    await expect(callTool(ctx, 'arena_write_file', { id: AI_FIGHTER_ID, path: 'moves.json', content: '{}' })).rejects.toThrow(/只能写 brain\.js、manifest\.json、DESIGN\.md/);
    await expect(callTool(ctx, 'arena_write_file', { id: AI_FIGHTER_ID, path: 'build.py', content: '' })).rejects.toThrow(/只能写/);
  });

  it('普通工作区不受影响：工具齐全', () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-'));
    const ws = initWorkspace(join(root, 'ws'));
    expect(toolsFor(ws).map(t => t.name)).toEqual(expect.arrayContaining([...AI_DISABLED_TOOLS]));
  });
});
