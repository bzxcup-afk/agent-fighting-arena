import { hurtBox, moveOf, toWorld, type Fighter, type Side, type SimEvent, type World } from '@arena/sim';
import type { FxFile, Slot } from '@arena/spec';

const SPARK_Y = 1100;
const clampTo = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** 打击接触点（模拟单位）：攻击圆圆心夹进防守方受击框；碰到受击延伸圆时取圆心。没有可用细节返回 null */
export function contactPoint(w: World, e: Extract<SimEvent, { type: 'hit' | 'block' }>): { x: number; y: number } | null {
  const d = e.detail;
  if (!d || d.projectile || d.circle < 0 || e.slot === 'throw') return null;
  const a = w.fighters[e.attacker]!;
  if (a.move !== e.slot) return null;
  const m = moveOf(a);
  const c = m?.hit[d.mf - m.startup - 1]?.[d.circle];
  if (!c) return null;
  const wc = toWorld(a, c);
  const box = d.via === 'box' ? hurtBox(w.fighters[1 - e.attacker]!) : null;
  return box ? { x: clampTo(wc.x, box.x0, box.x1), y: clampTo(wc.y, box.y0, box.y1) } : { x: wc.x, y: wc.y };
}

/** 命中 / 被防的目标位置（模拟单位）：优先使用接触点，否则落在防守方身躯高度 */
export function hitTargetPoint(w: World, e: Extract<SimEvent, { type: 'hit' | 'block' }>): { x: number; y: number } {
  const p = contactPoint(w, e);
  if (p) return p;
  const d = w.fighters[1 - e.attacker]!;
  return { x: d.x, y: d.y + SPARK_Y };
}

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
