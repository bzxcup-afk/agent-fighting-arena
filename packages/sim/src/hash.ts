import { ALL_SLOTS } from '@arena/spec';
import { MODES, PHASES, type World } from './types';

/** 把完整状态按固定顺序展开成整数，再做 FNV-1a 32 位哈希 */
export function hashWorld(w: World): string {
  const ints: number[] = [w.frame, w.af, w.hitstop, w.round, w.timer, w.wins[0], w.wins[1], w.draws, PHASES.indexOf(w.phase), w.pauseLeft];
  for (const f of w.fighters) {
    ints.push(
      f.x, f.y, f.vx, f.vy, f.facing, f.air ? 1 : 0, f.airAtk ? 1 : 0, f.hp, f.meter, MODES.indexOf(f.mode), f.t, f.dur,
      f.crouching ? 1 : 0, f.move ? ALL_SLOTS.indexOf(f.move) : -1, f.mf, f.contact ? 1 : 0, f.airDir, f.combo, f.comboStart, f.juggle,
    );
  }
  for (const p of w.projectiles) ints.push(p.owner, p.x, p.y, p.vx, p.r, p.life, p.hits, p.cooldown);
  let h = 0x811c9dc5;
  for (const v of ints) {
    let x = v | 0;
    for (let k = 0; k < 4; k++) {
      h ^= x & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
      x >>>= 8;
    }
  }
  return h.toString(16).padStart(8, '0');
}
