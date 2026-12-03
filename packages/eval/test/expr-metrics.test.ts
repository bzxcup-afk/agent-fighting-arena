import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attemptUsage, median, rotationTravel, sinkMm, summarizeMetrics, type WorkMetrics } from '../src/expr-metrics';


describe('sinkMm：脚踝低于站立高度多少', () => {
  it('不低于站立高度：0；抬脚不算', () => {
    expect(sinkMm([[0, 0.08, 0], [0.1, 0.3, 0]], 0.08)).toBe(0);
  });
  it('最低时低了 5 cm：50 mm', () => {
    expect(sinkMm([[0, 0.08, 0], [0, 0.03, 0], [0, 0.06, 0]], 0.08)).toBe(50);
  });
  it('空序列：0', () => {
    expect(sinkMm([], 0.08)).toBe(0);
  });
});

describe('rotationTravel：骨骼旋转的帧间变化总量（弧度）', () => {
  it('静止为 0；一根骨绕轴转 90° 约 π/2', () => {
    const id: [number, number, number, number] = [0, 0, 0, 1];
    expect(rotationTravel([[id], [id], [id]])).toBe(0);
    const h = Math.SQRT1_2;
    const r90: [number, number, number, number] = [0, 0, h, h];
    expect(rotationTravel([[id], [r90]])).toBeCloseTo(Math.PI / 2, 5);
  });
  it('q 与 -q 是同一个姿势', () => {
    expect(rotationTravel([[[0, 0, 0, 1]], [[0, 0, 0, -1]]])).toBeCloseTo(0, 6);
  });
});

describe('median', () => {
  it('奇数、偶数、空', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe('attemptUsage：从 .arena 读花费、构建、工具报错', () => {
  it('统计构建总数与失败数，数出旧镜像那类报错', () => {
    const d = mkdtempSync(join(tmpdir(), 'au-'));
    const arena = join(d, '.arena');
    mkdirSync(arena);
    writeFileSync(join(arena, 'attempt.json'), JSON.stringify({ status: 'submitted', startedAt: 0, endedAt: 600_000, usage: { turns: 50, inputTokens: 1000, outputTokens: 200, costUsd: 1.5 } }));
    writeFileSync(join(arena, 'state.json'), JSON.stringify({ used: { spar: 10, build: 3, preview: 2 } }));
    const lines = [
      { tool: 'arena_build', ok: true, summary: JSON.stringify({ ok: false }) },
      { tool: 'arena_build', ok: true, summary: JSON.stringify({ ok: true }) },
      { tool: 'arena_build', ok: false, summary: 'boom' },
      { tool: 'blender_exec', ok: false, summary: "AttributeError: module 'arena_kit' has no attribute 'legs'" },
    ];
    writeFileSync(join(arena, 'log.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n');
    writeFileSync(join(arena, 'blender.jsonl'), JSON.stringify({ err: "TypeError: add_part() got an unexpected keyword argument 'smooth'" }) + '\n');
    const u = attemptUsage(d);
    expect(u).toMatchObject({ status: 'submitted', minutes: 10, turns: 50, costUsd: 1.5, spar: 10, builds: 3, buildFailures: 2, toolErrors: 2 });
  });
});

describe('summarizeMetrics：按参赛配置分组的汇总表', () => {
  it('每组一行，列出中位数与逐件数值', () => {
    const w = (contestant: string, defaults: number, sink: number, cost: number): WorkMetrics => ({
      contestant, attempt: 1, workspace: 'w', id: 'x', defaults, mismatches: 1, sinkMaxMm: sink,
      travelPerMove: 10, keysPerMove: null, usage: { status: 'submitted', minutes: 20, turns: 60, inputTokens: 1, outputTokens: 1, costUsd: cost, spar: 5, builds: 4, buildFailures: 0, toolErrors: 0 },
    });
    const md = summarizeMetrics([w('ds-old', 15, 10, 0.1), w('ds-old', 14, 20, 0.1), w('ds-new', 3, 5, 0.2)]);
    expect(md).toMatch(/\| ds-old \| 2 \| 14\.5（15、14）/);
    expect(md).toMatch(/\| ds-new \| 1 \| 3（3）/);
  });
});
