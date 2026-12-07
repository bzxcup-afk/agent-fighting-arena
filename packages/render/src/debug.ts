import { formatText, type Translate } from './text';
import { hurtBox, hurtExt, moveOf, statsOf, toWorld, type Box, type C, type Side, type World } from '@arena/sim';

export type DebugShape =
  | { kind: 'hurt' | 'push'; side: Side; box: Box }
  | { kind: 'ext' | 'hit' | 'proj'; side: Side; circle: C };

const PUSH_BAND = 200;

/** 当前帧的全部判定图形（模拟单位、世界坐标），给调试层画线框用 */
export function debugShapes(w: World): DebugShape[] {
  const out: DebugShape[] = [];
  for (const side of [0, 1] as const) {
    const f = w.fighters[side];
    const hb = hurtBox(f);
    if (hb) out.push({ kind: 'hurt', side, box: hb });
    const { pushHalf } = statsOf(f);
    out.push({ kind: 'push', side, box: { x0: f.x - pushHalf, x1: f.x + pushHalf, y0: f.y, y1: f.y + PUSH_BAND } });
    for (const c of hurtExt(f)) out.push({ kind: 'ext', side, circle: c });
    const m = f.mode === 'attack' ? moveOf(f) : null;
    if (m) {
      const k = f.mf - m.startup - 1; // 与 combat.ts 的生效帧下标一致
      if (k >= 0 && k < m.active) for (const c of m.hit[k] ?? []) out.push({ kind: 'hit', side, circle: toWorld(f, c) });
    }
  }
  for (const p of w.projectiles) out.push({ kind: 'proj', side: p.owner, circle: { x: p.x, y: p.y, r: p.r } });
  return out;
}

/** 每名玩家显示位置相对模拟位置的偏移（u），用于让判定框贴着插值后的网格画 */
export type ShapeOffsets = readonly [readonly [number, number], readonly [number, number]];

/** 把挂在角色身上的图形平移到角色的显示位置；飞行道具不跟角色走，不平移 */
export function shiftShapes(shapes: DebugShape[], off: ShapeOffsets): DebugShape[] {
  return shapes.map(s => {
    if (s.kind === 'proj') return s;
    const [dx, dy] = off[s.side];
    if (!dx && !dy) return s;
    return 'box' in s
      ? { ...s, box: { x0: s.box.x0 + dx, x1: s.box.x1 + dx, y0: s.box.y0 + dy, y1: s.box.y1 + dy } }
      : { ...s, circle: { x: s.circle.x + dx, y: s.circle.y + dy, r: s.circle.r } };
  });
}

export function debugRows(w: World, t: Translate = formatText): string[] {
  return [
    t("帧 {0}  有效帧 {1}  停顿 {2}  阶段 {3}", w.frame, w.af, w.hitstop, w.phase),
    ...w.fighters.map((f, i) =>
      t("P{0} {1} t={2} 招式={3} mf={4} hp={5} 能量={6} x={7} y={8} 朝向={9}", i + 1, f.mode, f.t, f.move ?? '-', f.mf, f.hp, f.meter, f.x, f.y, f.facing)),
  ];
}
