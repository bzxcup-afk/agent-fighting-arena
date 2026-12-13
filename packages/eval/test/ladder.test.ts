import { describe, expect, it } from 'vitest';
import { challengeLadder, debutLadder, initLadder, isFloorFighter, reseedLadder, sweepLadder, syncLadder, type ChallengeOptions, type LadderFighter } from '../src/ladder';

const at = '2026-12-11T00:00:00.000Z';
const fighter = (key: string): LadderFighter => ({
  key, name: key, model: null, season: null,
  resource: { base: `/fighters/${key}/`, files: [], balance: null, brain: 'self', packHash: key, brainHash: key, strategy: {} },
});
const setup = () => initLadder(['a', 'b', 'c'].map(fighter), 'rules-0.8', at);
const settings: Omit<ChallengeOptions, 'run'> = { at, seed: 17, delay: 10, startX: 1500, maxFrames: 25000, engine: null };

describe('天梯', () => {
  it('只执行一场按种子站位的对局，挑战成功交换双方名次', async () => {
    const state = setup();
    const result = await challengeLadder(state, 'c', 'a', {
      ...settings, run: async (p1, p2, seed) => {
        expect([p1.key, p2.key, seed]).toEqual(['a', 'c', 17]);
        return { winner: 0, wins: [2, 1], checkpoint: 'ok' };
      },
    });
    expect(result.bestOf).toBe(3);
    expect(result.games.map(game => game.p1)).toEqual(['defender']);
    expect(result).toMatchObject({ challengerResource: fighter('c').resource, defenderResource: fighter('a').resource });
    expect(result.score).toEqual([1, 2]);
    expect(state.entries.map(entry => entry.key)).toEqual(['a', 'b', 'c']);

    await challengeLadder(state, 'c', 'a', {
      ...settings, seed: 18, run: async (p1, p2) => {
        expect([p1.key, p2.key]).toEqual(['c', 'a']);
        return { winner: 0, wins: [2, 0], checkpoint: 'ok' };
      },
    });
    expect(state.entries.map(entry => [entry.key, entry.rank])).toEqual([['c', 1], ['b', 2], ['a', 3]]);
    expect(state.entries[0]).toMatchObject({ wins: 1, losses: 1, challengeWins: 1, challengeTotal: 2, peakRank: 1, lastDelta: 2, streak: 1 });
    expect(state.entries[2]).toMatchObject({ defenseWins: 1, defenseTotal: 2, peakRank: 1, lastDelta: -2, streak: -1 });
  });

  it('三回合后无人两胜就保留比分和榜位，平局不重赛', async () => {
    const state = setup();
    let calls = 0;
    const result = await challengeLadder(state, 'c', 'a', {
      ...settings, run: async () => { calls++; return { winner: null, wins: [0, 1], checkpoint: 'ok' }; },
    });
    expect(result).toMatchObject({ score: [1, 0], winner: 'draw', swapped: false });
    expect(calls).toBe(1);
    expect(result.games).toHaveLength(1);
    expect(state.entries[2]).toMatchObject({ rank: 3, wins: 0, draws: 1, gameWins: 1, challengeTotal: 1, streak: 0 });
    expect(state.entries[0]).toMatchObject({ rank: 1, wins: 0, draws: 1, defenseTotal: 1, streak: 0 });
  });

  it('自底向上让获胜者继续向上，更新资源不改已有排名和日志', async () => {
    const state = setup();
    const result = await sweepLadder(state, 'up', (challenger, defender, roundId) =>
      challengeLadder(state, challenger, defender, {
        ...settings, roundId, run: async p1 => ({ winner: p1.key === 'c' ? 0 : 1, wins: p1.key === 'c' ? [2, 0] : [0, 2], checkpoint: 'ok' }),
      }));
    expect(result).toEqual({ swaps: 2, played: 2 });
    expect(state.matches.map(match => [match.challengerKey, match.defenderKey, match.roundId])).toEqual([['c', 'b', 1], ['c', 'a', 1]]);
    const c = fighter('c');
    c.resource.base = '/campaigns/new/v1/fighters/c/';
    expect(syncLadder(state, [fighter('a'), c, fighter('d')], at)).toBe(1);
    expect(state.entries.map(entry => [entry.key, entry.available])).toEqual([['c', true], ['a', true], ['b', false], ['d', true]]);
    expect(state.entries[0]).toMatchObject({ rank: 1, wins: 2, resource: c.resource });
    expect(state.matches[0]!.challengerResource.base).toBe('/fighters/c/');
  });

  it.each(['up', 'down'] as const)('向 %s 扫描时跨过不可用位置，换位仍使用真实名次', async direction => {
    const state = initLadder(['a', 'b', 'c', 'd', 'e'].map(fighter), 'rules-0.8', at);
    syncLadder(state, ['a', 'c', 'e'].map(fighter), at);
    const result = await sweepLadder(state, direction, (challenger, defender, roundId) =>
      challengeLadder(state, challenger, defender, {
        ...settings, roundId, run: async p1 => ({ winner: p1.key === challenger ? 0 : 1, wins: p1.key === challenger ? [2, 0] : [0, 2], checkpoint: 'ok' }),
      }));
    expect(result).toEqual({ swaps: 2, played: 2 });
    expect(state.entries[1]).toMatchObject({ key: 'b', rank: 2, available: false });
    expect(state.entries[3]).toMatchObject({ key: 'd', rank: 4, available: false });
    expect(state.matches.map(match => [match.challengerRankBefore, match.defenderRankBefore])).toEqual(
      direction === 'up' ? [[5, 3], [3, 1]] : [[3, 1], [5, 3]],
    );
    expect(state.entries.map(entry => entry.key)).toEqual(
      direction === 'up' ? ['e', 'b', 'a', 'd', 'c'] : ['c', 'b', 'e', 'd', 'a'],
    );
  });

  it('指定挑战和自动重排都最多跨三名；不可用榜位仍占名次', async () => {
    const state = initLadder(['a', 'b', 'c', 'd', 'e'].map(fighter), 'rules-0.8', at);
    syncLadder(state, ['a', 'e'].map(fighter), at);
    const run: ChallengeOptions['run'] = async () => ({ winner: 0, wins: [2, 0], checkpoint: 'ok' });
    await expect(challengeLadder(state, 'e', 'a', { ...settings, run })).rejects.toThrow('上方 3 名以内');
    await expect(challengeLadder(state, 'e', 'a', { ...settings, run, roundId: 1 })).rejects.toThrow('上方 3 名以内');
    await expect(sweepLadder(state, 'up', (a, b, roundId) => challengeLadder(state, a, b, {
      ...settings, roundId, run,
    }))).resolves.toEqual({ swaps: 0, played: 0 });
    syncLadder(state, ['b', 'e'].map(fighter), at);
    await expect(sweepLadder(state, 'up', (a, b, roundId) => challengeLadder(state, a, b, {
      ...settings, roundId, run,
    }))).resolves.toEqual({ swaps: 0, played: 1 });
    await expect(challengeLadder(state, 'e', 'b', { ...settings, run })).resolves.toMatchObject({ score: [0, 2] });
  });

  it('AI 执行失败时不提交部分比分，也不接受反向挑战', async () => {
    const state = setup();
    const before = structuredClone(state);
    const run: ChallengeOptions['run'] = async () => { throw new Error('AI 初始化失败'); };
    await expect(challengeLadder(state, 'a', 'c', { ...settings, run })).rejects.toThrow('挑战者名次必须低于守擂者');
    await expect(challengeLadder(state, 'c', 'a', { ...settings, run })).rejects.toThrow('AI 初始化失败');
    expect(state).toEqual(before);
  });

  it('新角色同步插在底部通用/练习/锚点区前边，基准角色仍排榜尾', () => {
    const mk = (key: string, model: string | null = 'gpt-6.3-astra', season: number | null = 5): LadderFighter => ({
      ...fighter(key), model, season,
    });
    const initial = [
      mk('anchor:strong', 'Grok 4.6', null),
      mk('s5-trial:champ', 'gpt-6.2-sol', 5),
      mk('custom:thunder', 'glm-5.4', null),
      mk('anchor:lure-hook', 'Grok 4.6', null),
      mk('baseline:balanced', null, null),
      mk('spar-zoner', null, null),
    ];
    const state = initLadder(initial, 'rules-0.8', at);
    expect(isFloorFighter(initial[0]!)).toBe(true);
    expect(isFloorFighter(initial[2]!)).toBe(false);
    expect(isFloorFighter(initial[5]!)).toBe(true);

    const added = syncLadder(state, [
      ...initial,
      mk('s5-trial:gpt-6.3-astra', 'gpt-6.3-astra', 5),
      mk('spar-new', null, null),
    ], at);
    expect(added).toBe(2);
    expect(state.entries.map(e => [e.rank, e.key])).toEqual([
      [1, 'anchor:strong'],
      [2, 's5-trial:champ'],
      [3, 'custom:thunder'],
      [4, 's5-trial:gpt-6.3-astra'],
      [5, 'anchor:lure-hook'],
      [6, 'baseline:balanced'],
      [7, 'spar-zoner'],
      [8, 'spar-new'],
    ]);
    expect(state.entries[3]).toMatchObject({ initialRank: 4, peakRank: 4 });
    expect(state.entries[4]).toMatchObject({ rank: 5, initialRank: 4, peakRank: 4 });
  });

  it('新秀定位使用二分爬升与插入顺延，计入正式战绩并保护考官名次', async () => {
    const roster = Array.from({ length: 16 }, (_, i) => ({
      ...fighter(`s5:f${i + 1}`), model: 'm', season: 5,
    }));
    const state = initLadder(roster, 'rules-0.8', at);

    // 真实实力在第 6 名（能打赢 rank >= 6，打不过 rank <= 5）
    const result = await debutLadder(state, 's5:f16', 10, (challenger, defender) =>
      challengeLadder(state, challenger, defender, {
        ...settings, source: 'debut', placement: 'insert', ignoreRange: true,
        run: async p1 => {
          const defNum = Number(defender.slice(4));
          const challengerWon = defNum >= 6;
          const p1IsChallenger = p1.key === challenger;
          const winner = challengerWon === p1IsChallenger ? 0 : 1;
          return { winner, wins: winner === 0 ? [2, 0] : [0, 2], checkpoint: 'ok' };
        },
      }));

    expect(result.startRank).toBe(16);
    expect(result.endRank).toBe(6);
    expect(result.played).toBeLessThanOrEqual(10);
    // 原 f6..f15 应依次顺延为 #7..#16，没有考官被踹到底部
    expect(state.entries.map(e => e.key)).toEqual([
      's5:f1', 's5:f2', 's5:f3', 's5:f4', 's5:f5',
      's5:f16',
      's5:f6', 's5:f7', 's5:f8', 's5:f9', 's5:f10', 's5:f11', 's5:f12', 's5:f13', 's5:f14', 's5:f15',
    ]);
    const rookie = state.entries[5]!;
    expect(rookie).toMatchObject({
      key: 's5:f16', rank: 6, peakRank: 6, wins: result.wins,
      losses: result.played - result.wins, challengeTotal: result.played,
    });
    expect(state.matches.every(m => m.source === 'debut' && m.placement === 'insert')).toBe(true);
    // 考官不重复
    expect(new Set(state.matches.map(m => m.defenderKey)).size).toBe(state.matches.length);
  });

  it('reseedLadder 沿用旧名次，新角色排在最后，规则换成新版本', () => {
    const a = fighter('a'), b = fighter('b'), c = fighter('c');
    const old = initLadder([b, a], 'rules-0.8', 't0');
    const next = reseedLadder(old, [a, b, c], 'rules-0.9', 't1');
    expect(next.rules).toBe('rules-0.9');
    expect(next.entries.map(e => e.key)).toEqual(['b', 'a', 'c']);
    expect(next.matches).toEqual([]);
    expect(next.entries.every(e => e.rank === e.initialRank)).toBe(true);
  });
});
