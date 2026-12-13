import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initWorkspace } from '../src/workspace';
import { entryHash } from '../src/practice';
import { resolveOpponent, spar } from '../src/spar';
import { tmpWs, writeBuilt, writePool, writeRoster } from './fixtures';

const later = (p: string) => { const t = new Date(Date.now() + 60_000); utimesSync(p, t, t); };

describe('arena_spar', () => {
  it('打 n 场：轮换左右与起始距离，扣 n 场，存记录，汇总胜负与本方招式', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const r = await spar(ws, 'aa', 'spar-pressure', 4, { fightersRoot });
    expect(r.matches.map(m => m.side)).toEqual([0, 1, 0, 1]);
    // 新工作区缺省最新规则（rules-0.8）：远档 2000
    expect(r.matches.map(m => m.startX)).toEqual([1500, 1500, 2000, 2000]);
    expect(new Set(r.matches.map(m => m.seed)).size).toBe(4);
    expect(r.record.win + r.record.loss + r.record.draw).toBe(4);
    expect(r.remainingSpar).toBe(46);
    for (const m of r.matches) {
      expect(existsSync(m.file)).toBe(true);
      expect(JSON.parse(readFileSync(m.file, 'utf8')).replay).not.toBeNull();
    }
    expect(Object.keys(r.slots).length).toBeGreaterThan(0);
  }, 120_000);

  it('第二次调用接着编号，不重复种子', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const a = await spar(ws, 'aa', 'spar-zoner', 1, { fightersRoot });
    const b = await spar(ws, 'aa', 'spar-zoner', 1, { fightersRoot });
    expect(a.matches[0]!.seed).not.toBe(b.matches[0]!.seed);
    expect(b.matches[0]!.side).toBe(1);
  }, 120_000);

  it('n 不合法、对手未知、未构建、构建过期：都拒绝且不扣费', async () => {
    const { ws, fightersRoot } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    for (const n of [0, 11, 1.5]) await expect(spar(ws, 'aa', 'spar-zoner', n, { fightersRoot })).rejects.toMatchObject({ code: 'bad_input' });
    await expect(spar(ws, 'aa', 'nobody', 1, { fightersRoot })).rejects.toMatchObject({ code: 'not_found' });
    later(join(d, 'moves.json'));
    await expect(spar(ws, 'aa', 'spar-zoner', 1, { fightersRoot })).rejects.toMatchObject({ code: 'not_built' });
    expect(ws.state().used.spar).toBe(0);
  });

  it('剩余场次不足：整次拒绝，不打一部分', async () => {
    const { ws, fightersRoot } = tmpWs({ limits: { spar: 2 } });
    writeBuilt(ws.fighterDir('aa'));
    await expect(spar(ws, 'aa', 'spar-zoner', 3, { fightersRoot })).rejects.toMatchObject({ code: 'quota' });
    expect(ws.state().used.spar).toBe(0);
  });

  it('自带 brain.js 的 init 抛错：战报里能看到 AI 问题', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'), { brain: 'export function init(){ throw new Error("坏了"); } export function decide(){ return { dir: 5 }; }' });
    const r = await spar(ws, 'aa', 'spar-zoner', 1, { fightersRoot });
    expect(r.ai.firstProblem ?? '').toMatch(/坏了|init/);
  }, 120_000);

  it('对手没有构建产物：拒绝且不扣费（先装载再扣费）', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    rmSync(join(fightersRoot, 'spar-zoner', 'out', 'frames.json'));
    await expect(spar(ws, 'aa', 'spar-zoner', 2, { fightersRoot })).rejects.toThrow();
    expect(ws.state().used.spar).toBe(0);
  });

  it('manifest.json 构建后被改坏：拒绝且不扣费', async () => {
    const { ws, fightersRoot } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'manifest.json'), '{ 坏的');
    await expect(spar(ws, 'aa', 'spar-zoner', 2, { fightersRoot })).rejects.toThrow();
    expect(ws.state().used.spar).toBe(0);
  });
});

describe('练习对手', () => {
  const poolWs = (kind: 'fighter' | 'brain' = 'fighter') => {
    const root = mkdtempSync(join(tmpdir(), 'sparp-'));
    const fightersRoot = writeRoster(join(root, 'repo'));
    const pool = writePool(join(root, 'pool'), { kind, n: 3 });
    const ws = initWorkspace(join(root, 'ws'), { practice: { dir: pool }, ...(kind === 'brain' ? { ai: { fighter: 'paper-crane', fightersRoot } } : {}) });
    return { root, ws, fightersRoot, pool };
  };

  it('fighter 池：能打池里的对手，用池里角色的身体和自带 AI；记录文件名带池编号', async () => {
    const { ws, fightersRoot } = poolWs();
    writeBuilt(ws.fighterDir('aa'));
    const r = await spar(ws, 'aa', 'practice-02', 2, { fightersRoot });
    expect(r.opponent).toBe('practice-02');
    expect(r.matches[0]!.file).toMatch(/spar-001-practice-02\.json$/);
    const rec = JSON.parse(readFileSync(r.matches[0]!.file, 'utf8'));
    expect([rec.p1.id, rec.p2.id]).toContain('practice-02');
  }, 120_000);

  it('brain 池：对手驾驶工作区题目的公共角色，AI 是池里的 brain.js；记录里没有 brain 源码', async () => {
    const { ws, fightersRoot } = poolWs('brain');
    const r = await spar(ws, 'mirror', 'practice-01', 1, { fightersRoot });
    const text = readFileSync(r.matches[0]!.file, 'utf8');
    expect(text).not.toContain('SECRET-SOURCE');
    const rec = JSON.parse(text);
    const opp = rec.p1.brain === 'practice-01' ? rec.p1 : rec.p2;
    expect(opp.brain).toBe('practice-01');
    expect(opp.id).toBe('paper-crane');
  }, 120_000);

  it('非池编号、没配池时用池编号：not_found，错误里列出可选编号，不扣费', async () => {
    const { ws, fightersRoot } = poolWs();
    writeBuilt(ws.fighterDir('aa'));
    await expect(spar(ws, 'aa', 'practice-09', 1, { fightersRoot })).rejects.toMatchObject({ code: 'not_found', message: expect.stringContaining('practice-01') });
    expect(ws.status().used.spar).toBe(0);
    const plain = tmpWs();
    writeBuilt(plain.ws.fighterDir('aa'));
    await expect(spar(plain.ws, 'aa', 'practice-01', 1, { fightersRoot: plain.fightersRoot })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('池条目被改：对练拒绝且不扣费（别的条目不受影响）', async () => {
    const { ws, fightersRoot, pool } = poolWs();
    writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(pool, 'practice-03', 'brain.js'), '// tampered');
    await expect(spar(ws, 'aa', 'practice-03', 1, { fightersRoot })).rejects.toThrow(/practice-03/);
    expect(ws.status().used.spar).toBe(0);
    await expect(spar(ws, 'aa', 'practice-01', 1, { fightersRoot })).resolves.toBeTruthy();
  }, 120_000);

  it('byOpponent 累计本角色对每个对手的战绩（跨多次调用，含陪练），场次与总数一致', async () => {
    const { ws, fightersRoot } = poolWs();
    writeBuilt(ws.fighterDir('aa'));
    await spar(ws, 'aa', 'practice-01', 2, { fightersRoot });
    await spar(ws, 'aa', 'spar-zoner', 1, { fightersRoot });
    const r = await spar(ws, 'aa', 'practice-01', 1, { fightersRoot });
    expect(Object.keys(r.byOpponent).sort()).toEqual(['practice-01', 'spar-zoner']);
    const t = r.byOpponent['practice-01']!;
    expect(t.win + t.loss + t.draw).toBe(3);
    const z = r.byOpponent['spar-zoner']!;
    expect(z.win + z.loss + z.draw).toBe(1);
    expect(r.remainingSpar).toBe(46);
  }, 180_000);

  it('没有池的工作区：byOpponent 照样有；结果字段只多这一项', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const r = await spar(ws, 'aa', 'spar-counter', 1, { fightersRoot });
    expect(Object.keys(r.byOpponent)).toEqual(['spar-counter']);
  }, 120_000);
});

describe('练习对手：记录里不带对手的策略旋钮', () => {
  it('brain 池条目带 strategy 旋钮：对练记录里对手一侧的 strategy 为空', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sparq-'));
    const fightersRoot = writeRoster(join(root, 'repo'));
    const pool = writePool(join(root, 'pool'), { kind: 'brain', n: 1 });
    const d = join(pool, 'practice-01');
    writeFileSync(join(d, 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: 'x', strategy: { secretknob: { value: 0.7, min: 0, max: 1, description: 'd' } } }));
    const m = JSON.parse(readFileSync(join(pool, 'pool.json'), 'utf8'));
    m.entries[0].hash = entryHash('brain', d);
    writeFileSync(join(pool, 'pool.json'), JSON.stringify(m));
    const ws = initWorkspace(join(root, 'ws'), { ai: { fighter: 'paper-crane', fightersRoot }, practice: { dir: pool } });
    const r = await spar(ws, 'mirror', 'practice-01', 1, { fightersRoot });
    const text = readFileSync(r.matches[0]!.file, 'utf8');
    const rec = JSON.parse(text);
    const opp = rec.p1.brain === 'practice-01' ? rec.p1 : rec.p2;
    expect(opp.strategy).toEqual({});
    expect(text).not.toContain('secretknob');
  }, 120_000);

  it('内置陪练按 bal-3 加载，rules-0.7 下才能识别为旧角色补帧', () => {
    const { ws, fightersRoot } = tmpWs();
    expect(resolveOpponent(ws, 'spar-zoner', fightersRoot).pack.fighter.balance).toBe('bal-3');
  });

  it('fighter 池支持条目级 balance 覆盖清单级 balance', () => {
    const root = mkdtempSync(join(tmpdir(), 'sparb-'));
    const fightersRoot = writeRoster(join(root, 'repo'));
    const pool = writePool(join(root, 'pool'), { kind: 'fighter', n: 2 });
    const f = join(pool, 'pool.json');
    const m = JSON.parse(readFileSync(f, 'utf8'));
    m.balance = 'bal-2';
    m.entries[0].balance = 'bal-4';
    writeFileSync(f, JSON.stringify(m));
    const ws = initWorkspace(join(root, 'ws'), { practice: { dir: pool } });
    expect(resolveOpponent(ws, 'practice-01', fightersRoot).pack.fighter.balance).toBe('bal-4');
    expect(resolveOpponent(ws, 'practice-02', fightersRoot).pack.fighter.balance).toBe('bal-2');
  });
});
