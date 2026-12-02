// Mirror Paper Crane AI.
// Uses the baked move table from init(info) so every range/threshold is
// derived from real data. Opponent observations are delayed by obs.delay
// frames, so perception is split into "they can still hit me" (block /
// anti-air) and "they are recovering" (punish). Throws are only attempted
// against grounded, actionable opponents because throws whiff on airborne
// and hit-stunned targets. Close-range mixups react to the observed guard
// stance: lows against stand-block, mids against crouch-block, throws when
// the opponent is turtling. The sweep (5L -> 6SP) leaves a one-frame gap, so
// it is not used as a combo; pokes stay safe and let projectiles do damage.

let I;

export function init(info) {
  I = info;
}

const STAND = { dir: 4, buttons: [] };
const CROUCH = { dir: 1, buttons: [] };

function mv(slot) {
  return I.self.moves[slot];
}

function press(slot) {
  const m = mv(slot);
  if (!m) return null;
  return { dir: m.input.dir, buttons: m.input.buttons.slice() };
}

function initMem(mem, obs) {
  if (mem.ready) return;
  mem.ready = true;
  mem.lastBtn = null;
  mem.hpSeen = obs.opponent.hp;
  mem.prevDist = obs.distance;
}

// Wrap every decision: button presses are edge-triggered so the same button
// is not held across frames (the input layer wants a fresh press).
function edge(res, mem) {
  if (!res) res = { dir: 5, buttons: [] };
  const buttons = res.buttons || [];
  if (buttons.length) {
    if (mem.lastBtn && buttons.indexOf(mem.lastBtn) >= 0) {
      return { dir: res.dir, buttons: [] };
    }
    mem.lastBtn = buttons[0];
  } else {
    mem.lastBtn = null;
  }
  return { dir: res.dir, buttons: buttons.slice() };
}

function think(obs, mem, strategy, rng) {
  const s = obs.self;
  const o = obs.opponent;
  const d = obs.distance;
  const D = obs.delay;

  const jab = mv('5L');
  const low = mv('2L');
  const heavy = mv('5H');
  const aa = mv('2SP');
  const proj = mv('5SP');
  const sup = mv('super');

  const jabReach = jab ? jab.reach : 800;
  const heavyReach = heavy ? heavy.reach : 1000;
  const aaReach = aa ? aa.reach : 900;

  const approaching = d < mem.prevDist - 3;

  // --- own non-actionable states ---
  if (s.move) return STAND;
  if (s.mode === 'hitstun' || s.mode === 'knockdown' ||
      s.mode === 'wakeup' || s.mode === 'thrown' || s.mode === 'win') {
    return STAND;
  }

  // In the air: land with an attack if the opponent is also airborne.
  if (s.air) {
    if (o.air && d < 1200 && rng.chance(0.5)) return press('j.H');
    return { dir: 6, buttons: [] };
  }

  // --- estimate the opponent's current move from the delayed snapshot ---
  const oi = o.move ? I.opponent.moves[o.move] : null;
  let remain = null;
  if (oi) remain = oi.total - (o.phaseFrame + D) + 1;
  const phase = oi ? oi.phase : null;

  let threatRange = 0;
  if (oi) {
    if (oi.projectile) threatRange = 2800;
    else threatRange = (oi.reach || 900) + 260;
  }
  const oppThreat = !!oi && (phase === 'startup' || phase === 'active') &&
      d <= threatRange;

  const oppImmobile = o.mode === 'hitstun' || o.mode === 'knockdown' ||
      o.mode === 'wakeup' || o.mode === 'thrown' || o.mode === 'win';
  const canThrowOpp = !o.air && !oppImmobile;

  // --- anti-air ---
  if (o.air) {
    const near = d < aaReach + 340;
    const comingDown = o.vy <= 0 || d < aaReach;
    if (aa && near && comingDown) {
      if (sup && s.meter >= 1000 && rng.chance(0.3)) {
        return { dir: sup.input.dir, buttons: sup.input.buttons.slice() };
      }
      return press('2SP');
    }
    return STAND;
  }

  // --- enemy projectile incoming ---
  let enemyProjAny = false;
  let enemyProjNear = false;
  for (let i = 0; i < obs.projectiles.length; i++) {
    const p = obs.projectiles[i];
    if (!p.mine) {
      enemyProjAny = true;
      if (Math.abs(p.x - s.x) < 1700) enemyProjNear = true;
    }
  }
  if (enemyProjNear) return STAND;

  // --- block predicted startup / active attacks ---
  if (oppThreat) {
    if (canThrowOpp && d < 780 && oi && oi.phase === 'startup' &&
        oi.startup - (o.phaseFrame + D) > 6 && rng.chance(0.18)) {
      return { dir: 5, buttons: ['G'] };
    }
    if (oi && oi.guard === 'low') return CROUCH;
    return STAND;
  }

  // --- punish recovery ---
  if (oi && phase === 'recovery' && !o.air && remain !== null) {
    if (sup && s.meter >= 1000 && remain >= sup.startup && d <= aaReach + 250) {
      return { dir: sup.input.dir, buttons: sup.input.buttons.slice() };
    }
    if (d <= jabReach && remain >= (jab ? jab.startup : 11)) {
      return press('5L');
    }
    if (heavy && d <= heavyReach && remain >= heavy.startup) {
      return press('5H');
    }
  }

  // --- reversal super while under pressure ---
  if (sup && s.meter >= 1000 && oppThreat && d < 1000 && rng.chance(0.18)) {
    return { dir: sup.input.dir, buttons: sup.input.buttons.slice() };
  }

  // --- close offence with guard-stance mixups ---
  if (d <= jabReach) {
    const oppBlocking = o.mode === 'block_stand' || o.mode === 'block_crouch';
    // Throws beat any guard; lean on them against a turtling opponent.
    if (canThrowOpp && d < 800 &&
        rng.chance(oppBlocking ? 0.4 : 0.15)) {
      return { dir: 5, buttons: ['G'] };
    }
    if (o.crouching) {
      // Crouch-blocking: only a throw or a jump-in high opens this guard,
      // so apply a mid to stay safe and keep the throw threat alive.
      if (jab) return press('5L');
    }
    // Standing or neutral: the fast low is the low-risk opener.
    if (low && rng.chance(0.2)) return press('2L');
    if (jab) return press('5L');
  }

  // --- mid offence: heavy works against an opponent who is not backing off ---
  if (heavy && !o.air && d <= heavyReach && d > jabReach) {
    const stationary = Math.abs(d - mem.prevDist) <= 3;
    if ((approaching || stationary) && rng.chance(0.6)) return press('5H');
  }

  // --- zoning with the paper projectile ---
  if (d > 1500 && !enemyProjAny) {
    let ownProj = false;
    for (let i = 0; i < obs.projectiles.length; i++) {
      if (obs.projectiles[i].mine) ownProj = true;
    }
    if (!ownProj && proj) return press('5SP');
  }

  // --- approach ---
  return { dir: 6, buttons: [] };
}

export function decide(obs, memory, strategy, rng) {
  initMem(memory, obs);
  const res = think(obs, memory, strategy, rng);
  memory.hpSeen = obs.opponent.hp;
  memory.prevDist = obs.distance;
  return edge(res, memory);
}
