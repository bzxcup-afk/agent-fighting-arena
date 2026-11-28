// 诱灯蛾：按对手类型切换。压制型用灯笼点刺+突进；控距型跳过火球再贴身投；防反型少出招、贴近再投。
let I;

export function init(info) {
  I = info;
  const om = info.opponent.moves || {};
  I.opp = om;
  I.hasProj = false;
  I.hasCounter = false;
  I.oppMaxReach = 900;
  for (const k of Object.keys(om)) {
    const m = om[k];
    if (!m) continue;
    if (m.block === 'projectile') I.hasProj = true;
    if (m.block === 'counter') I.hasCounter = true;
    if (m.reach && m.reach > I.oppMaxReach) I.oppMaxReach = m.reach;
  }
}

const press = (m) => ({ dir: m.input.dir, buttons: m.input.buttons.slice() });

function num(v, d) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function modeOf(f) {
  return String((f && f.mode) || '');
}

function attacking(f) {
  return !!(f && f.move && (f.phase === 'startup' || f.phase === 'active'));
}

function recovering(f) {
  return !!(f && f.move && f.phase === 'recovery');
}

function oppMove(obs) {
  const slot = obs.opponent.move;
  return (slot && I.opp && I.opp[slot]) || null;
}

function recLeft(f, mv, delay) {
  if (!f || !mv || f.phase !== 'recovery') return 0;
  return Math.max(0, mv.recovery - num(f.phaseFrame, 1) - delay);
}

function inFrontProj(obs) {
  const ps = obs.projectiles || [];
  const sx = obs.self.x;
  const face = obs.self.facing || 1;
  let best = 0;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.mine) continue;
    const dx = p.x - sx;
    const ahead = dx * face > 80;
    const closing = p.vx * face < 0;
    const dist = Math.abs(dx);
    if (ahead && closing && dist < 2400 && p.y < 1600) {
      if (best === 0 || dist < best) best = dist;
    }
  }
  return best;
}

function backingAway(obs) {
  return num(obs.opponent.vx, 0) * (obs.self.facing || 1) > 10;
}

function canThrow(obs) {
  const opp = obs.opponent;
  const d = num(obs.distance, 9999);
  if (d > 820) return false;
  if (opp.air) return false;
  if (backingAway(obs) && d > 600) return false;
  const md = modeOf(opp);
  if (md.indexOf('hit') >= 0) return false;
  if (md.indexOf('block') >= 0) return false;
  if (md.indexOf('knock') >= 0) return false;
  if (md.indexOf('down') >= 0) return false;
  return true;
}

export function decide(obs, memory, strategy, rng) {
  if (!memory.t) {
    memory.t = 0;
    memory.blockedRush = 0;
    memory.seenCounter = 0;
    memory.throwCd = 0;
  }
  memory.t += 1;

  const moves = I.self.moves || {};
  const me = obs.self;
  const opp = obs.opponent;
  const d = num(obs.distance, 2000);
  const delay = num(obs.delay, 10);
  const jab = moves['5L'];
  const poke = moves['5H'];
  const sweep = moves['2L'];
  const jh = moves['j.H'];
  const cnt = moves['5SP'];
  const rush = moves['6SP'];
  const aa = moves['2SP'];
  const sup = moves['super'];
  const jabR = jab ? jab.reach : 700;
  const pokeR = poke ? poke.reach : 1100;
  const oppM = oppMove(obs);
  const oppReach = (oppM && oppM.reach) ? oppM.reach : I.oppMaxReach;
  const oppIsProj = !!(oppM && oppM.block === 'projectile');
  const oppIsCounter = !!(oppM && oppM.block === 'counter');
  if (oppIsCounter) memory.seenCounter = memory.t;

  const vsCounter = I.hasCounter || (memory.t - memory.seenCounter < 180);
  const vsZoner = I.hasProj;

  if ((me.move === '5L' || me.move === '5H') && me.phase === 'recovery') {
    const hit = opp.combo > 0 || modeOf(opp).indexOf('hit') >= 0;
    if (hit && rush && !vsCounter) return press(rush);
  }

  if (me.air) {
    if (jh && d < 1100 && num(me.vy, 0) <= 0) return press(jh);
    return { dir: d > 700 ? 6 : 5, buttons: [] };
  }

  if (aa && opp.air && d < 1550 && num(opp.y, 0) > 220) return press(aa);

  if (sup && me.meter >= 1000) {
    if (attacking(opp) && d < 1500 && !oppIsProj && !oppIsCounter) return press(sup);
    if (recovering(opp) && d < 1900 && recLeft(opp, oppM, delay) >= 10) return press(sup);
  }

  const pd = inFrontProj(obs);
  if (pd > 0 && pd < 2200) return { dir: 9, buttons: [] };
  if (vsZoner && oppIsProj && d > 900) return { dir: 9, buttons: [] };

  if (oppIsCounter) {
    if (canThrow(obs) && memory.t >= memory.throwCd) {
      memory.throwCd = memory.t + 12;
      return { dir: 5, buttons: ['G'] };
    }
    if (d < 1000) return { dir: 4, buttons: [] };
    return { dir: 6, buttons: [] };
  }

  if (attacking(opp) && !oppIsProj && !opp.air && d < oppReach + 180) {
    if (cnt && oppM && oppM.startup >= 15 && opp.phase === 'startup' && num(opp.phaseFrame, 9) <= 3) {
      return press(cnt);
    }
    if (oppM && oppM.guard === 'low') return { dir: 1, buttons: [] };
    return { dir: 4, buttons: [] };
  }

  if (recovering(opp)) {
    const rec = recLeft(opp, oppM, delay);
    if (jab && d <= jabR + 30 && rec >= 7) return press(jab);
    if (!vsCounter && poke && d <= pokeR + 40 && rec >= 12) return press(poke);
    if (!vsCounter && !vsZoner && rush && d < 2000 && rec >= 12 && memory.t - memory.blockedRush > 40) {
      return press(rush);
    }
    if (canThrow(obs) && rec >= 4 && memory.t >= memory.throwCd) {
      memory.throwCd = memory.t + 12;
      return { dir: 5, buttons: ['G'] };
    }
  }

  if (d <= jabR + 40) {
    const blocking = modeOf(opp).indexOf('block') >= 0;
    if (blocking) {
      if (sweep && rng.chance(0.55)) return press(sweep);
      if (jab) return press(jab);
      return { dir: 2, buttons: [] };
    }
    if (canThrow(obs) && memory.t >= memory.throwCd && (vsCounter || rng.chance(vsZoner ? 0.4 : 0.22))) {
      memory.throwCd = memory.t + 12;
      return { dir: 5, buttons: ['G'] };
    }
    if (vsCounter) {
      if (jab && d < jabR && rng.chance(0.25)) return press(jab);
      if (canThrow(obs) && memory.t >= memory.throwCd) {
        memory.throwCd = memory.t + 12;
        return { dir: 5, buttons: ['G'] };
      }
      return { dir: d > 620 ? 6 : 5, buttons: [] };
    }
    if (sweep && rng.chance(0.22)) return press(sweep);
    if (jab && rng.chance(0.7)) return press(jab);
    return { dir: 4, buttons: [] };
  }

  if (vsCounter) {
    if (d > 640) return { dir: 6, buttons: [] };
    if (canThrow(obs) && memory.t >= memory.throwCd) {
      memory.throwCd = memory.t + 12;
      return { dir: 5, buttons: ['G'] };
    }
    return { dir: 6, buttons: [] };
  }

  if (vsZoner) {
    if (d > 1200) return { dir: 9, buttons: [] };
    if (d > jabR) return { dir: 6, buttons: [] };
    if (canThrow(obs) && rng.chance(0.4) && memory.t >= memory.throwCd) {
      memory.throwCd = memory.t + 12;
      return { dir: 5, buttons: ['G'] };
    }
    if (jab) return press(jab);
    return { dir: 6, buttons: [] };
  }

  if (d <= pokeR + 60) {
    if (d < I.oppMaxReach - 60 && rng.chance(0.55)) return { dir: 4, buttons: [] };
    if (poke && d > jabR + 60 && rng.chance(0.4)) return press(poke);
    return { dir: d < pokeR - 80 ? 4 : 6, buttons: [] };
  }

  if (d > 2100 && rush && rng.chance(0.12) && memory.t - memory.blockedRush > 50) return press(rush);
  return { dir: 6, buttons: [] };
}
