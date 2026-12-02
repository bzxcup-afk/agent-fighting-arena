// 绛纱狐：短诱空，挥空用点爪/扑食惩罚。rng 是对象。
let I;
let STYLE;

export function init(info) {
  I = info;
  const oppMoves = (info.opponent && info.opponent.moves) ? info.opponent.moves : {};
  const keys = Object.keys(oppMoves);
  STYLE = { hasProj: false, hasCounter: false, hasRush: false, hasAA: false };
  for (let i = 0; i < keys.length; i++) {
    const m = oppMoves[keys[i]];
    if (!m) continue;
    if (m.block === 'projectile') STYLE.hasProj = true;
    if (m.block === 'counter') STYLE.hasCounter = true;
    if (m.block === 'rush' || (m.travel && m.travel > 800)) STYLE.hasRush = true;
    if (m.block === 'anti_air') STYLE.hasAA = true;
  }
}

function press(m) {
  if (!m || !m.input) return { dir: 5, buttons: [] };
  return { dir: m.input.dir, buttons: m.input.buttons.slice() };
}

function moveFrame(ftr, table) {
  if (!ftr || !ftr.move) return 0;
  const m = table[ftr.move];
  if (!m) return ftr.phaseFrame || 0;
  if (ftr.phase === 'startup') return ftr.phaseFrame;
  if (ftr.phase === 'active') return m.startup + ftr.phaseFrame;
  if (ftr.phase === 'recovery') return m.startup + m.active + ftr.phaseFrame;
  return ftr.phaseFrame || 0;
}

function readOpp(obs) {
  const o = obs.opponent;
  const table = I.opponent.moves || {};
  const m = o.move ? table[o.move] : null;
  const seen = m ? moveFrame(o, table) : 0;
  const actual = seen + (obs.delay || 0);
  return { m: m, actual: actual, remaining: m ? m.total - actual : 0 };
}

function startDash(memory, dir) {
  memory.dash = 2;
  memory.dashDir = dir;
  return { dir: dir, buttons: [] };
}

export function decide(obs, memory, strategy, rng) {
  if (!memory.t) {
    memory.t = 0;
    memory.bait = 0;
    memory.dash = 0;
    memory.ctrCd = 0;
  }
  memory.t += 1;
  if (memory.ctrCd > 0) memory.ctrCd -= 1;

  const me = obs.self;
  const opp = obs.opponent;
  const d = obs.distance;
  const moves = I.self.moves || {};
  const jab = moves['5L'];
  const heavy = moves['5H'];
  const low = moves['2L'];
  const jh = moves['j.H'];
  const ctr = moves['5SP'];
  const rush = moves['6SP'];
  const aa = moves['2SP'];
  const sup = moves['super'];
  const info = readOpp(obs);
  const jabReach = jab ? jab.reach : 800;
  const desperate = obs.timeLeft < 1200 && me.hp <= opp.hp + 20;

  if (memory.dash) {
    const step = memory.dash;
    memory.dash = step - 1;
    if (step === 2) return { dir: 5, buttons: [] };
    return { dir: memory.dashDir || 6, buttons: [] };
  }

  if (me.combo > 0) return { dir: 4, buttons: ['G'] };

  if (me.air) {
    if (memory.emptyJump) return { dir: 5, buttons: [] };
    if (jh && d < 1100 && me.vy < 0 && !opp.air) return press(jh);
    return { dir: 5, buttons: [] };
  }
  memory.emptyJump = false;

  if (me.move && me.phase) {
    const cancelable = me.move === '5L' || me.move === '5H';
    if (cancelable && rush) {
      if (me.phase === 'active') {
        if (me.meter >= 1000 && sup) return press(sup);
        return press(rush);
      }
      if (me.phase === 'recovery' && me.phaseFrame <= 4 && opp.combo > 0) {
        return press(rush);
      }
    }
    if (me.phase === 'recovery') return { dir: 4, buttons: [] };
    return { dir: 6, buttons: [] };
  }

  const projs = obs.projectiles || [];
  for (let i = 0; i < projs.length; i++) {
    const p = projs[i];
    if (p.mine) continue;
    const px = Math.abs(p.x - me.x);
    const closing = (me.facing === 1 && p.vx < 0) || (me.facing === -1 && p.vx > 0);
    if (closing && px < 2400) {
      const eta = Math.abs(p.vx) > 1 ? px / Math.abs(p.vx) : 99;
      if (eta < 24) {
        if (d > 900 && eta > 7 && eta < 20) return { dir: 8, buttons: [] };
        if (rush && d > 1200 && eta > 12) return press(rush);
        return { dir: 4, buttons: [] };
      }
    }
  }

  if (opp.air && aa && d < 1400 && opp.y > me.y + 350) return press(aa);

  if (info.m) {
    const atkEnd = info.m.startup + info.m.active;
    const inStartup = info.actual < info.m.startup;
    const inActive = info.actual >= info.m.startup && info.actual <= atkEnd;
    const inRec = info.actual > atkEnd && info.remaining > 0;
    const reach = info.m.reach || 0;
    const cover = reach + (info.m.travel || 0);
    const willWhiff = d > cover + 200;
    const swingingAtUs = (inStartup || inActive) && d <= cover + 160;
    const isProj = info.m.block === 'projectile';

    if (swingingAtUs && ctr && !isProj && d < 1200 && !opp.air && memory.ctrCd <= 0) {
      const stillOut = inActive ? (atkEnd - info.actual) : (info.m.startup - info.actual + info.m.active);
      if (stillOut >= 7 && rng.chance(0.35)) {
        memory.ctrCd = 48;
        return press(ctr);
      }
    }

    if (swingingAtUs && !willWhiff && !desperate) {
      if (info.m.guard === 'low') return { dir: 1, buttons: [] };
      return { dir: 4, buttons: [] };
    }

    if (inStartup && d < cover + 40 && d > cover - 400 && !isProj) {
      return { dir: 4, buttons: [] };
    }

    const punishable = (inRec || (willWhiff && info.actual >= info.m.startup)) && info.remaining > 0;
    if (punishable) {
      if (me.meter >= 1000 && sup && info.remaining >= (sup.startup || 20) && d < 2400) return press(sup);
      if (jab && d <= jabReach + 40 && info.remaining >= jab.startup) return press(jab);
      if (rush && d > 600 && d < (rush.travel || 1600) + 800 && info.remaining >= 10) return press(rush);
      if (d > jabReach && info.remaining >= 8) return startDash(memory, 6);
      if (jab && d < 1600) return press(jab);
    }
  }

  if (desperate) {
    if (d > 900 && rush) return press(rush);
    if (d <= jabReach + 80 && jab) return press(jab);
    return { dir: 6, buttons: [] };
  }

  if (d <= jabReach + 80) {
    if (opp.combo > 0 && jab) return press(jab);
    if (d < 900 && rng.chance(STYLE.hasCounter ? 0.2 : 0.12)) return { dir: 6, buttons: ['G'] };
    if (low && rng.chance(0.18)) return press(low);
    if (jab && rng.chance(0.5)) return press(jab);
    if (heavy && rng.chance(0.1) && !STYLE.hasCounter) return press(heavy);
    if (rng.chance(0.18) && obs.wallBack > 800) return startDash(memory, 4);
    return { dir: 4, buttons: [] };
  }

  if (d < 2400) {
    memory.bait += 1;
    if (obs.wallBack < 700) memory.bait = 99;
    const toward = (me.facing === 1 && opp.vx < -12) || (me.facing === -1 && opp.vx > 12);

    if (STYLE.hasProj) {
      if (memory.bait > 28 && rush && d > 900) {
        memory.bait = 0;
        return press(rush);
      }
      if (rng.chance(0.1)) return { dir: 9, buttons: [] };
      return { dir: 6, buttons: [] };
    }

    if (memory.bait > 48) {
      memory.bait = 0;
      if (rush && d > 1000 && rng.chance(0.55)) return press(rush);
      if (jab && d < jabReach + 200) return press(jab);
      return { dir: 6, buttons: [] };
    }

    if (toward && rng.chance(0.7)) return { dir: 4, buttons: [] };
    if (heavy && d <= (heavy.reach || 0) + 20 && rng.chance(0.1) && !STYLE.hasCounter) return press(heavy);
    if (rng.chance(0.04) && obs.wallBack > 1100) {
      memory.emptyJump = true;
      return { dir: 8, buttons: [] };
    }
    if (rng.chance(0.12) && obs.wallBack > 900) return startDash(memory, 4);
    if (rng.chance(0.45)) return { dir: 4, buttons: [] };
    if (rng.chance(0.25)) return { dir: 5, buttons: [] };
    return { dir: 6, buttons: [] };
  }

  memory.bait = 0;
  if (rush && d > 2000 && rng.chance(STYLE.hasProj ? 0.22 : 0.08)) return press(rush);
  if (d > 3000 && rng.chance(0.22)) return startDash(memory, 6);
  return { dir: 6, buttons: [] };
}
