// 烬鳞：远烬息、中爪探、近翅/低尾混、对空升翅、尾枪带冷却只用于罚和确认。
let I;

export function init(info) {
  I = info;
}

function press(m) {
  return { dir: m.input.dir, buttons: m.input.buttons.slice() };
}

function oppMove(obs) {
  const slot = obs.opponent.move;
  if (!slot) return null;
  if (slot === 'throw') {
    return { slot: 'throw', guard: 'mid', startup: 5, active: 1, recovery: 20, reach: 900, block: 'throw', travel: 0 };
  }
  return I.opponent.moves[slot] || null;
}

function attacking(f) {
  return !!(f.move && (f.phase === 'startup' || f.phase === 'active'));
}

function inRecovery(f) {
  return !!(f.move && f.phase === 'recovery');
}

function myProj(obs) {
  const ps = obs.projectiles;
  for (let i = 0; i < ps.length; i++) if (ps[i].mine) return ps[i];
  return null;
}

function oppProj(obs) {
  const ps = obs.projectiles;
  for (let i = 0; i < ps.length; i++) if (!ps[i].mine) return ps[i];
  return null;
}

function busy(obs) {
  if (obs.self.move && (obs.self.phase === 'startup' || obs.self.phase === 'active')) return true;
  const m = obs.self.mode;
  return m === 'hitstun' || m === 'knockdown' || m === 'wakeup' || m === 'thrown' || m === 'blockstun';
}

function cancelWindow(obs) {
  const slot = obs.self.move;
  if (!slot) return false;
  const mv = I.self.moves[slot];
  if (!mv || !mv.cancel || mv.cancel.indexOf('special') < 0) return false;
  return obs.self.phase === 'active' || obs.self.phase === 'recovery';
}

function recLeftEst(obs, om) {
  if (!om) return 0;
  const delay = obs.delay || 10;
  return (om.recovery || 12) - (obs.opponent.phaseFrame || 1) - delay;
}

function threatReach(om) {
  if (!om) return 900;
  return (om.reach || 900) + (om.travel || 0) + (om.grabRange || 0);
}

function kitFlags() {
  const moves = I.opponent.moves;
  let hasProj = false;
  let hasLow = false;
  let hasAA = false;
  let hasCounter = false;
  let hasRush = false;
  const keys = Object.keys(moves);
  for (let i = 0; i < keys.length; i++) {
    const m = moves[keys[i]];
    if (!m) continue;
    if (m.block === 'projectile') hasProj = true;
    if (m.guard === 'low') hasLow = true;
    if (m.block === 'anti_air' || m.rise > 0) hasAA = true;
    if (m.block === 'counter') hasCounter = true;
    if (m.travel > 400) hasRush = true;
  }
  return { hasProj, hasLow, hasAA, hasCounter, hasRush };
}

export function decide(obs, memory, strategy, rng) {
  if (!memory.boot) {
    memory.boot = true;
    memory.techLeft = 0;
    memory.blockUntil = 0;
    memory.blockDir = 4;
    memory.lastThrow = -99;
    memory.rushAt = -99;
  }

  const M = I.self.moves;
  const d = obs.distance;
  const delay = obs.delay || 10;
  const agg = (strategy && strategy.aggression != null) ? strategy.aggression : 58;
  const patience = (strategy && strategy.patience != null) ? strategy.patience : 45;
  const jab = M['5L'];
  const wing = M['5H'];
  const tail = M['2L'];
  const jumpH = M['j.H'];
  const spit = M['5SP'];
  const rush = M['6SP'];
  const dp = M['2SP'];
  const superMv = M['super'];
  const om = oppMove(obs);
  const flags = kitFlags();
  const clawR = jab ? jab.reach : 920;
  const wingR = wing ? wing.reach : 700;
  const tailR = tail ? tail.reach : 600;
  const rushCover = rush ? (rush.reach + rush.travel) : 2200;
  const throwR = (obs.self.body && obs.self.body.throwRange) ? obs.self.body.throwRange : 900;
  const oppAir = obs.opponent.air && obs.opponent.mode !== 'hitstun';
  const patient = flags.hasCounter || (flags.hasProj && !flags.hasRush);

  if (memory.techLeft > 0) {
    memory.techLeft--;
    if (d < throwR + 200) return { dir: 6, buttons: ['G'] };
  }

  if (obs.self.mode === 'knockdown' || obs.self.mode === 'thrown') {
    return { dir: 5, buttons: [] };
  }

  if (obs.self.mode === 'wakeup') {
    const wf = obs.self.phaseFrame || 1;
    if (wf >= 15) {
      if (superMv && obs.self.meter >= superMv.meterCost && attacking(obs.opponent) && d < 1600) {
        return press(superMv);
      }
      if (dp && attacking(obs.opponent) && d < 1400 && rng.chance(0.4)) return press(dp);
      if (om && om.guard === 'low') return { dir: 1, buttons: [] };
      return { dir: flags.hasLow ? 1 : 4, buttons: [] };
    }
    return { dir: 5, buttons: [] };
  }

  if (dp && !obs.self.air && oppAir && obs.opponent.y > 240 && d < (dp.reach + 450) && d > 160) {
    return press(dp);
  }

  if (superMv && obs.self.meter >= superMv.meterCost && !obs.self.air) {
    if (attacking(obs.opponent) && d < 1400 && om && om.block !== 'projectile') {
      const est = (obs.opponent.phaseFrame || 1) + delay;
      const about = obs.opponent.phase === 'active' || (obs.opponent.phase === 'startup' && est >= (om.startup || 8) - 2);
      if (about && (obs.opponent.phase === 'active' || (om.startup || 10) >= 12)) {
        return press(superMv);
      }
    }
  }

  if (!obs.self.air && attacking(obs.opponent) && om && om.block !== 'projectile' && om.block !== 'teleport' && om.block !== 'buff') {
    const threat = threatReach(om) + 280;
    if (d < threat || (om.block === 'anti_air' && d < 1900) || om.block === 'throw') {
      const est = (obs.opponent.phaseFrame || 1) + delay;
      const about = obs.opponent.phase === 'active' || (obs.opponent.phase === 'startup' && est >= (om.startup || 10) - 6);
      if (about) {
        let dir = 4;
        if (om.guard === 'low' || om.block === 'rush') dir = 1;
        else if (om.guard === 'high') dir = 4;
        else dir = flags.hasLow ? (rng.chance(0.55) ? 1 : 4) : 4;
        memory.blockUntil = obs.frame + 10;
        memory.blockDir = dir;
        return { dir, buttons: [] };
      }
    }
  }

  const op = oppProj(obs);
  if (op && !obs.self.air) {
    const closing = (op.vx * obs.self.facing) < 0;
    const px = Math.abs(op.x - obs.self.x);
    if (closing && px < 3200) {
      if (spit && !myProj(obs) && px > 700 && rng.chance(0.62)) return press(spit);
      if (superMv && obs.self.meter >= superMv.meterCost && px < 1100 && d < 1300) return press(superMv);
      if (px < 1600 && !flags.hasAA && rng.chance(0.35)) return { dir: 9, buttons: [] };
      if (px < 1900) {
        memory.blockUntil = obs.frame + 8;
        memory.blockDir = 4;
        return { dir: 4, buttons: [] };
      }
    }
  }

  if (cancelWindow(obs) && !obs.self.air) {
    const hitConfirm = obs.opponent.mode === 'hitstun' || obs.opponent.combo > 0;
    const canSuper = superMv && obs.self.meter >= superMv.meterCost && I.self.moves[obs.self.move] && I.self.moves[obs.self.move].cancel.indexOf('super') >= 0;
    if (hitConfirm) {
      if (canSuper && d < 1600) return press(superMv);
      if (dp && (oppAir || obs.opponent.y > 200) && d < 1700) return press(dp);
      if (rush && d > 420 && d < rushCover) {
        memory.rushAt = obs.frame;
        return press(rush);
      }
      if (spit && !myProj(obs) && d > 900) return press(spit);
    } else if (spit && !myProj(obs) && d > 1200) {
      return press(spit);
    }
  }

  if (busy(obs)) return { dir: 5, buttons: [] };

  if (obs.self.air) {
    if (jumpH && d < jumpH.reach + 200 && obs.self.vy <= 40) return press(jumpH);
    return { dir: 5, buttons: [] };
  }

  if (memory.blockUntil > obs.frame && d < clawR + 400) {
    return { dir: memory.blockDir, buttons: [] };
  }

  if (inRecovery(obs.opponent) && om) {
    const left = recLeftEst(obs, om);
    if (left > (jab ? jab.startup : 12) + 1 && d <= clawR + 60 && jab) return press(jab);
    if (left > (wing ? wing.startup : 16) + 1 && d <= wingR + 90 && wing) return press(wing);
    if (left > (rush ? rush.startup : 18) + 1 && rush && d > 700 && d < rushCover) {
      memory.rushAt = obs.frame;
      return press(rush);
    }
    if (left > (tail ? tail.startup : 13) + 1 && tail && d <= tailR + 80) return press(tail);
    if (left > 8 && d > clawR && d < 2400) return { dir: 6, buttons: [] };
  }

  if (d <= throwR + 30 && !obs.opponent.air) {
    if (obs.frame - memory.lastThrow > 55 && rng.chance(0.10)) {
      memory.techLeft = 8;
      memory.lastThrow = obs.frame;
      return { dir: 6, buttons: ['G'] };
    }
    if (tail && rng.chance(0.32)) return press(tail);
    if (wing && d <= wingR + 40 && rng.chance(0.28)) return press(wing);
    if (jab && rng.chance(0.58)) return press(jab);
    return { dir: rng.chance(0.55) ? 1 : 4, buttons: [] };
  }

  if (d <= Math.max(wingR, tailR) + 80) {
    if (oppAir && dp) return press(dp);
    if (wing && rng.chance(0.36)) return press(wing);
    if (tail && rng.chance(0.30)) return press(tail);
    if (jab && rng.chance(0.48)) return press(jab);
    if (rng.chance(0.28)) return { dir: 1, buttons: [] };
    return { dir: 4, buttons: [] };
  }

  if (d <= clawR + 90) {
    if (oppAir && dp) return press(dp);
    if (jab && rng.chance(0.56 + (100 - patience) / 400)) return press(jab);
    if (tail && d <= tailR + 150 && rng.chance(0.16)) return press(tail);
    if (rng.chance(0.22)) return { dir: 4, buttons: [] };
    return { dir: 6, buttons: [] };
  }

  if (spit && !myProj(obs) && !oppAir && d > 1200 && d < 4500) {
    const fire = flags.hasProj ? 0.46 : 0.30;
    if (rng.chance(fire + (100 - agg) / 340)) return press(spit);
  }

  if (rush && !patient && d < 2500 && d > 1550 && !op && obs.frame - memory.rushAt > 96 && rng.chance(0.035 + agg / 900)) {
    memory.rushAt = obs.frame;
    return press(rush);
  }

  if (!flags.hasAA && rng.chance(0.04) && d > 1400 && d < 2400 && op) return { dir: 9, buttons: [] };
  if (rng.chance(0.14 + patience / 480)) return { dir: 4, buttons: [] };
  return { dir: 6, buttons: [] };
}
