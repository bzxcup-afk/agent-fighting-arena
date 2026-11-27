import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { callTool, TOOLS, type Ctx } from '../src/tools';
import { fakeBuilder, tmpWs, writeBuilt } from './fixtures';

const REPO = resolve(import.meta.dirname, '../../..');
const ctx = (): Ctx => { const t = tmpWs(); return { ws: t.ws, repoRoot: REPO, fightersRoot: t.fightersRoot, builder: fakeBuilder }; };
const logs = (c: Ctx) => readFileSync(join(c.ws.root, '.arena', 'log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));

describe('工具表', () => {
  it('名字与 spec §8.1 本期范围一致', () => {
    expect(TOOLS.map(t => t.name)).toEqual(['arena_get_spec', 'arena_list_roster', 'arena_scaffold_fighter', 'arena_validate', 'arena_build', 'arena_spar', 'arena_submit', 'arena_status']);
  });
  it('完整流程：scaffold → build → validate → spar → submit → status', async () => {
    const c = ctx();
    await callTool(c, 'arena_scaffold_fighter', { id: 'aa', name: '甲' });
    // 假构建器写的是合成帧表，所以把模板的 moves.json 换成配套的合成招式（真实模板在集成测试里验证）
    writeBuilt(c.ws.fighterDir('aa'));
    expect(await callTool(c, 'arena_build', { id: 'aa' })).toMatchObject({ ok: true });
    expect(await callTool(c, 'arena_spar', { id: 'aa', opponent: 'spar-counter', n: 1 })).toMatchObject({ opponent: 'spar-counter' });
    expect(await callTool(c, 'arena_submit', { id: 'aa' })).toMatchObject({ id: 'aa' });
    expect(await callTool(c, 'arena_status', {})).toMatchObject({ used: { spar: 1, build: 1 } });
    expect(logs(c).map(l => l.tool)).toEqual(['arena_scaffold_fighter', 'arena_build', 'arena_spar', 'arena_submit', 'arena_status']);
  }, 180_000);
  it('参数错误与执行错误都记日志，ok=false', async () => {
    const c = ctx();
    await expect(callTool(c, 'arena_spar', { id: 'aa', opponent: 'spar-zoner', n: 'x' })).rejects.toMatchObject({ code: 'bad_input' });
    await expect(callTool(c, 'arena_validate', { id: 'ghost' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(callTool(c, 'arena_nope', {})).rejects.toMatchObject({ code: 'not_found' });
    expect(logs(c).map(l => [l.tool, l.ok])).toEqual([['arena_spar', false], ['arena_validate', false], ['arena_nope', false]]);
  });
});
