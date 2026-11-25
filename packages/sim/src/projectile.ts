import { moveOf } from './fighter';
import { circleCircle } from './geometry';
import { RULES } from './rules';
import type { World } from './types';

export function advanceProjectiles(w: World): void {
  for (const p of w.projectiles) {
    p.x += p.vx;
    p.life--;
    if (p.cooldown > 0) p.cooldown--;
  }
  for (const p of w.projectiles) {
    for (const q of w.projectiles) {
      if (p.owner === 0 && q.owner === 1 && p.hits > 0 && q.hits > 0 && circleCircle(p, q)) { p.hits = 0; q.hits = 0; }
    }
  }
  for (const i of [0, 1] as const) {
    const f = w.fighters[i];
    const m = f.mode === 'attack' ? moveOf(f) : null;
    if (m?.block === 'projectile' && m.spawn && f.mf === m.spawn.frame && !w.projectiles.some(p => p.owner === i)) {
      w.projectiles.push({
        owner: i, slot: f.move!, x: f.x + f.facing * m.spawn.x, y: f.y + m.spawn.y,
        vx: f.facing * m.projectile.speed, r: m.projectile.radius, life: m.projectile.lifetime, hits: m.projectile.hits, cooldown: 0,
      });
    }
  }
  pruneProjectiles(w);
}

export function pruneProjectiles(w: World): void {
  const lim = RULES.stageHalf + RULES.projectileMargin;
  w.projectiles = w.projectiles.filter(p => p.hits > 0 && p.life > 0 && Math.abs(p.x) <= lim);
}
