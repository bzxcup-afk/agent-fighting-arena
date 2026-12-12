import { describe, expect, it } from 'vitest';
import { initLadder, type LadderFighter } from '../../../packages/eval/src/ladder';
import { beginClimbAttempt, createClimbRun, currentClimbTarget, readClimbSave, settleClimbAttempt } from '../src/climb-model';

const at = '2026-12-11T00:00:00.000Z';
const fighter = (key: string): LadderFighter => ({
  key, name: key.toUpperCase(), model: null, season: null,
  resource: { base: `/fighters/${key}/`, files: [], balance: null, brain: 'self', packHash: key, brainHash: key, strategy: {} },
});
const setup = () => initLadder(['a', 'b', 'c'].map(fighter), 'rules-0.8', at);
const start = () => ({ ...readClimbSave(null), run: createClimbRun(setup(), 'snapshot-a', 'c', 'run-a', at)! });

describe('玩家爬塔', () => {
  it('从榜尾开始，允许镜像，并隔离后续排名和角色资源变更', () => {
    const official = setup();
    const run = createClimbRun(official, 'snapshot-a', 'c', 'run-a', at)!;
    const [a, b, c] = official.entries;
    official.entries = [c!, b!, a!];
    c!.resource.packHash = 'changed';
    expect(run.rules).toBe('rules-0.8');
    expect(run.officialSnapshot).toBe('snapshot-a');
    expect(run.fighter.resource.packHash).toBe('c');
    expect(run.targets.map(entry => entry.key)).toEqual(['a', 'b', 'c']);
    expect(run.currentTargetRank).toBe(3);
    expect(currentClimbTarget(run)).toEqual(run.fighter);
  });

  it('不可用榜位和未知角色拦住开局', () => {
    const official = setup();
    expect(createClimbRun(official, 'snapshot-a', 'unknown', 'run-a', at)).toBeNull();
    official.entries[1]!.available = false;
    expect(createClimbRun(official, 'snapshot-a', 'c', 'run-a', at)).toBeNull();
  });

  it('输与平都记失败，重启后继续原关，获胜后才晋级', () => {
    const save = start();
    const first = beginClimbAttempt(save.run, 'first')!;
    const loss = settleClimbAttempt(save, first, 1, 11, at)!;
    expect(loss.run).toMatchObject({ currentTargetRank: 3, losses: 1, currentStageRetries: 1, highestBeatenRank: null });
    const resumed = readClimbSave(JSON.stringify(loss));
    const draw = settleClimbAttempt(resumed, beginClimbAttempt(resumed.run!, 'second')!, null, 12, at)!;
    expect(draw.run).toMatchObject({ currentTargetRank: 3, losses: 2, currentStageRetries: 2 });
    const win = settleClimbAttempt(draw, beginClimbAttempt(draw.run!, 'third')!, 0, 13, at)!;
    expect(win.run).toMatchObject({ currentTargetRank: 2, wins: 1, losses: 2, currentStageRetries: 0, highestBeatenRank: 3 });
    expect(win.run!.records.map(record => [record.rank, record.opponentKey, record.winner, record.seed])).toEqual([
      [3, 'c', 1, 11], [3, 'c', null, 12], [3, 'c', 0, 13],
    ]);
    expect(win.best).toEqual({ rank: 3, totalRanks: 3, fighterName: 'C', at });
  });

  it('重复结算无效，另一标签页落后的挑战也不能覆盖原成绩', () => {
    const save = start();
    const first = beginClimbAttempt(save.run, 'first')!;
    const stale = beginClimbAttempt(save.run, 'stale')!;
    const loss = settleClimbAttempt(save, first, 1, 11, at)!;
    expect(settleClimbAttempt(loss, first, 1, 11, at)).toBe(loss);
    expect(settleClimbAttempt(loss, stale, 0, 99, at)).toBeNull();
    expect(settleClimbAttempt({ ...loss, run: { ...loss.run!, id: 'other-run' } }, first, 0, 11, at)).toBeNull();
  });

  it('击败榜首即通关，重新选角保留历史最佳', () => {
    let save = readClimbSave(JSON.stringify(start()));
    for (let rank = 3; rank >= 1; rank--) {
      expect(save.run!.currentTargetRank).toBe(rank);
      const attempt = beginClimbAttempt(save.run!, `floor-${rank}`)!;
      save = settleClimbAttempt(save, attempt, 0, rank, at)!;
    }
    expect(save.run).toMatchObject({ status: 'cleared', currentTargetRank: 0, highestBeatenRank: 1, wins: 3 });
    expect(beginClimbAttempt(save.run!, 'after-clear')).toBeNull();
    const newRun = createClimbRun(setup(), 'snapshot-b', 'a', 'run-b', at)!;
    const newSave = { ...save, run: newRun };
    const next = settleClimbAttempt(newSave, beginClimbAttempt(newRun, 'floor-3')!, 0, 14, at)!;
    expect(next.best).toEqual(save.best);
  });
});
