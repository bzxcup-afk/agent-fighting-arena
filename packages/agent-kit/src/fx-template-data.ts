import { ALL_SLOTS, isNormal, isSpecial, type Slot } from '@arena/spec';
import type { FxFile, MovesFile } from '@arena/spec';

/** v0.9 角色专属光效模板的数据和纯工厂。此文件不依赖 Node，可被浏览器预览页直接引用。 */
export const FX_TEMPLATE_STYLES = ['thunder', 'flame', 'machine', 'wind'] as const;
export type FxTemplateStyle = (typeof FX_TEMPLATE_STYLES)[number];

export interface FxTemplateInfo {
  id: FxTemplateStyle;
  name: string;
  description: string;
  primary: string;
  secondary: string;
}

export const FX_TEMPLATE_INFO: Readonly<Record<FxTemplateStyle, FxTemplateInfo>> = {
  thunder: { id: 'thunder', name: '雷霆', description: '蓝紫断折线与白色尖端，强调高速和反击', primary: '#7dd3ff', secondary: '#3878ff' },
  flame: { id: 'flame', name: '炽焰', description: '琥珀宽尾、火舌与橘红余烬，强调爆发', primary: '#ff7a20', secondary: '#a81800' },
  machine: { id: 'machine', name: '机巧', description: '青白直线与铜色点火，强调机械推进', primary: '#7ee7e1', secondary: '#c58a4d' },
  wind: { id: 'wind', name: '拳风', description: '低饱和米白月牙与细碎气流，强调近身招式', primary: '#f5e8c8', secondary: '#9eb8c7' },
};

export interface FxTemplateOptions {
  /** 角色 GLB 中实际存在的材质名。未提供时不生成 materials 或 emissive 引用。 */
  materialNames?: ReadonlySet<string> | readonly string[];
}

type MoveFx = NonNullable<FxFile['moves'][Slot]>;
type FxPhase = 'startup' | 'active' | 'recovery' | 'hit' | 'block';

const normalBone = (slot: Slot): 'hand_R_tip' | 'foot_R_tip' => slot === '5L' ? 'hand_R_tip' : 'foot_R_tip';
const specialBone = (slot: Slot): 'hand_R_tip' | 'foot_R_tip' => slot === '5SP' || slot === '2SP' ? 'hand_R_tip' : 'foot_R_tip';

function requestedSlots(input?: MovesFile | readonly Slot[]): Slot[] {
  if (!input) return [...ALL_SLOTS];
  const names = Array.isArray(input) ? (input as readonly Slot[]) : Object.keys((input as MovesFile).moves);
  return names.filter((name): name is Slot => (ALL_SLOTS as readonly string[]).includes(name));
}

function moveIsProjectile(input: MovesFile | readonly Slot[] | undefined, slot: Slot): boolean {
  if (input && !Array.isArray(input)) return (input as MovesFile).moves[slot]?.block === 'projectile';
  return slot === '5SP';
}

/** 优先使用招式定义的实际攻击末端，避免把手部招式错误地套到脚部。 */
function attackBone(slot: Slot, input?: MovesFile | readonly Slot[]): string {
  if (input && !Array.isArray(input)) {
    const move = (input as MovesFile).moves[slot];
    if (move && 'attackParts' in move && move.attackParts.length) return move.attackParts[move.attackParts.length - 1]!.to;
    if (move?.block === 'projectile' && move.projectile.from) return move.projectile.from;
  }
  return slot === 'super' ? 'chest' : isSpecial(slot) ? specialBone(slot) : normalBone(slot);
}

function emitter(bone: string, style: 'electric' | 'flame' | 'spark' | 'smoke', on: FxPhase | readonly FxPhase[], colors: string[], count: number, lifetime: number, speed: number, size: number, shape: 'point' | 'sphere' | 'cone'): NonNullable<MoveFx['emitters']>[number] {
  return { bone, style, on: Array.isArray(on) ? [...on] : [on], colors, count, lifetime, speed, size, shape };
}

function thunderMove(slot: Slot, projectile: boolean, boneOverride?: string): MoveFx {
  const bone = boneOverride ?? (slot === 'super' ? 'chest' : isSpecial(slot) ? specialBone(slot) : normalBone(slot));
  if (slot === 'super') return {
    emitters: [emitter(bone, 'electric', ['startup', 'active'], ['#ffffff', '#9fd8ff', '#3b82f6'], 90, 12, 1800, 95, 'sphere'), emitter(bone, 'spark', 'hit', ['#ffffff', '#bfe8ff'], 60, 16, 2400, 65, 'sphere')],
    arc: { from: bone, to: 'hand_L_tip', on: ['startup', 'active'], color: '#c8eeff', width: 50, jitter: 0.42, branches: 2 },
    light: { bone, on: ['hit'], color: '#bde7ff', intensity: 2.8, range: 2200, flicker: 'burst' },
    emissive: { material: 'core_energy', curve: 'pulse', peak: 3.2, on: ['startup', 'active'] },
  };
  const result: MoveFx = { emitters: [emitter(bone, 'electric', ['startup', 'active'], ['#ffffff', '#7dd3ff', '#3878ff'], isNormal(slot) ? 35 : 55, 12, 1200, 70, 'sphere')], trail: { bone, color: '#7dd3ff', width: isNormal(slot) ? 65 : 95, length: isNormal(slot) ? 7 : 11 }, arc: { from: bone, to: projectile ? 'upperArm_R' : 'chest', on: ['startup', 'active'], color: '#9fd8ff', width: 30, jitter: 0.32, branches: 1 } };
  if (slot === '5H' || slot === '6SP' || slot === 'j.H') { result.emitters = [...(result.emitters ?? []), emitter(bone, 'spark', 'hit', ['#ffffff', '#9fd8ff'], 45, 14, 2200, 60, 'sphere')]; result.arc = { from: bone, to: 'opponent', on: ['hit'], color: '#b8e6ff', width: 55, jitter: 0.4, branches: 2 }; result.light = { bone, on: ['hit'], color: '#a8e0ff', intensity: 2.2, range: 1600, flicker: 'burst' }; result.emissive = { material: 'core_energy', curve: 'flash', peak: 3.2, on: ['hit'] }; }
  if (projectile) { result.projectile = { emitter: { style: 'electric', colors: ['#ffffff', '#7dd3ff', '#2563eb'], count: 55, lifetime: 10, speed: 900, size: 85, shape: 'sphere' }, light: { color: '#9fd8ff', intensity: 1.6, range: 1400, flicker: 'fire' } }; delete result.light; }
  return result;
}

function flameMove(slot: Slot, projectile: boolean, boneOverride?: string): MoveFx {
  const bone = boneOverride ?? (slot === 'super' ? 'chest' : isSpecial(slot) ? specialBone(slot) : normalBone(slot));
  if (slot === 'super') return { emitters: [emitter(bone, 'flame', ['startup', 'active'], ['#ffffff', '#ff8428', '#b01800'], 100, 30, 1400, 110, 'sphere'), emitter(bone, 'smoke', 'active', ['#704228', '#251c18'], 45, 42, 400, 140, 'sphere')], trail: { bone, color: '#ffa040', width: 150, length: 16 }, light: { bone, on: ['startup', 'active'], color: '#ff8830', intensity: 2.4, range: 2000, flicker: 'fire' }, emissive: { material: 'core_energy', curve: 'ramp', peak: 3.5, on: ['startup', 'active'] } };
  const result: MoveFx = { emitters: [emitter(bone, 'flame', ['startup', 'active'], ['#fff4c2', '#ff7a20', '#a81800'], isNormal(slot) ? 35 : 60, isNormal(slot) ? 18 : 24, isNormal(slot) ? 600 : 900, isNormal(slot) ? 70 : 90, isNormal(slot) ? 'point' : 'cone')], trail: { bone, color: '#ff7b24', width: isNormal(slot) ? 80 : 110, length: isNormal(slot) ? 8 : 12 }, light: { bone, on: ['active'], color: '#ff7020', intensity: isNormal(slot) ? 1.1 : 1.7, range: isNormal(slot) ? 900 : 1400, flicker: 'fire' } };
  if (slot === '5H' || slot === '6SP' || slot === 'j.H') result.emitters = [...(result.emitters ?? []), emitter(bone, 'smoke', ['active', 'recovery'], ['#6b4028', '#2d2420'], 36, 36, 350, 120, 'point'), emitter(bone, 'spark', 'hit', ['#ffffff', '#ff9030'], 40, 16, 1800, 55, 'sphere')];
  if (projectile) { result.projectile = { emitter: { style: 'smoke', colors: ['#ff9a3a', '#4a3222'], count: 55, lifetime: 28, speed: 280, size: 115, shape: 'point' }, light: { color: '#ff7a2a', intensity: 1.5, range: 1500, flicker: 'fire' } }; delete result.light; }
  return result;
}

function machineMove(slot: Slot, projectile: boolean, boneOverride?: string): MoveFx {
  const bone = boneOverride ?? (slot === 'super' ? 'chest' : isSpecial(slot) ? specialBone(slot) : normalBone(slot));
  if (slot === 'super') return { emitters: [emitter(bone, 'electric', ['startup', 'active'], ['#ffffff', '#7ee7e1', '#2b6cb0'], 85, 10, 1900, 90, 'cone'), emitter(bone, 'spark', 'hit', ['#fff4d0', '#d69e5d'], 65, 12, 2300, 60, 'sphere')], trail: { bone, color: '#7ee7e1', width: 135, length: 14 }, light: { bone, on: ['hit'], color: '#a8fff1', intensity: 2.4, range: 1900, flicker: 'burst' }, emissive: { material: 'core_energy', curve: 'pulse', peak: 3.0, on: ['startup', 'active'] } };
  const result: MoveFx = { emitters: [emitter(bone, 'spark', ['startup', 'active'], ['#ffffff', '#7ee7e1', '#c58a4d'], isNormal(slot) ? 28 : 50, 10, 1400, 62, 'sphere')], trail: { bone, color: '#7ee7e1', width: isNormal(slot) ? 70 : 105, length: isNormal(slot) ? 7 : 10 }, light: { bone, on: ['active'], color: '#7ee7e1', intensity: isNormal(slot) ? 0.9 : 1.5, range: isNormal(slot) ? 800 : 1300, flicker: 'steady' } };
  if (slot === '5H' || slot === '6SP' || slot === 'j.H') result.emitters = [...(result.emitters ?? []), emitter(bone, 'spark', 'hit', ['#fff4d0', '#d69e5d'], 42, 12, 2100, 55, 'sphere')];
  if (projectile) { result.projectile = { emitter: { style: 'electric', colors: ['#ffffff', '#7ee7e1', '#c58a4d'], count: 45, lifetime: 9, speed: 950, size: 78, shape: 'cone' }, light: { color: '#7ee7e1', intensity: 1.3, range: 1250, flicker: 'steady' } }; delete result.light; }
  return result;
}

function windMove(slot: Slot, projectile: boolean, boneOverride?: string): MoveFx {
  const bone = boneOverride ?? (slot === 'super' ? 'chest' : isSpecial(slot) ? specialBone(slot) : normalBone(slot));
  if (slot === 'super') return { emitters: [emitter(bone, 'spark', ['startup', 'active'], ['#fffaf0', '#f5e8c8', '#9eb8c7'], 75, 13, 1450, 100, 'sphere'), emitter(bone, 'spark', 'hit', ['#ffffff', '#c8e4e8'], 48, 15, 1900, 58, 'point')], trail: { bone, color: '#f5e8c8', width: 135, length: 15 }, arc: { from: bone, to: 'hand_L_tip', on: ['active'], color: '#dce9e3', width: 32, jitter: 0.18, branches: 0 }, emissive: { material: 'core_energy', curve: 'ramp', peak: 2.4, on: ['startup', 'active'] } };
  const result: MoveFx = { emitters: [emitter(bone, 'spark', ['active'], ['#fffaf0', '#f5e8c8', '#9eb8c7'], isNormal(slot) ? 20 : 35, 10, isNormal(slot) ? 850 : 1100, isNormal(slot) ? 48 : 62, 'point')], trail: { bone, color: '#f5e8c8', width: isNormal(slot) ? 72 : 105, length: isNormal(slot) ? 8 : 12 } };
  if (slot === '5H' || slot === '6SP' || slot === 'j.H') result.emitters = [...(result.emitters ?? []), emitter(bone, 'spark', 'hit', ['#ffffff', '#dce9e3'], 30, 12, 1700, 48, 'point')];
  if (projectile) result.projectile = { emitter: { style: 'spark', colors: ['#ffffff', '#f5e8c8', '#9eb8c7'], count: 30, lifetime: 12, speed: 800, size: 70, shape: 'cone' } };
  return result;
}

function hasMaterial(options: FxTemplateOptions, name: string): boolean {
  const names = options.materialNames;
  if (names === undefined) return false;
  if (typeof (names as ReadonlySet<string>).has === 'function') return (names as ReadonlySet<string>).has(name);
  return (names as readonly string[]).includes(name);
}

/** 根据角色已有招式生成模板。传 MovesFile 时不会为不存在的招式生成配置。 */
export function createFxTemplate(style: FxTemplateStyle, input?: MovesFile | readonly Slot[], options: FxTemplateOptions = {}): FxFile {
  const slots = requestedSlots(input);
  const moves: Partial<Record<Slot, MoveFx>> = {};
  for (const slot of slots) {
    const projectile = moveIsProjectile(input, slot);
    const factory = { thunder: thunderMove, flame: flameMove, machine: machineMove, wind: windMove }[style];
    const move = factory(slot, projectile, attackBone(slot, input));
    const budget = isNormal(slot) ? 1 : slot === 'super' ? 3 : 2;
    if (move.emitters) move.emitters = move.emitters.slice(0, budget);
    if (move.arc && move.arc.from === move.arc.to) move.arc.to = 'chest';
    if (!hasMaterial(options, 'core_energy')) delete move.emissive;
    moves[slot] = move;
  }
  const materials: NonNullable<FxFile['materials']> = {};
  if (hasMaterial(options, 'core_energy')) materials.core_energy = style === 'thunder' ? { glow: 0.95, idle: 'flicker' } : style === 'flame' ? { glow: 1, idle: 'breathe' } : style === 'machine' ? { glow: 0.75, idle: 'flicker' } : { glow: 0.65, idle: 'breathe' };
  if (hasMaterial(options, 'trim_gold')) materials.trim_gold = { glow: 0 };
  if (hasMaterial(options, 'eye')) materials.eye = style === 'thunder' ? { glow: 0.75, idle: 'steady' } : { glow: style === 'machine' ? 0.55 : 0.35, idle: 'steady' };
  return { specVersion: '0.3', ...(Object.keys(materials).length ? { materials } : {}), moves } as FxFile;
}
