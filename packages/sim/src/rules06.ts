import { RULES } from './rules';
import type { Tuning } from './tuning';
import type { Fighter } from './types';

export type RulesId = 'rules-0.5' | 'rules-0.6' | 'rules-0.7' | 'rules-0.8' | 'rules-0.9' | 'rules-0.9.1';
export const RULE_IDS = ['rules-0.5', 'rules-0.6', 'rules-0.7', 'rules-0.8', 'rules-0.9', 'rules-0.9.1'] as const satisfies readonly RulesId[];
export const DEFAULT_RULES: RulesId = 'rules-0.5';
export const LATEST_RULES: RulesId = 'rules-0.9.1';

/**
 * rules-0.9（docs/specs/2026-12-12-s6-rules09-bal6-design.md §0，数值按门槛一的决定）：
 * 只改一条：带无敌的招式命中不算打康（E1）。其余数值与 0.8 相同；物理与 0.7/0.8 相同。
 */
export const R09: Tuning = {
  counterPct: 120, superCounterPct: 120, invulnNoCounter: true,
  // C1 / C2 / C3、F 组都不进 rules-0.9（门槛一最终结论），保持 0.8 的值
  comboStun: null,
  sameMovePush: null,
  comboPush: null,
  chip: { specialPct: 10, normalPct: 0, noKill: false },
  pushblock: { cost: 250, distance: 1000 },
  blockThrowProt: 6,
};

/** rules-0.6 新增的数值（S3 距离与防守选项，见 docs/specs/2026-12-05-s3-spacing-defense-design.md） */
export const R06 = {
  blockPushFloor: 300,
  /** 同一串连防里第 k 下的推开倍率（%），之后保持最后一项 */
  blockPushRampPct: [100, 150, 200, 250],
  throwProt: { stun: 6, rise: 10 },
  knockdown: { soft: 30, hard: 50 },
  rise: 12,
  roll: { frames: 24, invuln: 16, back: 1200, fwd: 1000 },
  pushblock: { cost: 250, distance: 1000 },
  /** 中跳只降低初始竖直速度，水平速度和重力与大跳一致。 */
  hop: { vy: 98 },
  /** 投技（含指令投）成立后，被投方在硬倒地的前 frames 帧里向远离投方的方向滑出 distance（u），墙边停住（2026-12-08） */
  throwSlide: { distance: 1000, frames: 15 },
} as const;

/**
 * rules-0.9.1 起身保护（2026-12-14，docs/balance/2026-12-14-s6-wakeup.md）：起身、滚动结束时作废缓冲里的 L / H / G，
 * 之后 guard 帧内 L / H / G 不生效、不用按后也自动防御（按着下蹲防，否则站防）；SP（必杀、超杀、指令投）照常缓冲和出招。
 */
export const R091 = { wakeGuard: 10 } as const;

/** rules-0.7：全局重力 7 → 10，大跳、中跳更快；浮空、追打按新重力保持原滞空帧数（docs/specs/2026-12-09-rules07-bal4-jump-projectile-design.md） */
export const R07 = { gravity: 10, jumpVy: 168, jumpVx: 68, hopVy: 120, launchVy: 143, juggleVy: 100 } as const;

export interface Physics { gravity: number; jumpVy: number; jumpVx: number; hopVy: number; launchVy: number; juggleVy: number }
const PHYS_OLD: Physics = { gravity: RULES.gravity, jumpVy: RULES.jumpVy, jumpVx: RULES.jumpVx, hopVy: R06.hop.vy, launchVy: RULES.launchVy, juggleVy: RULES.juggleVy };
const NEWER = (r: RulesId) => r === 'rules-0.7' || r === 'rules-0.8' || r === 'rules-0.9' || r === 'rules-0.9.1';
export const physicsOf = (rules: RulesId): Physics => (NEWER(rules) ? R07 : PHYS_OLD);

/** 回放记录的规则版本 → 重放用的模拟规则（rules-0.3/0.4/0.5 的模拟逻辑相同） */
export const rulesOf = (recorded: string): RulesId =>
  ((RULE_IDS as readonly string[]).includes(recorded) && recorded !== 'rules-0.5' ? recorded as RulesId : DEFAULT_RULES);

/** rules-0.6 的改动在 0.7、0.8、0.9 里全部保留；0.7 的改动在 0.8、0.9 里全部保留 */
export const isV6 = (f: { rules: RulesId }): boolean => f.rules === 'rules-0.6' || isV7(f);
export const isV7 = (f: { rules: RulesId }): boolean => NEWER(f.rules);
/** rules-0.9 的改动在 0.9.1 里全部保留 */
export const isV9 = (f: { rules: RulesId }): boolean => f.rules === 'rules-0.9' || isV91(f);
export const isV91 = (f: { rules: RulesId }): boolean => f.rules === 'rules-0.9.1';
/**
 * 循环赛与陪练轮换的起始位置（双方站在 ±startX，间距是它的两倍）。
 * rules-0.8 起远档从 2500 改成 2000（间距 5000 → 4000 u，2026-12-10 用户决定：开局就在放弹距离上，对放弹打法有利）；
 * 旧规则保持 2500，重跑旧战役条件不变。
 */
export const startXsOf = (rules: RulesId): number[] => (rules === 'rules-0.8' || isV9({ rules }) ? [1500, 2000] : [1500, 2500]);
export const knockdownFrames = (rules: RulesId, kind: 'soft' | 'hard'): number =>
  isV6({ rules }) ? R06.knockdown[kind] : RULES.knockdown[kind];

/** rules-0.6 滚动的前 R06.roll.invuln 帧（t 从 0 起）：对打击、飞行道具无敌，也不能被投 */
export const rollInvuln = (o: Fighter): boolean => o.mode === 'roll' && o.t < R06.roll.invuln;
