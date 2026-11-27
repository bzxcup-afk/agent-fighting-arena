import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spar } from '../src/spar';
import { tmpWs, writeBuilt } from './fixtures';

const later = (p: string) => { const t = new Date(Date.now() + 60_000); utimesSync(p, t, t); };

describe('arena_spar', () => {
  it('打 n 场：轮换左右与起始距离，扣 n 场，存记录，汇总胜负与本方招式', async () => {
    const { ws, fightersRoot } = tmpWs();
    writeBuilt(ws.fighterDir('aa'));
    const r = await spar(ws, 'aa', 'spar-pressure', 4, { fightersRoot });
    expect(r.matches.map(m => m.side)).toEqual([0, 1, 0, 1]);
    expect(r.matches.map(m => m.startX)).toEqual([1500, 1500, 2500, 2500]);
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
