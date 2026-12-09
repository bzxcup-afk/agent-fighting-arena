import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type MatchRecord, type MatchSummary } from '@arena/harness';

export interface SpacingRow {
  key: string; avgDist: number; farPct: number; projDamagePct: number;
  /** 按 3600 个交战帧折算为每分钟次数。 */
  hopsPerMin: number; jumpsPerMin: number;
  midNormalPct: number; recoveryCounters: number; projJumped: number;
  /** rules-0.6 防守选项的总次数：推防、滚动起身（前后合计）、滚动破绽被打。 */
  pushblocks: number; rolls: number; rollPunished: number;
}

/** 作品包里哪些槽位是飞行道具（直接读 moves.json，不按当前平衡版本校验：冻结锚点在新版本下可能超预算） */
export function packProjectileSlots(dir: string): Set<string> {
  const moves = (JSON.parse(readFileSync(join(dir, 'moves.json'), 'utf8')) as { moves: Record<string, { block?: string } | null> }).moves;
  return new Set(Object.entries(moves).filter(([, move]) => move?.block === 'projectile').map(([slot]) => slot));
}

/** 读循环赛目录：每件作品参加的全部对局的平均距离、远距离（>2 m）帧占比、飞行道具伤害占比 */
export function spacingReport(tournamentDir: string, projSlotsOf: (dir: string) => Set<string> = packProjectileSlots): SpacingRow[] {
  const s = JSON.parse(readFileSync(join(tournamentDir, 'summary.json'), 'utf8')) as {
    works: { key: string; dir: string }[]; results: Pick<MatchSummary, 'p1' | 'p2' | 'replayFile' | 'error'>[];
  };
  const failed = s.results.find(r => r.error);
  if (failed) throw new Error('循环赛有失败场次，无法汇总距离：' + failed.error);
  const projSlots = new Map(s.works.map(w => [w.key, projSlotsOf(w.dir)]));
  const acc = new Map(s.works.map(w => [w.key, {
    frames: 0, sum: 0, far: 0, dmg: 0, proj: 0,
    hops: 0, jumps: 0, normals: 0, mid: 0, recoveryCounters: 0, projJumped: 0, pushblocks: 0, rolls: 0, rollPunished: 0,
  }]));
  for (const r of s.results) {
    if (!r.replayFile) continue;
    const { record } = JSON.parse(readFileSync(r.replayFile, 'utf8')) as { record: MatchRecord };
    for (const [side, key] of [[0, r.p1], [1, r.p2]] as const) {
      const a = acc.get(key)!;
      for (const t of record.telemetry) {
        if (!t.spacing) throw new Error('对局缺少距离遥测，请重新运行循环赛：' + r.replayFile);
        a.frames += t.spacing.frames;
        a.sum += t.spacing.sum;
        a.far += t.spacing.far;
        const { slots, style } = t.sides[side];
        if (style) {
          a.hops += style.hops;
          a.jumps += style.jumps;
          a.normals += style.normals;
          a.mid += style.midNormals;
          a.recoveryCounters += style.recoveryCounters;
          a.projJumped += style.projJumped;
          // 早于 S3 防守遥测的回放没有这些字段
          a.pushblocks += style.pushblocks ?? 0;
          a.rolls += (style.rollsBack ?? 0) + (style.rollsFwd ?? 0);
          a.rollPunished += style.rollPunished ?? 0;
        }
        for (const [slot, st] of Object.entries(slots)) {
          if (!st) continue;
          a.dmg += st.damage;
          if (projSlots.get(key)!.has(slot)) a.proj += st.damage;
        }
      }
    }
  }
  return [...acc].map(([key, a]) => ({
    key,
    avgDist: a.frames ? Math.round(a.sum / a.frames) : 0,
    farPct: a.frames ? a.far / a.frames : 0,
    projDamagePct: a.dmg ? a.proj / a.dmg : 0,
    hopsPerMin: a.frames ? a.hops * 3600 / a.frames : 0,
    jumpsPerMin: a.frames ? a.jumps * 3600 / a.frames : 0,
    midNormalPct: a.normals ? a.mid / a.normals : 0,
    recoveryCounters: a.recoveryCounters,
    projJumped: a.projJumped,
    pushblocks: a.pushblocks, rolls: a.rolls, rollPunished: a.rollPunished,
  }));
}
