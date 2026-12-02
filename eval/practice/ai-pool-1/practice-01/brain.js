// Paper-crane mirror AI.
// Live: self. Delayed D frames: opponent + projectiles (season 0 D=10).
let M, OM;

export function init(info) {
  M = (info && info.self && info.self.moves) || {};
  OM = (info && info.opponent && info.opponent.moves) || {};
}

function press(mv) {
  if (!mv || !mv.input) return { dir: 5, buttons: [] };
  const src = mv.input.buttons;
  const buttons = [];
  if (src) for (let i = 0; i < src.length; i++) buttons.push(src[i]);
  return { dir: mv.input.dir | 0, buttons: buttons };
}

function num(v, d) {
  return typeof v === 'number' && v === v ? v : d;
}

function md(f) {
  return f && f.mode != null ? ('' + f.mode) : '';
}

function reach(slot, fb) {
  const mv = M[slot];
  return mv && typeof mv.reach === 'number' ? mv.reach : fb;
}

function elapsedOf(f, mv) {
  if (!f || !f.move || !mv) return 0;
  const pf = num(f.phaseFrame, 1);
  if (f.phase === 'startup') return pf;
  if (f.phase === 'active') return num(mv.startup, 0) + pf;
  if (f.phase === 'recovery') return num(mv.startup, 0) + num(mv.active, 0) + pf;
  return pf;
}

function predictMove(f, table, delay) {
  const out = { move: null, phase: null, remaining: 0, done: true, mv: null, onBlock: 0, startup: 0, elapsed: 0 };
  if (!f || !f.move) return out;
  const mv = table[f.move] || OM[f.move] || M[f.move];
  if (!mv) {
    out.move = f.move;
    out.phase = f.phase;
    out.done = false;
    return out;
  }
  const total = num(mv.total, num(mv.startup, 0) + num(mv.active, 0) + num(mv.recovery, 0));
  const elapsed = elapsedOf(f, mv) + delay;
  out.mv = mv;
  out.startup = num(mv.startup, 0);
  out.onBlock = num(mv.onBlock, 0);
  out.elapsed = elapsed;
  if (elapsed >= total) {
    out.remaining = 0;
    return out;
  }
  out.done = false;
  out.move = f.move;
  out.remaining = total - elapsed;
  const st = num(mv.startup, 0);
  const ac = num(mv.active, 0);
  if (elapsed <= st) out.phase = 'startup';
  else if (elapsed <= st + ac) out.phase = 'active';
  else out.phase = 'recovery';
  return out;
}

function predAir(f, t) {
  let x = num(f.x, 0);
  let y = num(f.y, 0);
  let vx = num(f.vx, 0);
  let vy = num(f.vy, 0);
  for (let i = 0; i < t; i++) {
    x += vx;
    vy -= 7;
    y += vy;
    if (y <= 0) {
      y = 0;
      vy = 0;
      vx = 0;
      break;
    }
  }
  return { x: x, y: y, vx: vx, vy: vy };
}

function boot(memory) {
  if (memory.ok) return;
  memory.ok = 1;
  memory.likelyHit = 0;
  memory.lastFire = -999;
  memory.lastAA = -999;
  memory.lastThrow = -999;
  memory.lastJump = -999;
  memory.lastAtk = -999;
  memory.lastLow = -999;
  memory.guardUntil = 0;
  memory.threw = 0;
  memory.wasKD = 0;
  memory.jH = 0;
  memory.dash = 0;
  memory.oppFB = 0;
  memory.oppSeenFB = 0;
}

export function decide(obs, memory, strategy, rng) {
  try {
    return think(obs, memory, strategy, rng);
  } catch (err) {
    return { dir: 1, buttons: [] };
  }
}

function think(obs, memory, strategy, rng) {
  boot(memory);
  const self = obs.self;
  const opp = obs.opponent;
  const delay = num(obs.delay, 10);
  const frame = num(obs.frame, 0);
  const timeLeft = num(obs.timeLeft, 3600);
  const mix = num(strategy && strategy.mix, 48);
  const jumpN = num(strategy && strategy.jump, 38);
  const reversal = num(strategy && strategy.reversal, 62);
  const space = num(strategy && strategy.space, 72);
  const rnd = rng && typeof rng.next === 'function' ? rng.next() : Math.random();
  const chance = function (p) {
    if (rng && typeof rng.chance === 'function') return rng.chance(p);
    return Math.random() < p;
  };

  const jab = M['5L'];
  const heavy = M['5H'];
  const low = M['2L'];
  const airH = M['j.H'];
  const fb = M['5SP'];
  const dp = M['2SP'];
  const sup = M['super'];
  const jabR = reach('5L', 820);
  const heavyR = reach('5H', 980);
  const lowR = reach('2L', 860);
  const airR = reach('j.H', 900);

  const facing = self && self.facing === -1 ? -1 : 1;
  const d = num(obs.distance, Math.abs(num(self.x, 0) - num(opp.x, 0)));
  const toward = -num(opp.vx, 0) * facing;
  const selfAir = !!(self && self.air);
  const mSelf = md(self);
  const mOpp = md(opp);
  const oppJumping = mOpp.indexOf('jump') >= 0 || opp.move === 'j.H';
  const oppAirObs = !!(opp && opp.air);
  const airPred = oppAirObs ? predAir(opp, delay) : { x: num(opp.x, 0), y: 0, vx: num(opp.vx, 0), vy: 0 };
  const oppAir = oppJumping && oppAirObs && airPred.y > 80;
  const hpAdv = num(self.hp, 1000) - num(opp.hp, 1000);
  const canSuper = num(self.meter, 0) >= 1000 && !!sup;
  const turtle = timeLeft < 180 && hpAdv > 80;
  const desperate = timeLeft < 240 && hpAdv < -40;
  const oppCrouch = !!(opp && opp.crouching);

  const pOpp = predictMove(opp, OM, delay);

  const oppBlock = mOpp.indexOf('block') >= 0;
  const oppHit = mOpp.indexOf('hit') >= 0 || num(opp.combo, 0) > 0;
  const oppKD = mOpp.indexOf('knock') >= 0;
  const oppWake = mOpp.indexOf('wake') >= 0;
  const oppDash = mOpp.indexOf('dash') >= 0;
  const selfHit = mSelf.indexOf('hit') >= 0;
  const selfKD = mSelf.indexOf('knock') >= 0 || mSelf.indexOf('wake') >= 0;
  const selfThrown = mSelf.indexOf('thrown') >= 0 || self.move === 'thrown';
  const selfDash = mSelf.indexOf('dash') >= 0;

  const oppRec = !pOpp.done && pOpp.phase === 'recovery';
  const oppStart = !pOpp.done && pOpp.phase === 'startup';
  const oppActive = !pOpp.done && pOpp.phase === 'active';
  const oppBusy = !pOpp.done && pOpp.remaining > 0;
  const myTurn = oppRec || oppHit || (oppDash && d < 1400);
  const theirAtk = oppStart || oppActive;

  if (oppKD || oppWake) memory.wasKD = 1;
  if (!oppKD && !oppWake && !oppHit) memory.wasKD = 0;
  if (opp.move === '5SP' && !memory.oppSeenFB) {
    memory.oppFB += 1;
    memory.oppSeenFB = 1;
  }
  if (opp.move !== '5SP') memory.oppSeenFB = 0;
  const zoner = memory.oppFB >= 4;

  let haveFB = false;
  let incomingT = 9999;
  const projs = obs.projectiles || [];
  for (let i = 0; i < projs.length; i++) {
    const p = projs[i];
    if (p.mine) {
      haveFB = true;
      continue;
    }
    const pvx = num(p.vx, 0);
    if (pvx === 0) continue;
    const px = num(p.x, 0) + pvx * delay;
    const tHit = (num(self.x, 0) - px) / pvx;
    if (tHit >= -1 && tHit < incomingT && tHit < 80) incomingT = tHit;
  }
  const incoming = incomingT < 70;

  function act(slot) {
    memory.lastAtk = frame;
    memory.threw = 0;
    if (slot === '5L' || slot === '5H') {
      memory.likelyHit = (!oppBlock && (myTurn || oppAir || oppDash || toward > 12)) ? 1 : 0;
      if (myTurn || oppAir) memory.likelyHit = 1;
    }
    if (slot === '5SP') memory.lastFire = frame;
    if (slot === '2SP') memory.lastAA = frame;
    if (slot === '2L') {
      memory.lastLow = frame;
      memory.guardUntil = frame + 50;
    }
    if (slot === 'j.H') memory.jH = 1;
    return press(M[slot]);
  }
  function guard() {
    return { dir: oppAir ? 4 : 1, buttons: [] };
  }
  function grab() {
    memory.threw = 1;
    memory.lastThrow = frame;
    memory.lastAtk = frame;
    return { dir: 6, buttons: ['G'] };
  }
  function walk(fwd) {
    return { dir: fwd ? 6 : 4, buttons: [] };
  }
  function jumpFwd() {
    memory.lastJump = frame;
    memory.jH = 0;
    return { dir: 9, buttons: [] };
  }
  function shouldAA() {
    if (!dp || !oppAir) return false;
    if (opp.move === '2SP' || opp.move === 'super') return false;
    if (frame - memory.lastAA < 18) return false;
    if (d > 1000) return false;
    if (airPred.y < 200) return false;
    const jumpingIn = num(opp.vx, 0) * facing <= 12;
    if (!jumpingIn && d > 700) return false;
    return true;
  }
  function canGrab() {
    if (oppAir || oppHit || oppKD || oppWake) return false;
    if (frame < memory.guardUntil) return false;
    if (d > 760) return false;
    if (toward < -12) return false;
    if (frame - memory.lastThrow < 36) return false;
    return true;
  }
  function wantSuper(grounded) {
    if (!canSuper || turtle) return false;
    if (grounded && d > 700) return false;
    if (!grounded && d > 1000) return false;
    return true;
  }
  function mixLow() {
    return low && oppBlock && !oppCrouch && d <= lowR && frame - memory.lastLow > 80;
  }

  if (selfThrown) return { dir: 5, buttons: ['G'] };
  if (self.move === 'throw' && !memory.threw) return { dir: 5, buttons: ['G'] };

  if (memory.dash > 0) {
    memory.dash -= 1;
    if (memory.dash === 2) return { dir: 5, buttons: [] };
    return { dir: 6, buttons: [] };
  }

  if (selfAir) {
    const y = num(self.y, 0);
    const vy = num(self.vy, 0);
    const down = vy <= 6;
    if (!memory.jH && airH && down && d < airR + 140 && y < 1500 && y > 180) return act('j.H');
    if (incoming && incomingT < 10) return { dir: 8, buttons: [] };
    return { dir: 5, buttons: [] };
  }

  if (self.move) {
    const slot = self.move;
    const phase = self.phase;
    if (slot === 'throw' || slot === 'thrown') return { dir: 5, buttons: [] };
    const cancelWin = (slot === '5L' || slot === '5H') && (phase === 'active' || phase === 'recovery');
    if (cancelWin && dp && oppAir) {
      const vis = oppHit || num(opp.combo, 0) > 0;
      if (memory.likelyHit || vis) return act('2SP');
    }
    if (slot === '5SP') {
      if (d < 1700 || incoming) return { dir: 4, buttons: [] };
      return { dir: 6, buttons: [] };
    }
    return { dir: 5, buttons: [] };
  }

  if (selfKD && wantSuper(true) && theirAtk && d < 750) {
    if (chance(reversal / 100) || pOpp.remaining >= 8) return act('super');
  }
  if (selfHit || selfKD) return guard();
  if (selfDash) return { dir: 5, buttons: [] };

  if (shouldAA()) {
    if (wantSuper(false) && num(opp.hp, 0) <= 240) return act('super');
    return act('2SP');
  }

  if (wantSuper(true) && num(opp.hp, 0) <= 220 && myTurn) return act('super');
  if (wantSuper(true) && oppRec && pOpp.remaining >= 24) return act('super');

  if (incoming && incomingT < 44) {
    const theyStuck = oppBusy && pOpp.remaining >= 8;
    const jumpOver = incomingT > 11 && incomingT < 34 && d > 1000 && frame - memory.lastJump > 40;
    if (!turtle && jumpOver && (theyStuck || zoner || desperate || chance(jumpN / 90))) return jumpFwd();
    if (fb && !haveFB && incomingT > 18 && d > 1900 && theyStuck) return act('5SP');
    return guard();
  }

  if (frame < memory.guardUntil && !myTurn && !oppAir) return guard();

  if (myTurn && !oppAir) {
    const left = oppRec ? pOpp.remaining : 12;
    if (wantSuper(true) && left >= 18 && num(opp.hp, 0) <= 250) return act('super');
    if (heavy && left >= 19 && d <= heavyR && d > 180 && pOpp.onBlock <= -12) return act('5H');
    if (jab && d <= jabR && left >= 10) return act('5L');
    if (canGrab() && left >= 8 && oppBlock) return grab();
    if (left >= 12 && d > 620) return walk(true);
    if (left >= 8) return guard();
  }

  if (turtle) {
    if (fb && !haveFB && d > 2000 && d < 4800 && !oppAir) return act('5SP');
    if (d < 1800) return guard();
    return walk(d > 2600);
  }
  if (desperate) {
    if (wantSuper(true)) return act('super');
    if (canGrab()) return grab();
    if (jab && d <= jabR) return act('5L');
    if (incoming && incomingT > 8 && incomingT < 30) return jumpFwd();
    if (d > 900 && frame - memory.lastJump > 48) return jumpFwd();
    return walk(true);
  }

  if (memory.wasKD && d < 1600 && !oppAir) {
    if (oppWake || oppKD) {
      if (d > 600) return walk(true);
      return guard();
    }
  }

  const canFB = fb && !haveFB && !oppAir && !theirAtk && d > 1680 && d < 5200 && frame - memory.lastFire > 6;
  const safeFB = canFB && (d > 2100 || oppRec || toward < 8);

  if (d <= 900) {
    if (theirAtk) return guard();
    if (oppBlock) {
      if (d > 620) return walk(true);
      if (oppCrouch && canGrab()) return grab();
      if (mixLow()) return act('2L');
      if (canGrab() && rnd < 0.55 + mix / 250) return grab();
      return guard();
    }
    if ((oppDash || toward > 20) && jab && d <= jabR) return act('5L');
    if (d > 640) return walk(true);
    if (canGrab() && rnd < 0.28) return grab();
    if (jab && d <= jabR && rnd < 0.26) return act('5L');
    return guard();
  }

  if (d <= Math.max(jabR + 50, 1100)) {
    if (theirAtk) return guard();
    return walk(true);
  }

  if (d < 2300) {
    if (theirAtk && d < 1400) return guard();
    if (safeFB && (space > 30 || zoner || chance(0.5))) return act('5SP');
    if (haveFB) return walk(true);
    if (opp.move === '5SP' && !pOpp.done) {
      if (pOpp.phase === 'startup' && d <= jabR + 60 && jab) return act('5L');
      if (zoner && d > 1300 && frame - memory.lastJump > 45) return jumpFwd();
      if (canFB) return act('5SP');
    }
    if (d > 1700 && canFB && chance(space / 110)) return act('5SP');
    return walk(true);
  }

  if (canFB) return act('5SP');
  if (haveFB) return walk(true);
  if (zoner && d > 2400 && incomingT > 20 && frame - memory.lastJump > 55) return jumpFwd();
  if (d > 3200) {
    memory.dash = 3;
    return { dir: 5, buttons: [] };
  }
  return walk(true);
}
