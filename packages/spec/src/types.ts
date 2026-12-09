import type { Body, BodyStats } from './body';
import type { Slot } from './slots';

export type Guard = 'high' | 'mid' | 'low';
export type Knockdown = 'none' | 'soft' | 'hard' | 'launch';
export type CancelTarget = 'special' | 'super';

/** 攻击部位：从骨骼 from 到骨骼/挂点 to 的线段，带判定半径（u） */
export interface AttackPart { from: string; to: string; radius: number }
/** 无敌：kind=air 只对空中攻击无敌，kind=all 全身无敌；frames 从招式第 1 帧开始计 */
export interface Invuln { kind: 'air' | 'all'; frames: number }

export interface StrikeData {
  attackParts: AttackPart[];
  damage: number;
  hitstun: number;
  blockstun: number;
  guard: Guard;
  knockdown: Knockdown;
  pushback: number;
  juggle: number;
  cancel?: CancelTarget[];
  invuln?: Invuln;
}
export interface ProjectileParams { speed: number; radius: number; lifetime: number; hits: number; from?: string }
export interface RushParams { distance: number; fromFrame: number; toFrame: number }
export interface AntiAirParams { rise: number }
export interface CounterParams { from: number; to: number }
export interface GrabParams { range: number }
export interface TeleportParams { anchor: 'self' | 'opponent'; offset: number }
export type BuffKind = 'damage' | 'defense';
export interface BuffParams { kind: BuffKind; pct: number; duration: number }

export type MoveDef =
  | ({ block: 'strike' } & StrikeData)
  | ({ block: 'projectile'; projectile: ProjectileParams } & StrikeData)
  | ({ block: 'rush'; rush: RushParams } & StrikeData)
  | ({ block: 'anti_air'; antiAir: AntiAirParams } & StrikeData)
  | ({ block: 'counter'; counter: CounterParams } & StrikeData)
  | ({ block: 'command_grab'; grab: GrabParams } & StrikeData)
  | ({ block: 'teleport'; teleport: TeleportParams } & StrikeData)
  | ({ block: 'buff'; buff: BuffParams } & StrikeData);
export type BlockType = MoveDef['block'];

/** 没有攻击圆的积木：烘焙不出攻击圆和受击延伸，校验不要求攻击部位 */
export const NON_STRIKING: readonly BlockType[] = ['command_grab', 'teleport', 'buff'];

export interface MovesFile { specVersion: '0.3'; moves: Partial<Record<Slot, MoveDef>> }

/** 整数圆，坐标以角色原点为基准、面朝右 */
export interface Circle { x: number; y: number; r: number }

/** 烘焙产物：招式第 f 帧（从 1 开始）。前摇 = 1..startup，生效 = startup+1..startup+active，其余为收招 */
export interface BakedMove {
  startup: number;
  active: number;
  recovery: number;
  /** 长度 = active；hit[k] 是第 startup+1+k 帧的攻击圆 */
  hit: Circle[][];
  /** 与 hit 同形：每个攻击圆来自 attackParts 的第几个部位（旧帧表可能没有） */
  parts?: number[][];
  /** 长度 = 总帧数；hurtExt[f-1] 是第 f 帧的受击延伸圆 */
  hurtExt: Circle[][];
  /** 胸口中心到攻击圆最远边缘的水平距离（u） */
  lEff: number;
  windup: { angleDeg: number; travel: number };
  /** 飞行道具：在第 frame 帧于 (x, y) 生成 */
  spawn?: { frame: number; x: number; y: number };
}
export interface FramesFile { body?: Body; specVersion: '0.3'; glbHash: string; moves: Partial<Record<Slot, BakedMove>> }

/** 旧角色在 rules-0.7 下补的帧数（前摇、收招） */
export interface MovePad { startup: number; recovery: number }
export type CompiledMove = MoveDef & BakedMove & { slot: Slot; pad?: MovePad };
export interface CompiledFighter { body?: Body; stats?: BodyStats; id: string; moves: Partial<Record<Slot, CompiledMove>>; /** 编译时用的平衡版本 */ balance?: string }
