import { t } from './i18n';
import type { Overall, OverallRow, ScoreKey } from '@arena/eval';

/** 赛季总评柱状图的四个视图 */
export type OverallView = 'total' | 'battle' | 'looks' | 'action';
export const OVERALL_VIEWS: [OverallView, string][] = [['total', t("总分")], ['battle', t("战斗")], ['looks', t("外形")], ['action', t("动作")]];
export const SCORE_LABEL: Record<ScoreKey, string> = { total: t("总分"), battle: t("战斗"), looks: t("外形"), action: t("动作"), read: t("好读"), appeal: t("好看"), smooth: t("流畅") };

/** 一段柱：key 决定颜色；width 是占整条（0–100 分）的百分比；value 为 null 时画成虚线空框“待评” */
export interface Segment { key: ScoreKey; width: number; value: number | null }

/**
 * 某视图下一行的各段。总分视图：每段长 = 权重 × 分项分，动作再按子权重拆成好读 / 好看 / 流畅三段；
 * 动作视图：三段子项；战斗、外形视图：单段。缺数据的段宽度取它能拿到的满分，画成空框。
 */
export function segments(row: OverallRow, o: Pick<Overall, 'weights' | 'actionWeights'>, view: OverallView): Segment[] {
  const seg = (key: ScoreKey, w: number): Segment => ({ key, width: w * (row.scores[key] ?? 100), value: row.scores[key] });
  const action = (scale: number) => (['read', 'appeal', 'smooth'] as const).map(k => seg(k, scale * o.actionWeights[k]));
  if (view === 'total') return [seg('battle', o.weights.battle), seg('looks', o.weights.looks), ...action(o.weights.action)];
  if (view === 'action') return action(1);
  return [seg(view, 1)];
}

/** 按视图排序：有分的在前、高分在前；同分按战斗分、再按 id */
export function sortRows(rows: OverallRow[], view: OverallView): OverallRow[] {
  const v = (r: OverallRow, k: ScoreKey) => r.scores[k] ?? -1;
  return [...rows].sort((a, b) => v(b, view) - v(a, view) || v(b, 'battle') - v(a, 'battle') || a.id.localeCompare(b.id));
}

export const fmtScore = (x: number | null | undefined) => (x === null || x === undefined ? '—' : x.toFixed(1));
