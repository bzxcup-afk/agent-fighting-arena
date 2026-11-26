import type { Knob } from '@arena/spec';

export const GENERIC_KNOBS: Record<string, Knob> = {
  aggression: { value: 0.5, min: 0, max: 1, description: '进攻欲望：主动出招和突进的频率' },
  range: { value: 1000, min: 600, max: 3500, description: '理想距离（u）：远了就前进，近了就后退' },
  block: { value: 0.7, min: 0, max: 1, description: '看到对手出招时防御的概率' },
  antiAir: { value: 0.7, min: 0, max: 1, description: '对手跳起时用对空技的概率' },
  zoning: { value: 0.3, min: 0, max: 1, description: '远距离放飞行道具的频率' },
  throwRate: { value: 0.2, min: 0, max: 1, description: '贴身时投技的频率' },
  jump: { value: 0.03, min: 0, max: 0.2, description: '中距离跳入的概率（每帧）' },
};

export type GenericStyle = 'balanced' | 'pressure' | 'zoner' | 'counter';

const defaults = Object.fromEntries(Object.entries(GENERIC_KNOBS).map(([k, v]) => [k, v.value]));

/** spec §8.2 的三种陪练风格（压制、控距、防反），外加均衡默认 */
export const GENERIC_STYLES: Record<GenericStyle, Record<string, number>> = {
  balanced: { ...defaults },
  pressure: { ...defaults, aggression: 0.85, range: 800, block: 0.5, zoning: 0.1, throwRate: 0.35, jump: 0.05 },
  zoner: { ...defaults, aggression: 0.35, range: 2600, block: 0.75, antiAir: 0.9, zoning: 0.8, throwRate: 0.1, jump: 0.01 },
  counter: { ...defaults, aggression: 0.25, range: 1300, block: 0.9, antiAir: 0.9, zoning: 0.2, throwRate: 0.15, jump: 0.01 },
};

export const isGenericStyle = (s: string): s is GenericStyle => Object.hasOwn(GENERIC_STYLES, s);
