// Paper-crane mirror AI.
// Opponent + projectiles delayed D=10; self is current.
// Down+SP in the 5f buffer turns 5SP into 2SP, so grounded fireballs wind up through 5.
let MOVES = {};
let OPPM = {};
let DELAY = 10;
let R5L = 860;
let R5H = 1000;
let R2L = 900;
let RJH = 1000;

const LEN = {
  '5L': 30, '5H': 46, '2L': 37, 'j.H': 44, '5SP': 49, '2SP': 48, super: 58, throw: 26, jump: 44, dash: 18
};
const ST = {
  '5L': 11, '5H': 18, '2L': 14, 'j.H': 15, '5SP': 20, '2SP': 12, super: 14, throw: 5
};
const DMG = {
  '5L': 40, '5H': 100, '2L': 30, 'j.H': 80, '5SP': 60, '2SP': 110, super: 220, throw: 120
};

export function init(info) {
  MOVES = info && info.self && info.self.moves ? info.self.moves : {};
  OPPM = info && info.opponent && info.opponent.moves ? info.opponent.moves : {};
  DELAY = info && typeof info.delay === 'number' ? info.delay : 10;
  function take(slot, def) {
    const m = MOVES[slot];
    return m && typeof m.reach === 'number' && m.reach > 0 ? m.reach : def;
  }
  R5L = take('5L', 860);
  R5H = take('5H', 1000);
  R2L = take('2L', 900);
  RJH = take('j.H', 1000);
  function fill(slot) {
    const m = MOVES[slot];
    if (!m) return;
    if (m.total) LEN[slot] = m.total;
    if (m.startup) ST[slot] = m.startup;
    if (m.damage) DMG[slot] = m.damage;
  }
  fill('5L'); fill('5H'); fill('2L'); fill('j.H'); fill('5SP'); fill('2SP'); fill('super');
}

function kn(s, n, d) {
  return s && typeof s[n] === 'number' ? s[n] : d;
}

function press(slot) {
  const m = MOVES[slot];
  if (m && m.input && typeof m.input.dir === 'number') {
    return { dir: m.input.dir, buttons: m.input.buttons ? m.input.buttons.concat() : [] };
  }
  if (slot === 'super') return { dir: 5, buttons: ['SP', 'H'] };
  if (slot === 'throw') return { dir: 6, buttons: ['G'] };
  if (slot === '5L') return { dir: 5, buttons: ['L'] };
  if (slot === '5H') return { dir: 5, buttons: ['H'] };
  if (slot === '2L') return { dir: 2, buttons: ['L'] };
  if (slot === 'j.H') return { dir: 5, buttons: ['H'] };
  if (slot === '5SP') return { dir: 5, buttons: ['SP'] };
  if (slot === '2SP') return { dir: 2, buttons: ['SP'] };
  return { dir: 5, buttons: [] };
}

function D(n) { return { dir: n, buttons: [] }; }

function md(f) {
  return f && f.mode != null ? String(f.mode).toLowerCase() : '';
}
function isThrown(f) {
  const m = md(f);
  return m === 'thrown' || m === 'grabbed';
}
function isHit(f) {
  const m = md(f);
  return m === 'hitstun' || m === 'hurt' || m === 'hit';
}
function isBlk(f) {
  const m = md(f);
  return m === 'blockstun' || m === 'block' || m === 'guard';
}
function isKD(f) {
  const m = md(f);
  return m === 'knockdown' || m === 'kd' || m === 'down';
}
function isWake(f) {
  const m = md(f);
  return m === 'wakeup' || m === 'getup';
}
function lockedStun(f) {
  return isHit(f) || isBlk(f) || isKD(f) || isThrown(f) || md(f) === 'hitstop';
}

function mi(slot) {
  return OPPM[slot] || MOVES[slot] || null;
}

function elapsed(f, extra) {
  if (!f || !f.move || !f.phase) return 0;
  const m = mi(f.move);
  const pf = f.phaseFrame || 1;
  let b = pf;
  if (m) {
    if (f.phase === 'active') b = (m.startup || 0) + pf;
    else if (f.phase === 'recovery') b = (m.startup || 0) + (m.active || 0) + pf;
  }
  return b + extra;
}

function tlOf(f, extra) {
  const z = { slot: null, phase: null, left: 0, until: 99, guard: null, reach: 0 };
  if (!f || !f.move) return z;
  const m = mi(f.move);
  const el = elapsed(f, extra);
  const s = m && m.startup ? m.startup : (ST[f.move] || 12);
  const a = m && m.active ? m.active : 3;
  const tot = m && m.total ? m.total : (LEN[f.move] || s + a + 16);
  if (el > tot + 2) return z;
  let phase = 'startup';
  if (el > s + a) phase = 'recovery';
  else if (el > s) phase = 'active';
  return {
    slot: f.move,
    phase: phase,
    left: tot - el,
    until: s - el + 1,
    guard: m ? m.guard : null,
    reach: m && m.reach ? m.reach : 1100
  };
}

function enemyP(obs) {
  const ps = obs.projectiles || [];
  for (let i = 0; i < ps.length; i++) if (ps[i] && !ps[i].mine) return ps[i];
  return null;
}
function myP(obs) {
  const ps = obs.projectiles || [];
  for (let i = 0; i < ps.length; i++) if (ps[i] && ps[i].mine) return ps[i];
  return null;
}
function etaP(me, p) {
  if (!p) return 9999;
  const spd = Math.abs(p.vx || 0);
  if (spd < 1) return 9999;
  const closing = (me.x - p.x) * (p.vx || 0);
  if (closing <= 0 && Math.abs(p.x - me.x) > 280) return 9999;
  const gap = Math.abs(p.x - me.x) - (p.r || 0) - 260;
  return gap <= 0 ? 0 : gap / spd;
}

function dists(obs, delay) {
  const me = obs.self;
  const opp = obs.opponent;
  const raw = Math.abs((opp.x || 0) - (me.x || 0));
  const rep = typeof obs.distance === 'number' ? obs.distance : raw;
  const closing = me.facing * (me.vx || 0) - me.facing * (opp.vx || 0);
  let pred = rep - closing * delay;
  if (pred < 0) pred = 0;
  const far = rep > raw ? rep : raw;
  return { d: pred, far: far };
}

function doLock(memory, frame, slot) {
  memory.lock = frame + (LEN[slot] || 32);
  memory.lockSlot = slot;
}

function go(memory, frame, slot) {
  doLock(memory, frame, slot);
  memory.watch = 22;
  memory.need = (DMG[slot] || 40) * 0.35;
  memory.want = slot;
  memory.confirm = 0;
  if (slot === 'throw') memory.noThrow = 26;
  return press(slot);
}

function fire5SP(memory) {
  memory.pending = '5SP';
  memory.q = [5, 5, 5, 5];
  return D(5);
}

function fireSuper(memory) {
  memory.pending = 'super';
  memory.q = [5, 5, 5, 5];
  return D(5);
}

export function decide(obs, memory, strategy, rng) {
  try {
    const out = tick(obs, memory, strategy, rng);
    if (!memory.hist) memory.hist = [];
    memory.hist.push(out.dir);
    if (memory.hist.length > 8) memory.hist.shift();
    return out;
  } catch (e) {
    return { dir: 4, buttons: [] };
  }
}

function tick(obs, memory, strategy, rng) {
  if (!obs || !obs.self) return D(5);
  const me = obs.self;
  const opp = obs.opponent;
  const frame = typeof obs.frame === 'number' ? obs.frame : 0;
  const delay = typeof obs.delay === 'number' ? obs.delay : DELAY;
  const aggro = kn(strategy, 'aggro', 46) / 100;
  const poke = kn(strategy, 'poke', 56) / 100;

  if (!memory.ok) {
    memory.ok = 1;
    memory.prevMeter = me.meter;
    memory.prevHp = me.hp;
    memory.prevOppHp = opp.hp;
    memory.lock = -1;
    memory.lockSlot = '';
    memory.watch = 0;
    memory.need = 20;
    memory.confirm = 0;
    memory.want = '';
    memory.q = [];
    memory.hold = 0;
    memory.airGoal = 0;
    memory.oki = 0;
    memory.round = obs.round;
    memory.rf = 0;
    memory.n = 0;
    memory.airN = 0;
    memory.fbN = 0;
    memory.throwMax = 580;
    memory.noThrow = 0;
    memory.sawAir = 0;
    memory.pending = '';
    memory.hist = [];
  }
  if (memory.round !== obs.round) {
    memory.round = obs.round;
    memory.rf = 0;
    memory.lock = -1;
    memory.q = [];
    memory.hold = 0;
    memory.airGoal = 0;
    memory.confirm = 0;
    memory.oki = 0;
    memory.watch = 0;
    memory.noThrow = 0;
    memory.sawAir = 0;
    memory.pending = '';
    memory.hist = [];
  }
  memory.n += 1;
  memory.rf += 1;
  if (memory.noThrow > 0) memory.noThrow -= 1;
  if (memory.oki > 0) memory.oki -= 1;

  const dMeter = me.meter - memory.prevMeter;
  if (me.hp < memory.prevHp - 2) {
    memory.lock = -1;
    memory.confirm = 0;
    memory.q = [];
    memory.pending = '';
  }
  memory.prevMeter = me.meter;
  memory.prevHp = me.hp;

  if (opp.air) {
    memory.airN += 1;
    memory.sawAir = 10;
  } else if (memory.sawAir > 0) {
    memory.sawAir -= 1;
  }
  if (enemyP(obs)) memory.fbN += 1;

  if (memory.watch > 0) {
    memory.watch -= 1;
    const hpDrop = memory.prevOppHp - opp.hp;
    if (dMeter >= memory.need || hpDrop >= (DMG[memory.want] || 30) * 0.55) {
      memory.confirm = 1;
      if (memory.want === 'super') memory.oki = 40;
      if (memory.want === 'throw' && memory.throwMax < 760) memory.throwMax += 4;
      memory.watch = 0;
    } else if (dMeter >= (DMG[memory.want] || 40) * 0.18 && dMeter > 3) {
      memory.confirm = -1;
      memory.watch = 0;
    } else if (memory.watch === 0 && memory.want === 'throw' && memory.confirm !== 1) {
      memory.throwMax -= 18;
      if (memory.throwMax < 480) memory.throwMax = 480;
      memory.noThrow = 22;
    }
  }
  memory.prevOppHp = opp.hp;

  const ds = dists(obs, delay);
  const d = ds.d;
  const dFar = ds.far;
  const yours = enemyP(obs);
  const mine = myP(obs);
  const eta = etaP(me, yours);
  const tl = tlOf(opp, delay);
  const seen = tlOf(opp, 0);
  const jumpy = memory.n > 150 && memory.airN / memory.n > 0.1;
  const zoner = memory.n > 150 && memory.fbN / memory.n > 0.07;
  const leading = me.hp > opp.hp + 50;
  const trailing = me.hp + 40 < opp.hp;
  const late = obs.timeLeft < 220;
  const theyCorner = obs.wallFront < 900;
  const retreating = (opp.vx || 0) * me.facing > 8;
  const throwR = memory.throwMax;
  const canThrow = dFar <= throwR && d <= throwR && memory.noThrow <= 0 && !opp.air && !retreating &&
    !isKD(opp) && !isWake(opp) && !isHit(opp);

  if (isThrown(me)) return { dir: 5, buttons: ['G'] };

  if (memory.lockSlot === 'jump' && !me.air) {
    memory.lock = -1;
    memory.lockSlot = '';
    memory.airGoal = 0;
  }

  const selfBusy = frame < memory.lock && !lockedStun(me);
  const inNormal = selfBusy && (memory.lockSlot === '5L' || memory.lockSlot === '5H');

  // Cancel during 5L/5H: dir 5 is already in the buffer, so 5SP is safe.
  if (inNormal && memory.confirm === 1) {
    if (me.meter >= 1000 && (opp.hp <= 250 || (memory.lockSlot === '5H' && opp.hp <= 420))) {
      return go(memory, frame, 'super');
    }
    if (MOVES['5SP'] && !mine) return go(memory, frame, '5SP');
  }

  if (me.air) {
    if (tl.slot === '2SP' || tl.slot === 'super') return D(7);
    if (MOVES['j.H'] && d < RJH + 220 && me.vy <= 8 && me.y < 1480) return press('j.H');
    if (memory.airGoal && MOVES['j.H'] && d < RJH + 280 && me.vy <= 35) return press('j.H');
    return D(9);
  }

  if (lockedStun(me)) {
    if ((isKD(me) || isWake(me)) && me.meter >= 1000 && tl.phase === 'startup' && tl.until <= 14 && d < 1200) {
      return fireSuper(memory);
    }
    return D(4);
  }

  if (selfBusy) {
    const left = memory.lock - frame;
    if (left <= 5 && !opp.air) {
      if (canThrow) return go(memory, frame, 'throw');
      if (d <= R5L - 50) return go(memory, frame, '5L');
    }
    return D(4);
  }

  const incoming = (tl.phase === 'startup' && tl.until <= 12 && d < tl.reach + 160) ||
    (tl.phase === 'active' && d < tl.reach + 200) ||
    (yours && eta < 10);
  if (incoming) {
    memory.q = [];
    memory.hold = 0;
    memory.pending = '';
  } else if (memory.q && memory.q.length) {
    return D(memory.q.shift());
  } else if (memory.pending) {
    const s = memory.pending;
    memory.pending = '';
    return go(memory, frame, s);
  } else if (memory.hold > 0) {
    memory.hold -= 1;
    return D(6);
  }

  if (late && leading) {
    if (yours && eta < 26) return D(4);
    return D(4);
  }

  if (opp.air && d < 1600) return D(4);
  if (memory.sawAir > 0 && !opp.air && d <= R5L - 30 && d > 120) {
    return go(memory, frame, '5L');
  }

  if (me.meter >= 1000 && d < 1300 && (opp.hp <= 250 || (trailing && opp.hp <= 400))) {
    if (tl.slot === '5H' && tl.phase === 'startup') return fireSuper(memory);
    if (yours && eta < 12 && eta > 3) return fireSuper(memory);
  }

  if (yours) {
    if (eta < 9) return D(4);
    if (eta >= 16 && eta <= 33 && d > 1100 && d < 2700 && tl.slot !== '2SP') {
      memory.q = [9, 9, 9];
      memory.airGoal = 1;
      doLock(memory, frame, 'jump');
      return D(9);
    }
    if (eta < 20) return D(4);
    if (!mine && MOVES['5SP'] && eta > 26 && d > 1700 && rng.chance(0.4)) return fire5SP(memory);
  }

  if (tl.slot && tl.phase) {
    if (tl.phase === 'startup') {
      if (canThrow && tl.until >= 6 && tl.slot !== 'super') return go(memory, frame, 'throw');
      if (d <= R5L - 50 && tl.until >= (ST['5L'] || 11) + 1 && tl.slot !== '5L') return go(memory, frame, '5L');
      if (d < tl.reach + 180) return D(tl.guard === 'high' ? 4 : 1);
    }
    if (tl.phase === 'active' && d < tl.reach + 240) return D(tl.guard === 'high' ? 4 : 1);
    if (tl.phase === 'recovery' && tl.left > 3) {
      if (canThrow && tl.left >= 5) return go(memory, frame, 'throw');
      if (d <= R5H - 40 && tl.left >= (ST['5H'] || 18) + 1) return go(memory, frame, '5H');
      if (d <= R5L - 30 && tl.left >= (ST['5L'] || 11) + 1) return go(memory, frame, '5L');
      if (d > R5L + 120 && tl.left >= 16) {
        memory.q = [5, 6, 5, 6];
        memory.hold = 10;
        doLock(memory, frame, 'dash');
        return D(5);
      }
    }
  }

  if (memory.oki > 0) {
    if (dFar > throwR + 60) return D(6);
    if (memory.oki < 16) {
      const r = rng.next();
      if (r < 0.24 && canThrow) return go(memory, frame, 'throw');
      if (r < 0.7 && d <= R5L - 30) return go(memory, frame, '5L');
      return D(4);
    }
    return D(6);
  }

  if (memory.rf < 10) {
    if (d > 1800 && MOVES['5SP'] && !mine && !yours) return fire5SP(memory);
    return D(6);
  }

  if (late && trailing) {
    if (canThrow) return go(memory, frame, 'throw');
    if (d <= R5L - 30) return go(memory, frame, '5L');
    if (me.meter >= 1000 && d < 1200) return fireSuper(memory);
    memory.q = [5, 6, 5, 6];
    memory.hold = 12;
    doLock(memory, frame, 'dash');
    return D(5);
  }

  if (dFar <= throwR && d <= throwR && !opp.air) {
    const r = rng.next();
    const tw = (theyCorner ? 0.04 : 0) + 0.09 + aggro * 0.05;
    if (r < tw && canThrow) return go(memory, frame, 'throw');
    if (r < tw + 0.5 && d <= R5L - 30) return go(memory, frame, '5L');
    if (r < tw + 0.56 && d <= R2L - 90) return go(memory, frame, '2L');
    return D(4);
  }

  if (d <= R5L + 30 && !opp.air) {
    if (opp.move === '5L' && seen.phase === 'startup' && d > R5L - 80) return D(4);
    const r = rng.next();
    if (r < 0.5 && d <= R5L - 40) return go(memory, frame, '5L');
    if (r < 0.78) return D(6);
    if (r < 0.84 && d <= R2L - 90) return go(memory, frame, '2L');
    return D(4);
  }

  if (d <= 2500) {
    const canFB = MOVES['5SP'] && !mine && !yours && !opp.air && tl.slot !== '5SP';
    const safe = canFB && (tl.phase === 'recovery' || isBlk(opp) || isKD(opp) || d > 1650);
    const gamble = canFB && !jumpy && rng.chance(poke * (zoner ? 0.42 : 0.62));
    if ((safe || gamble) && d > 1200 && !(jumpy && d < 1750)) return fire5SP(memory);
    if (zoner && !yours && rng.chance(0.1)) {
      memory.q = [9, 9, 9];
      memory.airGoal = 1;
      doLock(memory, frame, 'jump');
      return D(9);
    }
    if (!yours && d > 1700 && rng.chance(0.07 + aggro * 0.08) && obs.wallBack > 500) {
      memory.q = [5, 6, 5, 6];
      memory.hold = 10;
      doLock(memory, frame, 'dash');
      return D(5);
    }
    if (leading && obs.timeLeft < 700) return D(4);
    return D(d > 1500 ? 6 : (rng.chance(0.58) ? 6 : 4));
  }

  if (MOVES['5SP'] && !mine && !opp.air && rng.chance(0.74)) return fire5SP(memory);
  if (d > 2800 && !yours && rng.chance(0.2)) {
    memory.q = [5, 6, 5, 6];
    memory.hold = 12;
    doLock(memory, frame, 'dash');
    return D(5);
  }
  return D(6);
}
