import { z } from 'zod';
import { ALL_SLOTS, type Slot } from './slots';

const int = z.number().int();
const nonneg = int.nonnegative();
export const slotKey = z.enum(ALL_SLOTS as unknown as [Slot, ...Slot[]]);

const attackPart = z.object({ from: z.string().min(1), to: z.string().min(1), radius: int.min(20).max(400) }).strict();
const strike = {
  attackParts: z.array(attackPart).max(4),
  damage: int.min(1),
  hitstun: int.min(1).max(60),
  blockstun: int.min(1).max(40),
  guard: z.enum(['high', 'mid', 'low']),
  knockdown: z.enum(['none', 'soft', 'hard', 'launch']),
  pushback: nonneg.max(1500),
  juggle: nonneg.max(6),
  cancel: z.array(z.enum(['special', 'super'])).optional(),
  invuln: z.object({ kind: z.enum(['air', 'all']), frames: int.min(1) }).strict().optional(),
};

/** 非打击积木：打击字段固定，可以省略，写了别的值就拒绝 */
const fixed = {
  attackParts: z.array(attackPart).max(0).default([]),
  hitstun: z.literal(1).default(1),
  blockstun: z.literal(1).default(1),
  guard: z.literal('mid').default('mid'),
  knockdown: z.literal('none').default('none'),
  pushback: z.literal(0).default(0),
  juggle: z.literal(0).default(0),
  invuln: strike.invuln,
};

export const moveDefSchema = z.discriminatedUnion('block', [
  z.object({ block: z.literal('strike'), ...strike }).strict(),
  z.object({
    block: z.literal('projectile'), ...strike,
    projectile: z.object({
      speed: int.min(20).max(150), radius: int.min(50).max(400), lifetime: int.min(1).max(120), hits: int.min(1).max(5),
      from: z.string().min(1).optional(),
    }).strict(),
  }).strict(),
  z.object({
    block: z.literal('rush'), ...strike,
    rush: z.object({ distance: int.min(500).max(3000), fromFrame: int.min(1), toFrame: int.min(1) }).strict(),
  }).strict(),
  z.object({
    block: z.literal('anti_air'), ...strike,
    antiAir: z.object({ rise: int.min(0).max(2000) }).strict(),
  }).strict(),
  z.object({
    block: z.literal('counter'), ...strike,
    counter: z.object({ from: int.min(1), to: int.min(1) }).strict(),
  }).strict(),
  z.object({
    block: z.literal('command_grab'), ...fixed, damage: int.min(1),
    grab: z.object({ range: int.min(500).max(1200) }).strict(),
  }).strict(),
  z.object({
    block: z.literal('teleport'), ...fixed, damage: z.literal(0).default(0),
    teleport: z.object({ anchor: z.enum(['self', 'opponent']), offset: int.min(-3000).max(3000) }).strict(),
  }).strict(),
  z.object({
    block: z.literal('buff'), ...fixed, damage: z.literal(0).default(0),
    buff: z.object({ kind: z.enum(['damage', 'defense']), pct: int.min(101).max(120), duration: int.min(1).max(300) }).strict(),
  }).strict(),
]);

export const movesFileSchema = z.object({
  specVersion: z.literal('0.3'),
  moves: z.record(slotKey, moveDefSchema),
}).strict();

const circle = z.object({ x: int, y: int, r: int.positive() }).strict();
export const bakedMoveSchema = z.object({
  startup: int.min(1),
  active: int.min(1),
  recovery: nonneg,
  hit: z.array(z.array(circle)),
  parts: z.array(z.array(nonneg)).optional(),
  hurtExt: z.array(z.array(circle)),
  lEff: nonneg,
  windup: z.object({ angleDeg: z.number().nonnegative(), travel: nonneg }).strict(),
  spawn: z.object({ frame: int.min(1), x: int, y: int }).strict().optional(),
}).strict();

export const framesFileSchema = z.object({
  specVersion: z.literal('0.3'),
  glbHash: z.string(),
  moves: z.record(slotKey, bakedMoveSchema),
}).strict();
