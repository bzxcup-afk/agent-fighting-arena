import { RULES } from './rules';
import type { Fighter } from './types';

export type RulesId = 'rules-0.5' | 'rules-0.6';
export const DEFAULT_RULES: RulesId = 'rules-0.5';
export const LATEST_RULES: RulesId = 'rules-0.6';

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

/** 回放记录的规则版本 → 重放用的模拟规则（rules-0.3/0.4/0.5 的模拟逻辑相同） */
export const rulesOf = (recorded: string): RulesId => (recorded === LATEST_RULES ? LATEST_RULES : DEFAULT_RULES);

export const isV6 = (f: { rules: RulesId }): boolean => f.rules === 'rules-0.6';
export const knockdownFrames = (rules: RulesId, kind: 'soft' | 'hard'): number =>
  rules === 'rules-0.6' ? R06.knockdown[kind] : RULES.knockdown[kind];

/** rules-0.6 滚动的前 R06.roll.invuln 帧（t 从 0 起）：对打击、飞行道具无敌，也不能被投 */
export const rollInvuln = (o: Fighter): boolean => o.mode === 'roll' && o.t < R06.roll.invuln;
