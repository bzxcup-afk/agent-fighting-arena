import { describe, expect, it } from 'vitest';
import type { LadderMatch, LadderState } from '../../../packages/eval/src/ladder';
import { ladderHistory, ladderHref, ladderReplayHref } from '../src/ladder-model';

const match = (seq: number, roundId: number | null, at: string) =>
  ({ id: String(seq), seq, roundId, at }) as LadderMatch;
const state = (...matches: LadderMatch[]): LadderState => ({
  version: 2, rules: 'rules-0.8', defaultFormat: 'bo3', roundCount: 3, updatedAt: '', entries: [], matches,
});

describe('天梯战绩来源', () => {
  it('最新官方轮次与旧存档的本地战绩并存，包括同序号的记录', () => {
    const first = match(1, 1, '2026-12-11T01:00:00.000Z');
    const second = match(2, 2, '2026-12-11T03:00:00.000Z');
    const third = match(3, 3, '2026-12-11T04:00:00.000Z');
    const local = match(2, null, '2026-12-11T02:00:00.000Z');
    const official = state(first, second, third);
    const sandbox = { state: state(first, local), baseSeq: 1, baseId: 'old' };
    expect(ladderHistory(official, sandbox)).toEqual([
      { match: third, local: false }, { match: second, local: false }, { match: local, local: true }, { match: first, local: false },
    ]);
    expect(ladderHistory(official, null).map(row => row.match)).toEqual([third, second, first]);
    expect(sandbox.state.matches).toEqual([first, local]);
  });

  it('回放 URL 分开记录赛果来源与返回的轮次筛选', () => {
    const params = new URLSearchParams(ladderReplayHref('2', 1, false, 'local', '2'));
    expect(params.get('ladderSource')).toBe('official');
    expect(params.get('board')).toBe('local');
    expect(params.get('round')).toBe('2');
    expect(new URLSearchParams(ladderReplayHref('2', 1, true)).get('ladderSource')).toBe('sandbox');
    expect(ladderHref('history', 'local', '2')).toContain('round=2');
  });
});
