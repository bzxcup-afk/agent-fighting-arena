import { z } from 'zod';
import type { Slot } from '@arena/spec';

export const animMetaSchema = z.object({
  fps: z.literal(60),
  skeleton: z.string(),
  blender: z.string(),
  defaultBody: z.boolean(),
  defaults: z.array(z.string()),
  parts: z.number().int().nonnegative(),
  actions: z.record(z.string(), z.object({
    start: z.number().int(),
    end: z.number().int(),
    markers: z.record(z.string(), z.number().int()),
    keys: z.number().int().nonnegative().optional(),
  })),
});
export type AnimMeta = z.infer<typeof animMetaSchema>;

export const COMMON_ACTIONS = ['idle', 'walk_f', 'walk_b', 'crouch', 'jump', 'dash_f', 'dash_b', 'block_stand',
  'block_crouch', 'hitstun', 'knockdown', 'wakeup', 'throw', 'thrown', 'win'] as const;

export const moveAction = (slot: Slot): string => `move_${slot}`;
