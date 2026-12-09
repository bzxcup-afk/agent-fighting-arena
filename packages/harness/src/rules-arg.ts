import { LATEST_RULES, RULE_IDS, type RulesId } from '@arena/sim';

/** pnpm fight 的 --rules：缺省用最新规则，与网页对战台一致；也可以指定旧规则复现旧赛季的对局 */
export function parseRules(v: string | undefined): RulesId {
  if (v === undefined) return LATEST_RULES;
  if ((RULE_IDS as readonly string[]).includes(v)) return v as RulesId;
  throw new Error(`--rules 只能是 ${RULE_IDS.join('、')}，收到 ${v}`);
}
