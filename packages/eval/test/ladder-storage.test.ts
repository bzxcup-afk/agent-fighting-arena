import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { challengeLadder, initLadder, type LadderFighter } from '../src/ladder';
import { parseLadderState, writeLadderSnapshot } from '../src/ladder-storage';

describe('天梯状态迁移', () => {
  it('从 v1 保留榜位、资源、比分、换边和每次尝试的校验值', async () => {
    const at = '2026-12-11T00:00:00.000Z';
    const fighter = (key: string): LadderFighter => ({
      key, name: key, model: null, season: null,
      resource: { base: `/${key}/`, files: [], balance: null, brain: 'self', packHash: key, brainHash: key, strategy: {} },
    });
    const state = initLadder(['a', 'b'].map(fighter), 'rules-0.8', at);
    const match = await challengeLadder(state, 'b', 'a', {
      at, seed: 8, delay: 10, startX: 1500, maxFrames: 25000, engine: null,
      run: async (_p1, _p2, seed) => ({ winner: 0, wins: [2, 0], checkpoint: `hash:${seed}` }),
    });
    const { challengerResource, defenderResource, games, bestOf: _bestOf, ...legacyMatch } = match;
    const previousGames = [
      games[0]!,
      { seed: 10, game: 2, attempt: 1, p1: 'defender' as const, winner: 1 as const, checkpoint: 'hash:10' },
    ];
    const challenger = { key: match.challengerKey, resource: challengerResource };
    const defender = { key: match.defenderKey, resource: defenderResource };
    const legacyGames = previousGames.map(({ p1, ...game }) => ({
      ...game, p1: p1 === 'challenger' ? challenger : defender, p2: p1 === 'challenger' ? defender : challenger,
    }));
    const legacy = { ...state, version: 1, matches: [{ ...legacyMatch, games: legacyGames }] };
    expect(parseLadderState(JSON.stringify(legacy))).toEqual({
      ...state, matches: [{ ...legacyMatch, challengerResource, defenderResource, games: previousGames }],
    });
    expect(parseLadderState(JSON.stringify(state))).toEqual(state);
    legacyGames[1]!.p1 = { ...defender, resource: { ...defender.resource, brainHash: 'changed' } };
    expect(() => parseLadderState(JSON.stringify(legacy))).toThrow('资源或站位不一致');
  });
});

describe('天梯原子发布', () => {
  let dir: string;
  let target: string;
  const lockError = (code: string) => Object.assign(new Error(code), { code });

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'arena-ladder-'));
    target = join(dir, 'state.json');
    await writeFile(target, '{"version":1}');
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('逐次退避重试 Windows 占用错误，整个过程中旧快照可读', async () => {
    const transient = ['EPERM', 'EBUSY', 'EACCES'];
    const replace = vi.fn(async (from: string, to: string) => {
      expect(await readFile(target, 'utf8')).toBe('{"version":1}');
      const code = transient.shift();
      if (code) throw lockError(code);
      await rename(from, to);
    });
    await writeLadderSnapshot(target, '{"version":2}', replace);
    expect(replace).toHaveBeenCalledTimes(4);
    expect(await readFile(target, 'utf8')).toBe('{"version":2}');
    expect(await readdir(dir)).toEqual(['state.json']);
  });

  it('持续被占用时停止重试，保留原快照并清理临时文件', async () => {
    const replace = vi.fn(async () => { throw lockError('EPERM'); });
    await expect(writeLadderSnapshot(target, '{"version":2}', replace)).rejects.toMatchObject({ code: 'EPERM' });
    expect(replace).toHaveBeenCalledTimes(6);
    expect(await readFile(target, 'utf8')).toBe('{"version":1}');
    expect(await readdir(dir)).toEqual(['state.json']);
  });

  it('其他文件错误立即报告', async () => {
    const replace = vi.fn(async () => { throw lockError('ENOSPC'); });
    await expect(writeLadderSnapshot(target, '{"version":2}', replace)).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(await readFile(target, 'utf8')).toBe('{"version":1}');
    expect(await readdir(dir)).toEqual(['state.json']);
  });
});
