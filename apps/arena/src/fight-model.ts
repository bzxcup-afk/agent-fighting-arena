import { t, withLanguage } from './i18n';
/** 对战页的选择：两个角色键 + 每边控制方式 + 种子。纯函数，网址可分享、可刷新 */
export const CTLS = ['human', 'self', 'generic:balanced', 'generic:pressure', 'generic:zoner', 'generic:counter'] as const;
export const CTL_LABEL: Record<string, string> = {
  human: t("玩家（键盘）"), self: t("自带 AI"),
  'generic:balanced': t("通用 AI · 均衡"), 'generic:pressure': t("通用 AI · 压制"),
  'generic:zoner': t("通用 AI · 远程"), 'generic:counter': t("通用 AI · 反击"),
};

import { LATEST_RULES, RULE_IDS, type RulesId } from '@arena/sim';
import { resolveStage } from './stage-catalog';

/** 对战可选的规则版本（新的在前）；缺省为最新规则 */
export const FIGHT_RULES: readonly RulesId[] = [...RULE_IDS].reverse();
export const rulesLabel = (r: RulesId) => (r === LATEST_RULES ? t("{0}（最新）", r) : r);
const rulesOr = (v: string | null): RulesId => ((RULE_IDS as readonly string[]).includes(v ?? '') ? (v as RulesId) : LATEST_RULES);

export interface FightState { p1: string; p2: string; p1ctl: string; p2ctl: string; seed: string; stage: string; /** 对局用的规则版本，网址参数 rules；缺省最新 */ rules: RulesId }

const ctl = (v: string | null, fallback: string) => ((CTLS as readonly string[]).includes(v ?? '') ? v! : fallback);

/** 旧 mode=duel 网址：两边默认自带 AI，p1brain / p2brain 当作控制方式 */
export function parseFight(q: URLSearchParams): FightState {
  const legacy = q.get('mode') === 'duel';
  return {
    p1: q.get('p1') ?? '', p2: q.get('p2') ?? '',
    p1ctl: ctl(q.get('p1ctl') ?? q.get('p1brain'), legacy ? 'self' : 'human'),
    p2ctl: ctl(q.get('p2ctl') ?? q.get('p2brain'), 'self'),
    seed: q.get('seed') ?? '',
    stage: resolveStage(q.get('stage')),
    rules: rulesOr(q.get('rules')),
  };
}

/** 场景来自当前选择，画面风格和 hidenav 沿用当前网址。 */
export function fightUrl(s: FightState, live = false, keep?: URLSearchParams): string {
  const q = new URLSearchParams({ mode: 'fight' });
  if (s.p1) q.set('p1', s.p1);
  if (s.p2) q.set('p2', s.p2);
  q.set('p1ctl', s.p1ctl);
  q.set('p2ctl', s.p2ctl);
  if (s.seed.trim()) q.set('seed', s.seed.trim());
  if (live) q.set('live', '1');
  q.set('stage', s.stage);
  if (s.rules !== LATEST_RULES) q.set('rules', s.rules);
  for (const key of ['hidenav', 'look']) {
    const value = keep?.get(key);
    if (value) q.set(key, value);
  }
  return withLanguage(`?${q.toString()}`);
}

export const humanSides = (s: FightState): [boolean, boolean] => [s.p1ctl === 'human', s.p2ctl === 'human'];
export const isLive = (s: FightState) => humanSides(s).some(Boolean);

/** 旧 local / cpu / watch 网址里哪边是玩家 */
export function legacyHuman(mode: 'local' | 'cpu' | 'watch'): [boolean, boolean] {
  return [mode !== 'watch', mode === 'local'];
}

/** 网址里的角色键不存在（旧链接、战役被删）时退回缺省 */
export const pickKey = (v: string | null | undefined, keys: Set<string>, fallback: string) => (v && keys.has(v) ? v : fallback);
