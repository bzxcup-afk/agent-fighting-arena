import { ALL_SLOTS, type Slot } from './slots';
import type { BakedMove, CompiledMove, MoveDef } from './types';

export function compileMoves(
  moves: Partial<Record<Slot, MoveDef>>,
  frames: Partial<Record<Slot, BakedMove>>,
): Partial<Record<Slot, CompiledMove>> {
  const out: Partial<Record<Slot, CompiledMove>> = {};
  for (const s of ALL_SLOTS) {
    const m = moves[s];
    const b = frames[s];
    if (m && b) out[s] = { ...m, ...b, slot: s } as CompiledMove;
  }
  return out;
}
