import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initWorkspace, AI_FIGHTER_ID } from '../src/workspace';
import { callTool, toolsFor, AI_DISABLED_TOOLS } from '../src/tools';
import { writePool, writeRoster } from './fixtures';
import { isFresh } from '../src/check';
import { submit, submissionHash } from '../src/submit';
import { writeFileSync as wf } from 'node:fs';
import { writeAcceptanceFiles } from '../src/acceptance';
import { resolve } from 'node:path';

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

const BRAIN = 'export function init() {} export function decide() { return { dir: 5 }; }';

describe('AI 报名', () => {
  it('拒绝 showcase 视觉档位', async () => {
    const { ws, fightersRoot } = aiWs();
    const d = join(ws.root, 'fighters', AI_FIGHTER_ID);
    wf(join(d, 'brain.js'), BRAIN);
    wf(join(d, 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: '纸鹤', visualProfile: 'showcase' }));
    await expect(submit(ws, AI_FIGHTER_ID, { fightersRoot })).rejects.toThrow(/showcase/);
    expect(ws.state().submitted).toBeNull();
  });

  it.each([{ height: 1.2 }, { tail: true }])('拒绝修改公共角色的体型 %j', async body => {
    const { ws, fightersRoot } = aiWs();
    const d = join(ws.root, 'fighters', AI_FIGHTER_ID);
    wf(join(d, 'brain.js'), BRAIN);
    wf(join(d, 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: '纸鹤', body }));
    await expect(submit(ws, AI_FIGHTER_ID, { fightersRoot })).rejects.toThrow(/不能改体型/);
    expect(ws.state().submitted).toBeNull();
  });

  it('报名目录的角色文件来自公共角色原件，brain.js 等来自工作区；不重建；记 kind=ai', async () => {
    const { ws, fightersRoot } = aiWs();
    const d = join(ws.root, 'fighters', AI_FIGHTER_ID);
    wf(join(d, 'brain.js'), BRAIN);
    wf(join(d, 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: '纸鹤·试', author: { model: 'm', host: 'h' } }));
    const s = await submit(ws, AI_FIGHTER_ID, { fightersRoot, builder: async () => { throw new Error('不应构建'); } });
    expect(s.kind).toBe('ai');
    // 合成公共角色只有 build.py、moves.json（没有 fx.json）；公共角色的 DESIGN.md 不拷进工作区与报名
    expect(s.files).toEqual(['brain.js', 'build.py', 'manifest.json', 'moves.json']);
    expect(readFileSync(join(s.dir, 'out', 'frames.json'), 'utf8')).toBe(readFileSync(join(fightersRoot, 'paper-crane', 'out', 'frames.json'), 'utf8'));
    expect(s.hash).toBe(submissionHash(s.files, s.dir, 2));
    expect(ws.state().submitted?.hash).toBe(s.hash);
  });

  it('报名不信任工作区里的角色文件：改过的 moves.json / out 不会进报名目录', async () => {
    const { ws, fightersRoot } = aiWs();
    const d = join(ws.root, 'fighters', AI_FIGHTER_ID);
    wf(join(d, 'brain.js'), BRAIN);
    wf(join(d, 'moves.json'), '{"tampered":true}');
    wf(join(d, 'out', 'frames.json'), '{"tampered":true}');
    const s = await submit(ws, AI_FIGHTER_ID, { fightersRoot });
    expect(readFileSync(join(s.dir, 'moves.json'), 'utf8')).toBe(readFileSync(join(fightersRoot, 'paper-crane', 'moves.json'), 'utf8'));
    expect(readFileSync(join(s.dir, 'out', 'frames.json'), 'utf8')).not.toContain('tampered');
  });

  it('没写 brain.js：拒绝，不冻结', async () => {
    const { ws, fightersRoot } = aiWs();
    await expect(submit(ws, AI_FIGHTER_ID, { fightersRoot })).rejects.toThrow(/brain\.js/);
    expect(ws.state().submitted).toBeNull();
  });

  it('brain.js 的 init 出错：拒绝，不冻结', async () => {
    const { ws, fightersRoot } = aiWs();
    wf(join(ws.root, 'fighters', AI_FIGHTER_ID, 'brain.js'), 'export function init() { throw new Error("boom"); } export function decide() { return { dir: 5 }; }');
    await expect(submit(ws, AI_FIGHTER_ID, { fightersRoot })).rejects.toThrow(/init 出错/);
    expect(ws.state().submitted).toBeNull();
  });

  it('id 不是 mirror：拒绝', async () => {
    const { ws, fightersRoot } = aiWs();
    await expect(submit(ws, 'other', { fightersRoot })).rejects.toThrow(/mirror/);
  });
});

describe('AI 题的说明文件', () => {
  it('TASK.md 写明只写 AI、限额 1 小时与 50 场；SKILL.md 换成 SKILL-ai.md 的内容', () => {
    const { ws } = aiWs();
    const repo = resolve(import.meta.dirname, '../../..');
    writeAcceptanceFiles(ws.root, repo, '题目正文', {}, { ai: { fighter: 'paper-crane' } });
    const task = readFileSync(join(ws.root, 'TASK.md'), 'utf8');
    expect(task).toContain('题目正文');
    expect(task).toContain('只写 AI');
    expect(task).toContain('fighters/mirror');
    expect(task).not.toContain('blender_');
    expect(readFileSync(join(ws.root, 'SKILL.md'), 'utf8')).toBe(readFileSync(join(repo, 'packages/agent-kit/SKILL-ai.md'), 'utf8'));
  });
});

describe('AI 工作区的练习池', () => {
  it('AI 工作区配 brain 池通过，配 fighter 池拒绝', () => {
    const root = mkdtempSync(join(tmpdir(), 'aiws-'));
    const fightersRoot = writeRoster(root);
    const brainPool = writePool(join(root, 'bp'), { kind: 'brain' });
    const fighterPool = writePool(join(root, 'fp'), { kind: 'fighter' });
    const ws = initWorkspace(join(root, 'ws'), { ai: { fighter: 'paper-crane', fightersRoot }, practice: { dir: brainPool } });
    expect(ws.state().practice).toMatchObject({ kind: 'brain' });
    expect(() => initWorkspace(join(root, 'ws2'), { ai: { fighter: 'paper-crane', fightersRoot }, practice: { dir: fighterPool } })).toThrow(/brain/);
  });
});
