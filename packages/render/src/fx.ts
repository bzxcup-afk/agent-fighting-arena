import { moveOf, type Fighter, type Side, type World } from '@arena/sim';
import type { FxFile, Slot } from '@arena/spec';

export type MovePhase = 'startup' | 'active' | 'recovery';
export interface FxCue { side: Side; slot: Slot; index: number }

export function movePhase(f: Fighter): MovePhase | null {
  if (f.mode !== 'attack') return null;
  const m = moveOf(f);
  if (!m) return null;
  return f.mf <= m.startup ? 'startup' : f.mf <= m.startup + m.active ? 'active' : 'recovery';
}

/** 本帧应该在哪些挂点发射粒子、显示拖尾，以及因命中 / 被防而爆发哪些发射器 */
export function fxCues(w: World, fx: readonly [FxFile | null, FxFile | null]) {
  const streams: FxCue[] = [];
  const bursts: FxCue[] = [];
  const trails: { side: Side; slot: Slot }[] = [];
  for (const side of [0, 1] as const) {
    const f = w.fighters[side];
    const ph = movePhase(f);
    const spec = f.move ? fx[side]?.moves[f.move] : undefined;
    if (!ph || !spec || !f.move) continue;
    spec.emitters?.forEach((e, index) => { if (e.on.includes(ph)) streams.push({ side, slot: f.move!, index }); });
    const lead = spec.trail?.lead ?? 0;
    const m = moveOf(f);
    const early = ph === 'startup' && lead > 0 && !!m && f.mf > m.startup - lead;
    if ((ph === 'active' || early) && spec.trail) trails.push({ side, slot: f.move });
  }
  for (const e of w.events) {
    if ((e.type !== 'hit' && e.type !== 'block') || e.slot === 'throw') continue;
    fx[e.attacker]?.moves[e.slot]?.emitters?.forEach((em, index) => { if (em.on.includes(e.type)) bursts.push({ side: e.attacker, slot: e.slot as Slot, index }); });
  }
  return { streams, bursts, trails };
}
