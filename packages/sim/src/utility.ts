import { clamp } from './math';
import { moveOf } from './fighter';
import { wallLimit } from './motion';
import type { Side, World } from './types';

/**
 * 机制阶段：在 act 之后、计算左右顺序之前执行。
 * - 指令投起手那一帧发出危险信号（画面闪光由渲染层实现）；
 * - 瞬移、增益在第一个生效帧生效。瞬移放在这里，推挤解算会以瞬移后的左右关系为准。
 */
export function utility(w: World, i: Side): void {
  const f = w.fighters[i];
  if (f.mode !== 'attack') return;
  const m = moveOf(f)!;
  if (f.mf === 1 && m.block === 'command_grab') w.events.push({ type: 'danger', side: i, slot: f.move! });
  if (f.mf !== m.startup + 1) return;
  if (m.block === 'teleport') {
    const o = w.fighters[1 - i]!;
    const t = m.teleport;
    const dir = o.x !== f.x ? Math.sign(o.x - f.x) : f.facing;
    const x = t.anchor === 'self' ? f.x + f.facing * t.offset : o.x + dir * t.offset;
    f.x = clamp(x, -wallLimit, wallLimit);
  }
  if (m.block === 'buff') f.buff = { kind: m.buff.kind, pct: m.buff.pct, left: m.buff.duration };
}
