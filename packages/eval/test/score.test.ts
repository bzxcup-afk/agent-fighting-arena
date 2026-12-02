import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { modelScores, seededRandom, subScores, workScores } from '../src/score';
import type { AttemptRow } from '../src/campaign';
import { reportMarkdown } from '../src/report';

const W = (key: string, contestant: string | null) => ({ key, kind: contestant ? 'entry' : 'anchor', contestant, task: 't', attempt: 1, dir: '', fighterId: key }) as const;
const M = (p1: string, p2: string, winner: 0 | 1 | null, i: number) => ({ index: i, p1, p2, winner, reason: 'match', wins: [0, 0], frames: 1, stats: null, error: null, replayFile: null }) as const;

describe('评分', () => {
  const works = [W('a/t/a1', 'A'), W('a/t/a2', 'A'), W('b/t/a1', 'B'), W('anchor/x', null)];
  const results = [
    M('a/t/a1', 'b/t/a1', 0, 0), M('b/t/a1', 'a/t/a1', 1, 1),   // a1 两边都赢 b1
    M('a/t/a2', 'b/t/a1', null, 2), M('b/t/a1', 'a/t/a2', null, 3), // a2 与 b1 两平
    M('a/t/a1', 'anchor/x', 1, 4), M('anchor/x', 'a/t/a1', 0, 5),  // a1 两负锚点
  ];
  it('作品得分率：胜 1、平 0.5；出错场不计', () => {
    const s = Object.fromEntries(workScores(works as never, [...results, { ...M('a/t/a1', 'b/t/a1', 0, 6), error: 'x' }] as never).map(w => [w.key, w]));
    expect(s['a/t/a1']!.played).toBe(4);
    expect(s['a/t/a1']!.rate).toBe(0.5);
    expect(s['a/t/a2']!.rate).toBe(0.5);
    expect(s['b/t/a1']!.rate).toBe(0.25);
  });
  it('仅跨模型对局：同模型、锚点之外', () => {
    const s = Object.fromEntries(workScores(works as never, results as never).map(w => [w.key, w]));
    expect(s['a/t/a1']!.vsCrossModel).toEqual({ played: 2, rate: 1 });
  });
  it('模型主分 = 其作品得分率的平均；区间包含均值；同种子可复现；0 个作品为 null', () => {
    const a = modelScores([...works, W('c/t/a1', 'C')] as never, results as never, { iterations: 500, seed: 7 });
    const A = a.find(x => x.contestant === 'A')!;
    expect(A.works).toBe(2);
    expect(A.mean).toBeCloseTo(0.5, 10);
    expect(A.ci![0]).toBeLessThanOrEqual(A.mean!);
    expect(A.ci![1]).toBeGreaterThanOrEqual(A.mean!);
    expect(modelScores(works as never, results as never, { iterations: 500, seed: 7 })).toEqual(modelScores(works as never, results as never, { iterations: 500, seed: 7 }).map(x => x));
    const C = a.find(x => x.contestant === 'C')!;
    expect(C.works).toBe(0);
    expect(C.mean).toBeNull();
    expect(C.ci).toBeNull();
  });
  it('一个作品都没报上的参赛配置也列出（主分为 null）', () => {
    const a = modelScores(works as never, results as never, { iterations: 100, seed: 7, contestants: ['A', 'B', 'D'] });
    expect(a.map(x => x.contestant)).toEqual(['A', 'B', 'D']);
    expect(a[2]).toMatchObject({ works: 0, mean: null, ci: null, crossModelMean: null });
  });
  it('自助法以作品为单位：多打几倍重复场次不会把区间算窄', () => {
    // A 的两个作品：a1 全胜、a2 全负 → 作品之间差异很大；每对只打 2 场还是 200 场，区间都应接近 [0, 1]
    const rs = (k: number) => Array.from({ length: k }, (_, j) => [
      M('a/t/a1', 'b/t/a1', 0, 4 * j), M('b/t/a1', 'a/t/a1', 1, 4 * j + 1),
      M('a/t/a2', 'b/t/a1', 1, 4 * j + 2), M('b/t/a1', 'a/t/a2', 0, 4 * j + 3),
    ]).flat();
    const width = (k: number) => { const c = modelScores(works as never, rs(k) as never, { iterations: 2000, seed: 1 }).find(x => x.contestant === 'A')!.ci!; return c[1] - c[0]; };
    expect(width(1)).toBeGreaterThan(0.9);
    expect(width(100)).toBeGreaterThan(0.9);
  });
  it('报告：主分表写样本数与区间，没有作品写"无"，列出报名但无对局的作品', () => {
    const md = reportMarkdown({
      name: 'c1', works: [...works, W('c/t/a1', 'C')] as never, own: results as never, generic: null,
      models: modelScores([...works, W('c/t/a1', 'C')] as never, results as never, { iterations: 200, seed: 7, contestants: ['A', 'B', 'D'] }),
      sub: [], pricingSource: null,
    });
    expect(md).toContain('| A | 2 | 50.0%');
    expect(md).toMatch(/\| D \| 0 \| 无 \| 无 \| 无 \|/);
    expect(md).toContain('c/t/a1');
    expect(md).toContain('报名但无对局');
  });
  it('报告：用了练习池就写明它是实验条件；没用池时报告里没有这一行', () => {
    const input = { name: 'c1', works: works as never, own: results as never, generic: null, models: [], sub: [], pricingSource: null };
    expect(reportMarkdown(input)).not.toContain('练习池');
    expect(reportMarkdown({ ...input, practice: null })).not.toContain('练习池');
    const md = reportMarkdown({ ...input, practice: 'fighter-pool-1' });
    expect(md).toContain('练习池：fighter-pool-1');
    expect(md).toContain('不能直接比较');
  });
  it('seededRandom 确定', () => {
    const r1 = seededRandom(3), r2 = seededRandom(3);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);
  });
});

/** 假尝试工作区：attempt.json、log.jsonl（arena_build 记录）、可选对练记录 */
function attemptWs(root: string, name: string, status: string, o: { builds?: ('ok' | 'fail')[]; spar?: (0 | 1)[]; tokens?: [number, number]; defaultBody?: boolean } = {}) {
  const ws = join(root, name);
  mkdirSync(join(ws, '.arena'), { recursive: true });
  writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({
    status, usage: { inputTokens: o.tokens?.[0] ?? 0, outputTokens: o.tokens?.[1] ?? 0, costUsd: 99, model: null, turns: 1 },
    submission: status === 'submitted' ? { id: 'x', hash: 'h', defaultBody: o.defaultBody ?? false } : null,
  }));
  writeFileSync(join(ws, '.arena', 'log.jsonl'), (o.builds ?? []).map(r => JSON.stringify({ tool: 'arena_build', ok: true, result: r })).join('\n') + '\n');
  if (o.spar) {
    mkdirSync(join(ws, 'runs'), { recursive: true });
    // 第 i 场（从 0 起）本方在 side = i % 2；won=1 → winner 等于本方那一边
    o.spar.forEach((won, i) => {
      const side = i % 2;
      writeFileSync(join(ws, 'runs', `spar-${String(i + 1).padStart(3, '0')}-spar-zoner.json`), JSON.stringify({ result: { winner: won ? side : 1 - side } }));
    });
  }
  return ws;
}

describe('分项分', () => {
  const root = mkdtempSync(join(tmpdir(), 'sub-'));
  // 12 场对练：前 5 场 1 胜，后 5 场 4 胜
  const spar: (0 | 1)[] = [1, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1];
  const rows: AttemptRow[] = [
    { contestant: 'A', task: 't', attempt: 1, workspace: attemptWs(root, 'a1', 'submitted', { builds: ['fail', 'ok', 'fail', 'ok'], spar, tokens: [100, 10], defaultBody: true }), status: 'submitted' },
    { contestant: 'A', task: 't', attempt: 2, workspace: attemptWs(root, 'a2', 'timeout', { builds: ['ok'], tokens: [200, 20] }), status: 'timeout' },
    { contestant: 'A', task: 't', attempt: 3, workspace: attemptWs(root, 'a3', 'host_error'), status: 'host_error' },
  ];
  const cfg = { contestants: [{ id: 'A', host: 'grok' as const, model: 'm' }] };
  it('有效率、结局分布、失败构建、token、调参增益；没有价目表时成本为 null（不用 CLI 自报）', () => {
    const [s] = subScores(rows, cfg as never);
    expect(s).toMatchObject({
      contestant: 'A', attempts: 3, submitted: 1, validRate: 1 / 3,
      outcomes: { submitted: 1, timeout: 1, host_error: 1 }, failedBuilds: 2, defaultBodyRate: 1,
      tokens: { input: 300, output: 30 }, costUsd: null,
    });
    expect(s!.tuningGain).toBeCloseTo(0.6, 10);
  });
  it('有价目表时按 token 换算成本', () => {
    const [s] = subScores(rows, cfg as never, { pricing: { m: { inputPerM: 1, outputPerM: 10 } } });
    expect(s!.costUsd).toBeCloseTo(300 / 1e6 + 300 / 1e6, 12);
  });
  it('对练不足 10 场时调参增益为 null；中断的尝试也算分母', () => {
    const r2: AttemptRow[] = [{ contestant: 'A', task: 't', attempt: 1, workspace: attemptWs(root, 'b1', 'submitted', { spar: [1, 1, 1] }), status: 'submitted' },
      { contestant: 'A', task: 't', attempt: 2, workspace: join(root, 'b2-none'), status: 'interrupted' }];
    mkdirSync(join(root, 'b2-none'), { recursive: true });
    const [s] = subScores(r2, cfg as never);
    expect(s!.tuningGain).toBeNull();
    expect(s!.validRate).toBe(0.5);
    expect(s!.outcomes).toEqual({ submitted: 1, interrupted: 1 });
  });
});
