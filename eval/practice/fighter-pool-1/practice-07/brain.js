// 刺尾翼龙 AI：毒液控距、翼冲抢身、近身翼拍/扫尾/投，对空展翼。rng 是对象。
let I;

export function init(info) {
  I = info;
}

const press = (m) => ({ dir: m.input.dir, buttons: m.input.buttons.slice() });

function mv(obs, slot) {
  const t = I.opponent && I.opponent.moves;
  return slot && t && t[slot] ? t[slot] : null;
}

export function decide(obs, memory, strategy, rng) {
  const me = obs.self;
  const op = obs.opponent;
  const d = obs.distance;
  const M = I.self.moves;
  const jab = M['5L'];
  const heavy = M['5H'];
  const low = M['2L'];
  const airH = M['j.H'];
  const spit = M['5SP'];
  const rush = M['6SP'];
  const aa = M['2SP'];
  const superM = M['super'];
  const throwRange = (me.body && me.body.throwRange) || 900;
  const om = mv(obs, op.move);
  const myProj = obs.projectiles.some((p) => p.mine);
  const theirProj = obs.projectiles.find((p) => !p.mine);
  const reachJ = jab ? jab.reach + 260 : 900;
  const reachH = heavy ? heavy.reach + 260 : 1000;
  const reachL = low ? low.reach + 240 : 850;

  if (!memory.blockUntil) memory.blockUntil = 0;
  if (!memory.noRushUntil) memory.noRushUntil = 0;
  if (!memory.aaUntil) memory.aaUntil = 0;

  if (op.phase === 'startup' || op.phase === 'active') {
    memory.blockUntil = obs.frame + (obs.delay || 10) + 10;
  }

  if (me.air) {
    if (airH && d < reachH && me.vy <= 8) return press(airH);
    return { dir: d > 1000 ? 6 : 5, buttons: [] };
  }

  if (me.move === '5L' && (me.phase === 'active' || me.phase === 'recovery')) {
    if (op.air && aa) return press(aa);
    if (spit && !myProj && d > 1400) return press(spit);
    if (rush && d > 1100 && d < 2200 && obs.frame >= memory.noRushUntil) return press(rush);
  }

  if (superM && me.meter >= 1000) {
    if (op.phase === 'active' && d < 1500) return press(superM);
    if (op.phase === 'startup' && om && (om.startup || 10) >= 12 && d < 1400 && op.phaseFrame <= 6) {
      return press(superM);
    }
  }

  if (aa && op.air && d < 1550 && op.y > 500 && obs.frame >= memory.aaUntil) {
    memory.aaUntil = obs.frame + 42;
    return press(aa);
  }

  if (op.move === 'throw' && d < throwRange + 280) return { dir: 6, buttons: ['G'] };
  if (om && om.block === 'command_grab' && d < (om.grabRange || 900) + 220) {
    return { dir: 6, buttons: ['G'] };
  }

  const threat = d < 2200 && (op.phase === 'active' || op.phase === 'startup' || obs.frame < memory.blockUntil);
  if (threat) {
    if (om && om.travel > 0 && superM && me.meter >= 1000 && rng.chance(0.35)) return press(superM);
    if (om && om.guard === 'low') return { dir: 1, buttons: [] };
    if (om && om.guard === 'high') return { dir: 4, buttons: [] };
    if (om && om.block === 'anti_air') return { dir: 1, buttons: [] };
    return { dir: rng.chance(0.4) ? 1 : 4, buttons: [] };
  }

  if (theirProj) {
    const towardMe = (theirProj.vx * me.facing) < 0;
    if (towardMe && d > 1000) {
      if (rng.chance(0.4) && rush && obs.frame >= memory.noRushUntil) {
        memory.noRushUntil = obs.frame + 50;
        return press(rush);
      }
      if (rng.chance(0.5)) return { dir: 8, buttons: [] };
      return { dir: 4, buttons: [] };
    }
  }

  if (op.phase === 'recovery' && d < 2200) {
    if (superM && me.meter >= 1000 && d < 1500 && rng.chance(0.45)) return press(superM);
    if (d <= reachJ && jab) return press(jab);
    if (d <= reachH && heavy) return press(heavy);
    if (d > 1000 && rush && obs.frame >= memory.noRushUntil) {
      memory.noRushUntil = obs.frame + 50;
      return press(rush);
    }
    if (d <= reachL && low) return press(low);
  }

  if (spit && !myProj && d > 1800 && d < 4200 && !op.air && rng.chance(0.62)) {
    return press(spit);
  }

  if (d <= reachJ) {
    const r = rng.next();
    if (d < throwRange - 20 && !op.air && r < 0.12) return { dir: 6, buttons: ['G'] };
    if (low && r < 0.36) return press(low);
    if (jab && r < 0.78) return press(jab);
    if (heavy && r < 0.9 && d > 500) return press(heavy);
    return { dir: 4, buttons: [] };
  }

  if (d <= reachH) {
    const r = rng.next();
    if (heavy && r < 0.5) return press(heavy);
    if (low && r < 0.7) return press(low);
    if (r < 0.85) return { dir: 6, buttons: [] };
    return { dir: 4, buttons: [] };
  }

  if (rush && d > 1500 && d < 2600 && obs.frame >= memory.noRushUntil && rng.chance(0.18)) {
    memory.noRushUntil = obs.frame + 55;
    return press(rush);
  }

  if (d > 900) return { dir: 6, buttons: [] };
  return { dir: 4, buttons: [] };
}
