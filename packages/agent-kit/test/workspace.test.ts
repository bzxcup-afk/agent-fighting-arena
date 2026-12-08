import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initWorkspace, Workspace, DEFAULT_LIMITS } from '../src/workspace';
import { KitError } from '../src/errors';
import { tmpWs, writePool } from './fixtures';
import { LATEST_RULES } from '@arena/sim';

const code = (f: () => unknown) => { try { f(); } catch (e) { return (e as KitError).code; } return null; };

describe('工作区', () => {
  it('初始化写出 state.json，限额为 spec 初值', () => {
    const { ws } = tmpWs({ now: 1000 });
    const s = ws.state();
    expect(s.limits).toEqual(DEFAULT_LIMITS);
    expect(s.used).toEqual({ spar: 0, preview: 0, build: 0 });
    expect(s.createdAt).toBe(1000);
    expect(s.submitted).toBeNull();
    expect(existsSync(join(ws.root, '.arena', 'state.json'))).toBe(true);
  });

  it('规则版本：新工作区缺省为最新规则，S3 之前的旧工作区按 rules-0.5', () => {
    const { ws } = tmpWs();
    expect(ws.rules()).toBe(LATEST_RULES);
    const f = join(ws.root, '.arena', 'state.json');
    const { rules: _r, ...old } = JSON.parse(readFileSync(f, 'utf8'));
    writeFileSync(f, JSON.stringify(old));
    expect(ws.rules()).toBe('rules-0.5');
  });

  it('限额字段为 undefined 时保留缺省值', () => {
    const { root } = tmpWs();
    expect(initWorkspace(join(root, 'u'), { limits: { spar: undefined } as never }).state().limits.spar).toBe(50);
  });

  it('同一目录不能初始化两次；没初始化的目录不能打开', () => {
    const { ws, root } = tmpWs();
    expect(code(() => initWorkspace(ws.root))).toBe('bad_input');
    expect(code(() => Workspace.open(join(root, 'nope')))).toBe('not_found');
  });

  it('扣费：不足时整次拒绝、不扣；refund 退回', () => {
    const { ws } = tmpWs({ limits: { spar: 5 } });
    ws.charge('spar', 3);
    expect(code(() => ws.charge('spar', 3))).toBe('quota');
    expect(ws.state().used.spar).toBe(3);
    ws.refund('spar', 1);
    expect(ws.status().remaining.spar).toBe(3);
  });

  it('墙钟超时后任何扣费都拒绝', () => {
    let t = 0;
    const { ws } = tmpWs({ now: 0, limits: { wallMs: 100 } });
    const w = Workspace.open(ws.root, () => t);
    t = 101;
    expect(code(() => w.charge('build', 1))).toBe('quota');
    expect(w.status().remainingMs).toBe(0);
  });

  it('角色 id：非法或与陪练同名都拒绝，不在工作区外建目录', () => {
    const { ws } = tmpWs();
    for (const bad of ['../x', 'A', '', 'a', 'x/y', 'spar-zoner', 'paper-crane', 'a'.repeat(33)]) {
      expect(code(() => ws.fighterDir(bad)), bad).toBe('bad_input');
    }
    expect(ws.fighterDir('my-fighter')).toBe(join(ws.root, 'fighters', 'my-fighter'));
    expect(code(() => ws.fighterDir('ghost', { mustExist: true }))).toBe('not_found');
  });

  it('日志按行追加 JSON，带时间', () => {
    const { ws } = tmpWs();
    ws.log({ tool: 'arena_status', args: {}, ok: true, summary: 'x' });
    ws.log({ tool: 'arena_build', args: { id: 'a' }, ok: false, summary: 'y' });
    const lines = readFileSync(join(ws.root, '.arena', 'log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(lines.map(l => l.tool)).toEqual(['arena_status', 'arena_build']);
    expect(typeof lines[0].t).toBe('number');
  });
});

describe('练习池', () => {
  const tmp = () => mkdtempSync(join(tmpdir(), 'wsp-'));
  it('造角色工作区：记下池 id、目录、哈希、类型；pool() 读得出', () => {
    const root = tmp();
    const pool = writePool(join(root, 'pool'), { id: 'pool-a' });
    const ws = initWorkspace(join(root, 'ws'), { practice: { dir: pool } });
    const s = ws.state();
    expect(s.practice).toMatchObject({ id: 'pool-a', kind: 'fighter' });
    expect(s.practice!.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(ws.pool()!.manifest.entries).toHaveLength(3);
  });
  it('不给池：state 里没有 practice 键，pool() 为 null；旧工作区（无该字段）照常打开', () => {
    const root = tmp();
    const ws = initWorkspace(join(root, 'ws'));
    expect('practice' in ws.state()).toBe(false);
    expect(ws.pool()).toBeNull();
  });
  it('造角色工作区配 brain 池：拒绝，且不留下半成品工作区', () => {
    const root = tmp();
    const pool = writePool(join(root, 'pool'), { kind: 'brain' });
    expect(() => initWorkspace(join(root, 'ws'), { practice: { dir: pool } })).toThrow(/brain.*fighter|fighter.*brain/);
    expect(existsSync(join(root, 'ws'))).toBe(false);
  });
  it('池在尝试中途被改（增删条目、改清单）：pool() 报错而不是换对手', () => {
    const root = tmp();
    const pool = writePool(join(root, 'pool'));
    const ws = initWorkspace(join(root, 'ws'), { practice: { dir: pool } });
    const f = join(pool, 'pool.json');
    const m = JSON.parse(readFileSync(f, 'utf8'));
    writeFileSync(f, JSON.stringify({ ...m, entries: m.entries.slice(1) }));
    expect(() => ws.pool()).toThrow(/不一致/);
  });
  it('practice-NN 不能当自己的角色 id', () => {
    const { ws } = tmpWs();
    expect(() => ws.fighterDir('practice-01')).toThrow(/重名|保留/);
    expect(() => ws.fighterDir('practice-ab')).not.toThrow();
  });
});
