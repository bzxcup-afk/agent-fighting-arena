// Ochre Talon. rng is an object: rng.chance / rng.int / rng.next.
let I, ME, OP, AA, FB, RUSH, SUPER, JAB, HEAVY, LOW, JUMPH;

export function init(info) {
  I = info;
  ME = info.self.moves;
  OP = classify(info.opponent.moves);
  AA = ME['2SP'];
  FB = ME['5SP'];
  RUSH = ME['6SP'];
  SUPER = ME['super'];
  JAB = ME['5L'];
  HEAVY = ME['5H'];
  LOW = ME['2L'];
  JUMPH = ME['j.H'];
}

function classify(moves) {
  const c = {
    proj: null, aa: null, rush: null, grab: null, counter: null,
    lows: [], invuln: [], reach: 900, fast: 99, dp: false, rushLow: false,
  };
  for (const k in moves) {
    const m = moves[k];
    if (!m) continue;
    if (m.block === 'projectile') c.proj = m;
    if (m.block === 'anti_air') { c.aa = m; c.dp = !!m.invuln; }
    if (m.block === 'rush') {
      c.rush = m;
      if (m.guard === 'low') c.rushLow = true;
    }
    if (m.block === 'command_grab') c.grab = m;
    if (m.block === 'counter') c.counter = m;
    if (m.guard === 'low') c.lows.push(m);
    if (m.invuln) c.invuln.push(m);
    if (m.reach > c.reach) c.reach = m.reach;
    if (m.startup < c.fast && m.block === 'strike') c.fast = m.startup;
  }
  return c;
}

function press(slot) {
  const m = ME[slot];
  if (!m) return { dir: 5, buttons: [] };
  return { dir: m.input.dir, buttons: m.input.buttons.slice() };
}
function blk(low) { return { dir: low ? 1 : 4, buttons: [] }; }
function fwd() { return { dir: 6, buttons: [] }; }
function back() { return { dir: 4, buttons: [] }; }
function crouch() { return { dir: 2, buttons: [] }; }
function hop(dir) { return { dir: dir || 8, buttons: ['L'] }; }
function thrw() { return { dir: 6, buttons: ['G'] }; }
function pb() { return { dir: 4, buttons: ['L', 'H'] }; }

function attacking(s) { return !!(s.move && s.phase); }
function inHit(s) {
  const m = s.mode || '';
  return m === 'hitstun' || m === 'hit' || m === 'hurt' || m.indexOf('hit') >= 0;
}
function inBlock(s) {
  const m = s.mode || '';
  return m === 'blockstun' || m === 'block' || m.indexOf('block') >= 0;
}
function inDown(s) {
  const m = s.mode || '';
  return m === 'knockdown' || m === 'wakeup' || m === 'rise' || m.indexOf('knock') >= 0 || m.indexOf('down') >= 0 || m.indexOf('wake') >= 0;
}
function inRec(s) { return attacking(s) && s.phase === 'recovery'; }
function inStart(s) { return attacking(s) && s.phase === 'startup'; }
function inActive(s) { return attacking(s) && s.phase === 'active'; }

function oppMove(obs) {
  const slot = obs.opponent.move;
  return slot ? (I.opponent.moves[slot] || null) : null;
}
function myProj(obs) {
  for (let i = 0; i < obs.projectiles.length; i++) if (obs.projectiles[i].mine) return obs.projectiles[i];
  return null;
}
function theirProj(obs) {
  let best = null, bestD = 1e9;
  for (let i = 0; i < obs.projectiles.length; i++) {
    const p = obs.projectiles[i];
    if (p.mine) continue;
    const d = Math.abs(p.x - obs.self.x);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}
function tti(p, obs) {
  const dx = p.x - obs.self.x;
  if (p.vx * dx >= 0) return 9999;
  const close = Math.abs(p.vx) || 1;
  const dist = Math.abs(dx) - p.r - 220 - obs.delay * close;
  return dist / close;
}
function canCancel(obs) {
  if (!obs.self.move) return false;
  const m = ME[obs.self.move];
  if (!m || !m.cancel || !m.cancel.length) return false;
  return obs.self.phase === 'active' || obs.self.phase === 'recovery';
}
function recLeft(o) {
  const om = I.opponent.moves[o.move];
  if (!om || o.phase !== 'recovery') return 8;
  return Math.max(1, om.recovery - o.phaseFrame) + 4;
}
function hReach() { return HEAVY ? HEAVY.reach : 1400; }
function jReach() { return JAB ? JAB.reach : 900; }
function throwRange(obs) {
  const b = obs.self.body;
  return (b && b.throwRange) ? b.throwRange : 780;
}
function wantLowBlock() {
  return !!(OP.lows.length || OP.rushLow);
}
function guard(obs) {
  return blk(!obs.opponent.air && wantLowBlock());
}
function superHot(o) { return o.meter >= 1000; }

function shouldBlock(obs) {
  const o = obs.opponent;
  const d = obs.distance;
  if (o.air && d < 1900) {
    const om = oppMove(obs);
    if (om && om.guard === 'high') return 'high';
    if (inActive(o) || inStart(o)) return 'high';
  }
  if (inStart(o) || inActive(o)) {
    const om = oppMove(obs);
    if (om && om.block === 'projectile') return 'mid';
    if (om && om.block === 'rush') return om.guard === 'low' ? 'low' : 'mid';
    if (om && om.block === 'anti_air') return 'mid';
    if (om && om.block === 'command_grab') return null;
    const reach = om ? om.reach + (om.travel || 0) + 180 : (OP.reach || 1100);
    if (d < reach + 280) {
      if (om && om.guard === 'low') return 'low';
      if (om && om.guard === 'high') return 'high';
      return wantLowBlock() ? 'low' : 'mid';
    }
  }
  if (d < 1100 && attacking(o)) return wantLowBlock() ? 'low' : 'mid';
  return null;
}

function antiAirNow(obs) {
  if (!AA) return false;
  const o = obs.opponent;
  if (!o.air) return false;
  const d = obs.distance;
  if (d > 1500) return false;
  const y = o.y;
  if (y > 340 && d < 1400) return true;
  if (y > 240 && d < 1180) return true;
  if (inActive(o) && d < 1250 && y > 140) return true;
  return false;
}

function punish(obs) {
  const o = obs.opponent;
  const d = obs.distance;
  if (!(inRec(o) || inHit(o))) return null;
  const left = recLeft(o);
  const om = oppMove(obs);
  const rec = om ? om.recovery : 12;
  const isProj = om && om.block === 'projectile';
  if (obs.self.meter >= 1000 && SUPER && d < SUPER.reach + SUPER.travel + 120 && left > SUPER.startup - 2) {
    return press('super');
  }
  if (d <= jReach() + 20 && JAB && left > JAB.startup) return press('5L');
  if (d <= hReach() + 30 && HEAVY && left > HEAVY.startup) return press('5H');
  if (!isProj && RUSH && d > 1100 && d < 1900 && rec >= 26 && left > RUSH.startup && !superHot(o)) {
    return press('6SP');
  }
  if (d <= jReach() + 60 && JAB) return press('5L');
  if (isProj && d > 1400) return fwd();
  return null;
}

function tickMemory(obs, memory) {
  const s = obs.self;
  const o = obs.opponent;
  if (memory.round !== obs.round) {
    memory.round = obs.round;
    memory.fbBlocked = 0;
    memory.pokeBlocked = 0;
    memory.theirBlocked = 0;
    memory.turtle = false;
    memory.respectRush = 0;
    memory.respectClose = 0;
    memory.stung = 0;
    memory.fbTick = false;
    memory.pokeTick = false;
    memory.theirTick = false;
  }
  if (!memory.t) memory.t = 0;
  memory.t++;
  if (memory.prevHp == null) memory.prevHp = s.hp;
  const lost = memory.prevHp - s.hp;
  if (lost > 20) {
    memory.stung = 40;
    const om = oppMove(obs);
    if (om && om.block === 'rush') memory.respectRush = 240;
    if (obs.distance < 1250) memory.respectClose = 150;
  }
  memory.prevHp = s.hp;
  if (memory.stung) memory.stung--;
  if (memory.respectRush) memory.respectRush--;
  if (memory.respectClose) memory.respectClose--;

  if ((s.move === '5SP' && (inRec(s) || inActive(s)) && inBlock(o)) || (myProj(obs) && inBlock(o))) {
    if (!memory.fbTick) {
      memory.fbTick = true;
      memory.fbBlocked = (memory.fbBlocked || 0) + 1;
      memory.turtle = true;
    }
  } else {
    memory.fbTick = false;
  }
  if (s.move === '5H' && inRec(s) && inBlock(o)) {
    if (!memory.pokeTick) {
      memory.pokeTick = true;
      memory.pokeBlocked = (memory.pokeBlocked || 0) + 1;
      if (memory.pokeBlocked >= 3) memory.turtle = true;
    }
  } else {
    memory.pokeTick = false;
  }
  if (theirProj(obs) && inBlock(s)) {
    if (!memory.theirTick) {
      memory.theirTick = true;
      memory.theirBlocked = (memory.theirBlocked || 0) + 1;
    }
  } else {
    memory.theirTick = false;
  }
  if (inHit(o) && s.move && s.move !== '5SP') {
    memory.turtle = false;
    memory.fbBlocked = 0;
    memory.pokeBlocked = 0;
  }
}

export function decide(obs, memory, strategy, rng) {
  tickMemory(obs, memory);
  const s = obs.self;
  const o = obs.opponent;
  const d = obs.distance;
  const keep = (strategy && strategy.keepout) || 74;
  const aaN = (strategy && strategy.antiAir) || 88;
  const HR = hReach();
  const JR = jReach();
  const TR = throwRange(obs);
  const turtle = !!memory.turtle;
  const hot = superHot(o);
  const zoner = !!OP.proj;
  const chip = (memory.theirBlocked || 0) >= 3;

  if (d < TR + 20 && !s.air && !o.air && !attacking(s) && o.move === 'throw' && inStart(o)) {
    return { dir: 5, buttons: ['G'] };
  }

  if (inDown(s) && !s.air) {
    const left = s.left || 0;
    if (s.knockdown === 'soft' && left <= 3 && left > 0) {
      if (d < 600 && rng.chance(0.24)) return { dir: 6, buttons: ['L'] };
      if (d < 980 && rng.chance(0.38)) return { dir: 4, buttons: ['L'] };
      return { dir: 5, buttons: [] };
    }
    if ((s.mode === 'wakeup' || s.mode === 'rise' || (left <= 2 && s.knockdown)) && d < 1500) {
      if (AA && o.air && d < 1250) return press('2SP');
      return guard(obs);
    }
  }

  if (s.pushblock && s.meter >= 250 && (s.blockChain >= 2 || (s.hp < 260 && s.blockChain >= 1))) return pb();

  if (attacking(s)) {
    if (s.combo > 0 && canCancel(obs)) {
      if (s.meter >= 1000 && SUPER && (o.hp < 320 || s.combo >= 2) && d < 2200) return press('super');
      if (o.air && AA) return press('2SP');
      if (s.move === '5H' && RUSH && d < 1450 && d > 800 && !hot) return press('6SP');
      if (FB && !myProj(obs) && d > 1200 && !turtle && !hot) return press('5SP');
    }
    if (s.move === '6SP' || s.move === 'super') return fwd();
    return guard(obs);
  }

  if (s.air) {
    if (!s.move && JUMPH) {
      if (d < 980 && (o.y < s.y + 180 || s.vy <= 0)) return press('j.H');
      if (d < 740) return press('j.H');
    }
    if (d < 900) return { dir: 4, buttons: [] };
    return { dir: 6, buttons: [] };
  }

  if (antiAirNow(obs) && rng.chance(aaN / 100)) {
    if (s.meter >= 1000 && SUPER && d < 1250 && o.y < 700) return press('super');
    return press('2SP');
  }

  const grab = OP.grab;
  if (grab && !o.air && d < (grab.grabRange || 900) + 80) {
    const om = oppMove(obs);
    if (om && om.block === 'command_grab' && (inStart(o) || inActive(o))) return hop(8);
    if (!attacking(o) && !inHit(o) && !inBlock(o)) {
      const r = rng.next();
      if (r < 0.38) return hop(8);
      if (r < 0.66 && JAB) return press('5L');
      return back();
    }
  }

  const ip = theirProj(obs);
  if (ip) {
    const t = tti(ip, obs);
    const ev = OP.proj && OP.proj.projectile && OP.proj.projectile.evade;
    if (t < 16) {
      if (ev && ev.crouch) return crouch();
      return blk(false);
    }
    if (chip && t > 12 && t < 22 && ev && ev.hop && !OP.dp && d > 1100) return hop(7);
    if (chip && t > 18 && RUSH && d > 1300 && d < 2200 && inRec(o) && !hot) return press('6SP');
    if (t > 20) {
      if (inRec(o)) {
        const p = punish(obs);
        if (p) return p;
      }
      return fwd();
    }
    return blk(false);
  }

  const b = shouldBlock(obs);
  if (b) {
    if (inRec(o) && d < JR + 50) {
      const p = punish(obs);
      if (p) return p;
    }
    if (b === 'low') return blk(true);
    if (b === 'high') return blk(false);
    return guard(obs);
  }

  if (inRec(o) || (inActive(o) && d > (OP.reach || 1100) + 160)) {
    const p = punish(obs);
    if (p) return p;
  }

  if (inDown(o) && !o.air) {
    const left = o.left || 12;
    if (d > 1400) return fwd();
    if (left > 16 && FB && !myProj(obs) && d > 900 && !turtle && !hot) return press('5SP');
    if (left > 10 && d > 1000 && d < HR + 40 && HEAVY) return press('5H');
    if (left <= 10 && d < TR) {
      const r = rng.next();
      if (r < 0.38 && LOW) return press('2L');
      if (r < 0.58 && d < TR - 40) return thrw();
      if (r < 0.78 && JAB) return press('5L');
      return blk(true);
    }
    if (d > 720) return fwd();
    return blk(true);
  }

  if ((turtle || chip) && !o.air) {
    if (d > 1200) {
      if (chip && RUSH && d < 2300 && !attacking(o) && !hot && rng.chance(0.35)) return press('6SP');
      return fwd();
    }
    if (d < TR - 30) {
      const r = rng.next();
      if (r < 0.30) return thrw();
      if (r < 0.60 && LOW) return press('2L');
      if (r < 0.80 && JAB) return press('5L');
      return blk(true);
    }
    return fwd();
  }

  if (d < 1050 && !o.air) {
    if (inBlock(o)) {
      if ((o.left || 0) > 5) {
        if (JAB && rng.chance(0.42)) return press('5L');
        return blk(true);
      }
      const r = rng.next();
      if (r < 0.28 && d < TR - 40) return thrw();
      if (r < 0.56 && LOW) return press('2L');
      if (r < 0.78 && JAB) return press('5L');
      return back();
    }
    if (memory.respectClose > 0 || memory.respectRush > 0) return blk(true);
    if (!attacking(o) && !inHit(o)) {
      const r = rng.next();
      if (r < 0.07 && d < TR - 50) return thrw();
      if (r < 0.22 && JAB) return press('5L');
      if (r < 0.38 && LOW) return press('2L');
      return blk(true);
    }
    return guard(obs);
  }

  const mine = myProj(obs);
  if (mine && d > 1400 && d < 2400) return fwd();

  if (d >= 1050 && d <= HR + 130 && !o.air) {
    if (inRec(o) && HEAVY) return press('5H');
    if (inStart(o)) return guard(obs);
    if (memory.respectRush > 0) return blk(true);
    if (!attacking(o)) {
      if (HEAVY && d >= HR - 120 && rng.chance(0.38 + keep / 450)) return press('5H');
      if (!turtle && !hot && FB && !myProj(obs) && d > 1600 && rng.chance(zoner ? 0.28 : 0.16)) return press('5SP');
      if (d > HR - 20) return back();
      if (rng.chance(0.34)) return back();
      return fwd();
    }
    return guard(obs);
  }

  if (d > HR + 80 && d < 4300 && !o.air) {
    if (!turtle && !hot && FB && !myProj(obs) && !attacking(o) && d > 1800 && rng.chance(0.40 + keep / 500)) {
      return press('5SP');
    }
    if (d > 2300) return fwd();
    if (memory.respectRush > 0) return blk(true);
    if (!zoner && d < 2200 && rng.chance(0.22)) return back();
    return fwd();
  }

  if (d >= 4300) {
    if (!turtle && !hot && FB && !myProj(obs) && rng.chance(0.32)) return press('5SP');
    return fwd();
  }

  if (d < (OP.reach || 1100) + 140 && attacking(o)) return guard(obs);
  if (d > HR - 20) return fwd();
  return guard(obs);
}
