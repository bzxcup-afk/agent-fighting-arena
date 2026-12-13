// 狐面：诱空再贴身。rng 是对象：rng.next() / rng.int(n) / rng.chance(p)
let I, maxGround, maxAir, hasProj, myJab, myPoke, mySweep, myAir, myCounter, myRush, myAA, mySuper;

export function init(info) {
  I = info;
  const om = (info.opponent && info.opponent.moves) || {};
  maxGround = 900;
  maxAir = 1100;
  hasProj = false;
  const slots = Object.keys(om);
  for (let i = 0; i < slots.length; i++) {
    const m = om[slots[i]];
    if (!m) continue;
    if (m.block === 'projectile') hasProj = true;
    const r = m.reach || 0;
    if (slots[i] === 'j.H') {
      if (r > maxAir) maxAir = r;
    } else if (r > maxGround) {
      maxGround = r;
    }
  }
  const sm = (info.self && info.self.moves) || {};
  myJab = sm['5L'];
  myPoke = sm['5H'];
  mySweep = sm['2L'];
  myAir = sm['j.H'];
  myCounter = sm['5SP'];
  myRush = sm['6SP'];
  myAA = sm['2SP'];
  mySuper = sm['super'];
}

function press(m) {
  if (!m || !m.input) return { dir: 5, buttons: [] };
  return { dir: m.input.dir, buttons: m.input.buttons };
}

function oppMoveOf(obs) {
  const slot = obs.opponent.move;
  if (!slot || !I || !I.opponent || !I.opponent.moves) return null;
  return I.opponent.moves[slot] || null;
}

function remainingStartup(obs, m) {
  if (!m) return -99;
  return m.startup - (obs.opponent.phaseFrame + obs.delay);
}

function blockDir(m) {
  if (m && m.guard === 'low') return 1;
  return 4;
}

function findIncoming(obs) {
  const me = obs.self;
  const projs = obs.projectiles || [];
  let best = null;
  let bestDx = 99999;
  for (let i = 0; i < projs.length; i++) {
    const p = projs[i];
    if (p.mine) continue;
    const dx = p.x - me.x;
    const closing = (me.facing === 1 && dx > 0 && p.vx < 0) || (me.facing === -1 && dx < 0 && p.vx > 0);
    const adx = dx < 0 ? -dx : dx;
    if (closing && adx < bestDx) {
      best = p;
      bestDx = adx;
    }
  }
  return best ? { p: best, dx: bestDx } : null;
}

export function decide(obs, memory, strategy, rng) {
  const me = obs.self;
  const opp = obs.opponent;
  const d = obs.distance;
  const om = oppMoveOf(obs);
  const jabR = myJab ? myJab.reach : 900;
  const pokeR = myPoke ? myPoke.reach : 1200;
  const isStrike = om && (om.block === 'strike' || om.block === 'rush' || om.block === 'anti_air');

  if (me.air) {
    if (myAir && d < 1300) return press(myAir);
    return { dir: 5, buttons: [] };
  }

  const incoming = findIncoming(obs);
  if (incoming) {
    memory.sawProj = obs.frame;
    if (incoming.dx < 1700) return { dir: 4, buttons: [] };
    return { dir: 6, buttons: [] };
  }
  if (memory.sawProj && obs.frame - memory.sawProj < 16) {
    memory.sawProj = 0;
    if (myRush && d > 800 && d < 3200) return press(myRush);
    if (me.meter >= 1000 && mySuper && d < 2800) return press(mySuper);
  }

  if (om && om.block === 'projectile' && (opp.phase === 'startup' || opp.phase === 'active')) {
    if (d > 1600 && myRush && rng.chance(0.55)) return press(myRush);
    return { dir: 4, buttons: [] };
  }

  if (opp.air && myAA && d < 1200 && d > 220 && opp.y < 1050) return press(myAA);
  if (opp.air && d < 1600) return { dir: 4, buttons: [] };

  if (opp.phase === 'startup' || opp.phase === 'active') {
    const reach = om && om.reach ? om.reach : maxGround;
    if (d > reach + 140) {
      memory.whiff = obs.frame;
      return { dir: 4, buttons: [] };
    }
    const rs = remainingStartup(obs, om);
    if (isStrike && myCounter && rs >= 4 && d < pokeR + 40 && rng.chance(0.42)) {
      return press(myCounter);
    }
    return { dir: blockDir(om), buttons: [] };
  }

  const sawWhiff = memory.whiff && obs.frame - memory.whiff < 22;
  if (opp.phase === 'recovery' || sawWhiff) {
    memory.whiff = 0;
    if (me.meter >= 1000 && mySuper && d < 2500) return press(mySuper);
    if (d > pokeR && d < 2900 && myRush) return press(myRush);
    if (d <= jabR) {
      const r = rng.next();
      if (r < 0.5 && myJab) return press(myJab);
      if (r < 0.75 && mySweep) return press(mySweep);
      return { dir: 6, buttons: ['G'] };
    }
    if (d <= pokeR && myPoke) return press(myPoke);
    return { dir: 6, buttons: [] };
  }

  if (d <= jabR) {
    const r = rng.next();
    if (r < 0.26 && myJab) return press(myJab);
    if (r < 0.4 && mySweep) return press(mySweep);
    if (r < 0.5 && d < 880) return { dir: 6, buttons: ['G'] };
    return { dir: 4, buttons: [] };
  }

  if (d <= pokeR) {
    if (rng.chance(hasProj ? 0.12 : 0.22) && myPoke) return press(myPoke);
    if (rng.chance(0.06) && myCounter) return press(myCounter);
    return { dir: rng.chance(0.62) ? 4 : 5, buttons: [] };
  }

  const bait = maxGround + 180;
  if (d <= bait + 280) {
    if (d <= pokeR && rng.chance(0.12) && myPoke) return press(myPoke);
    if (d < bait) return { dir: 4, buttons: [] };
    return { dir: rng.chance(0.4) ? 5 : 6, buttons: [] };
  }

  if (hasProj && d > 2200 && rng.chance(0.22) && myRush) return press(myRush);
  if (d > 2600 && rng.chance(0.14) && myRush) return press(myRush);
  return { dir: 6, buttons: [] };
}
