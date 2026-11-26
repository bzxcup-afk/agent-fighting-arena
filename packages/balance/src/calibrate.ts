import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { validateFighter, type BalanceParams } from '@arena/spec';
import type { KnobGroup } from './genome';
import { scaleGroup } from './knobs';
import type { Outlier, PairResult, ProbeReport } from './probe';

export interface CalibrationStep { iteration: number; maxWinRate: number; dominant: PairResult[]; outliers: Outlier[]; applied: KnobGroup[]; blocked: KnobGroup[] }
export interface CalibrationResult { passed: boolean; reason: string; params: BalanceParams; history: CalibrationStep[] }

/** 在 bal 下校验失败的真实角色 id（需要已构建的 out/frames.json） */
export function protectedFightersValid(bal: BalanceParams, dirs: string[]): string[] {
  const bad: string[] = [];
  for (const d of dirs) {
    const fp = join(d, 'out', 'frames.json');
    if (!existsSync(fp)) { bad.push(`${basename(d)}（未构建）`); continue; }
    const r = validateFighter(JSON.parse(readFileSync(join(d, 'moves.json'), 'utf8')), JSON.parse(readFileSync(fp, 'utf8')), bal);
    if (!r.ok) bad.push(basename(d));
  }
  return bad;
}

export async function calibrate(o: {
  start: BalanceParams; version: string; maxIter: number;
  probe: (b: BalanceParams) => Promise<ProbeReport>;
  invalid: (b: BalanceParams) => string[];
  /** 只调成本权重（缺省 true） */
  costOnly?: boolean;
  /** 判据：'outlier'（缺省，平均胜率离群）或 'dominant'（旧口径：对任一陪练支配） */
  criterion?: 'outlier' | 'dominant';
}): Promise<CalibrationResult> {
  let params: BalanceParams = { ...structuredClone(o.start), version: o.version };
  const blocked = new Set<KnobGroup>();
  const history: CalibrationStep[] = [];
  for (let it = 1; it <= o.maxIter; it++) {
    const rep = await o.probe(params);
    const crit = o.criterion ?? 'outlier';
    const step: CalibrationStep = { iteration: it, maxWinRate: rep.maxWinRate, dominant: rep.dominant, outliers: rep.outliers, applied: [], blocked: [] };
    history.push(step);
    const targets: { group: KnobGroup }[] = crit === 'outlier' ? rep.outliers : rep.dominant;
    if (targets.length === 0) return { passed: true, reason: crit === 'outlier' ? '没有离群候选' : '没有支配性角色', params, history };
    const groups = [...new Set(targets.map(d => d.group))];
    for (const g of groups) {
      if (blocked.has(g)) continue;
      const next = scaleGroup(params, g, 1.15, o.version, { costOnly: o.costOnly ?? true });
      const bad = o.invalid(next);
      if (bad.length) { blocked.add(g); step.blocked.push(g); continue; }
      params = next;
      step.applied.push(g);
    }
    if (step.applied.length === 0) {
      return { passed: false, reason: `需要人工裁定：${crit === 'outlier' ? '离群组' : '支配组'} ${groups.join('、')} 都受阻（继续上调会让真实角色失效）`, params, history };
    }
  }
  return { passed: false, reason: '达到迭代上限', params, history };
}
