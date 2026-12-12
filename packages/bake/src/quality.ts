import { bodyStats, STANDARD_BODY } from '@arena/spec';
import type { FramesFile, MovesFile, Slot } from '@arena/spec';
import { moveAction, type AnimMeta } from './anim';
import { frameTime, sampleWorld, type Rig } from './gltf';

/** 每招建议的最少作者关键帧数 */
export const MIN_KEYS = 8;
/** 锁地段内允许的脚踝水平漂移（毫米） */
export const SLIDE_MM = 15;
const MAX_LINES = 10;

/** 构建后的观感提示：不阻断构建，每项一行，最多 10 行 */
export function qualityHints(rig: Rig, meta: AnimMeta, moves: MovesFile, frames: FramesFile): string[] {
  const out: string[] = [];
  if (meta.defaults.length) out.push(`${meta.defaults.length} 个公共动作还是默认人偶：${meta.defaults.join('、')}（自制 idle / walk_f / walk_b 观感提升最明显）`);

  const few = Object.entries(meta.actions)
    .filter(([n, a]) => n.startsWith('move_') && a.keys !== undefined && a.keys < MIN_KEYS)
    .map(([n, a]) => `${n.slice('move_'.length)} ${a.keys}`);
  if (few.length) out.push(`关键帧偏少（建议每招 ≥ ${MIN_KEYS}）：${few.join('、')}`);

  for (const [name, a] of Object.entries(meta.actions)) {
    const anim = rig.anims.get(name);
    if (!anim) continue;
    const stats = bodyStats(frames.body ?? STANDARD_BODY);
    const step = name === 'walk_f' ? stats.walkF : name === 'walk_b' ? -stats.walkB : 0;
    for (const side of ['L', 'R', 'L_toe', 'R_toe'] as const) {
      const s = a.markers[`lock_${side}_start`];
      const e = a.markers[`lock_${side}_end`];
      if (s === undefined || e === undefined || e <= s) continue;
      const foot = side.endsWith('_toe') ? `toe_${side[0]}` : `foot_${side}`;
      const p0 = sampleWorld(rig, anim, frameTime(s, meta.fps)).pos.get(foot);
      if (!p0) continue;
      let worst = 0;
      for (let f = s + 1; f <= e; f++) {
        const p = sampleWorld(rig, anim, frameTime(f, meta.fps)).pos.get(foot)!;
        worst = Math.max(worst, Math.hypot(p[0] - p0[0] + (f - s) * step / 1000,
          p[1] - p0[1], side.endsWith('_toe') ? p[2] - p0[2] : 0));
      }
      const mm = Math.round(worst * 1000);
      if (mm > SLIDE_MM) out.push(`脚滑：${name} ${side[0] === 'L' ? '左' : '右'}脚${side.endsWith('_toe') ? '前掌' : ''}锁地段（${s}–${e} 帧）滑了 ${mm} mm`);
    }
  }

  for (const [slot, def] of Object.entries(moves.moves) as [Slot, NonNullable<MovesFile['moves'][Slot]>][]) {
    const b = frames.moves[slot];
    const anim = rig.anims.get(moveAction(slot));
    const parts = def.attackParts;
    if (!b || !anim || !parts.length || def.block === 'projectile' || def.block === 'anti_air') continue; // 抛射物、对空（主要是纵向运动）不按水平伸展判断
    const total = Math.min(b.startup + b.active + 1, b.startup + b.active + b.recovery);
    let best = -Infinity;
    let bestF = 0;
    for (let f = 1; f <= total; f++) {
      const w = sampleWorld(rig, anim, frameTime(f, meta.fps));
      const root = w.pos.get('pelvis')?.[0] ?? 0; // 相对骨盆，去掉整体位移
      for (const p of parts) {
        const q = w.pos.get(p.to);
        // 保持伸出的姿势会有一段几乎相同的最大值：取这一段的最后一帧（1 mm 容差）
        if (q && q[0] - root >= best - 0.001) { best = Math.max(best, q[0] - root); bestF = f; }
      }
    }
    const a0 = b.startup + 1;
    const a1 = b.startup + b.active;
    if (bestF < a0 - 1) out.push(`${slot}：攻击部位伸得最远是第 ${bestF} 帧，生效段是 ${a0}–${a1} 帧（看起来打到的时刻和判定对不上）`);
  }

  return out.length > MAX_LINES ? [...out.slice(0, MAX_LINES - 1), `……另有 ${out.length - MAX_LINES + 1} 条`] : out;
}

/** 提示只是附加信息：任何异常都不能让构建失败 */
export function safeQualityHints(rig: Rig, meta: AnimMeta, moves: MovesFile, frames: FramesFile): string[] {
  try { return qualityHints(rig, meta, moves, frames); } catch { return []; }
}
