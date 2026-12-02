// Paper-crane mirror AI: 5SP control + throw mix. 2SP only vs obvious jump-ins.
let S = {};
let DELAY = 10;
let TR = 900;

export function init(info) {
  S = (info && info.self && info.self.moves) || {};
  DELAY = (info && info.delay) || 10;
  const r = (info && info.rules) || {};
  if (typeof r.throwRange === 'number') TR = r.throwRange;
}

function N(dir, buttons) { return { dir: dir || 5, buttons: buttons || [] }; }
function P(slot) {
  const m = S[slot];
  if (!m || !m.input) return N(5);
  const b = m.input.buttons;
  return { dir: m.input.dir, buttons: b ? b.slice() : [] };
}
function reach(slot, fb) {
  const m = S[slot];
  return m && typeof m.reach === 'number' && m.reach > 0 ? m.reach : fb;
}
function stu(slot, fb) {
  const m = S[slot];
  return m && typeof m.startup === 'number' && m.startup > 0 ? m.startup : fb;
}
function recn(slot, fb) {
  const m = S[slot];
  return m && typeof m.recovery === 'number' && m.recovery > 0 ? m.recovery : fb;
}
function actn(slot, fb) {
  const m = S[slot];
  return m && typeof m.active === 'number' && m.active > 0 ? m.active : fb;
}
function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
function abs(x) { return x < 0 ? -x : x; }
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function mode(f) { return String(f && f.mode != null ? f.mode : ''); }

function busy(self) {
  if (!self) return false;
  if (self.move) return true;
  const m = mode(self);
  return m === 'hitstun' || m === 'blockstun' || m === 'knockdown' || m === 'wakeup' || m === 'thrown'
    || m === 'dash' || m === 'dash_f' || m === 'dash_b' || m === 'prejump';
}

function G() { return { dir: 6, buttons: ['G'] }; }
function tech() { return { dir: 4, buttons: ['G'] }; }

function recLeft(obs) {
  const opp = obs.opponent;
  if (!opp || !opp.move) return 0;
  const dly = obs.delay || DELAY;
  const pf = num(opp.phaseFrame, 1);
  if (opp.move === 'throw') return opp.phase === 'recovery' ? 20 - pf - dly : 0;
  const R = recn(opp.move, 16), A = actn(opp.move, 3), U = stu(opp.move, 12);
  if (opp.phase === 'recovery') return R - pf - dly;
  if (opp.phase === 'active') {
    const into = pf + dly;
    return into <= A ? -1 : R - (into - A);
  }
  if (opp.phase === 'startup') return -(U - pf - dly);
  return 0;
}

function theirBall(obs) {
  const list = obs.projectiles || [];
  const dly = obs.delay || DELAY;
  const sx = num(obs.self.x, 0);
  let best = 999;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (!p || p.mine) continue;
    const vx = num(p.vx, 0);
    const px = num(p.x, 0) + vx * dly;
    const rel = sx - px;
    if (!((vx > 0 && rel > 0) || (vx < 0 && rel < 0))) continue;
    const f = (abs(rel) - num(p.r, 140) - 300) / (abs(vx) || 1);
    if (f < best) best = f;
  }
  return best;
}

function myBall(obs, memory) {
  const list = obs.projectiles || [];
  for (let i = 0; i < list.length; i++) if (list[i] && list[i].mine) return true;
  return !!(memory.firedAt && obs.frame - memory.firedAt < 18);
}

function canThrow(obs, memory) {
  if (memory.noThrow && obs.frame < memory.noThrow) return false;
  const opp = obs.opponent;
  if (!opp || opp.air) return false;
  const m = mode(opp);
  if (m === 'hitstun' || m === 'knockdown' || m === 'wakeup' || m === 'thrown' || m === 'prejump') return false;
  const d = num(obs.distance, 9999);
  const vx = num(opp.vx, 0);
  const away = (num(opp.x, 0) > num(obs.self.x, 0)) ? vx > 8 : vx < -8;
  return d <= (away ? TR - 250 : TR - 90);
}

function stuck5SP(opp, dly) {
  if (!opp || opp.move !== '5SP') return false;
  const U = stu('5SP', 20), A = actn('5SP', 3), R = recn('5SP', 26);
  const pf = num(opp.phaseFrame, 1);
  let el = pf;
  if (opp.phase === 'active') el = U + pf;
  if (opp.phase === 'recovery') el = U + A + pf;
  return el + dly < U + A + R - 8;
}

export function decide(obs, memory, strategy, rng) {
  if (!memory._ok) { memory._ok = 1; memory.round = -1; }
  if (!rng || typeof rng.next !== 'function') rng = { next: function () { return 0.4; } };
  strategy = strategy || {};

  const self = obs.self, opp = obs.opponent;
  const d = num(obs.distance, 0);
  const dly = obs.delay || DELAY;
  const jabR = reach('5L', 880);
  const zone = num(strategy.zone, 66);
  const pressure = num(strategy.pressure, 50);
  const tMix = clamp(num(strategy.throwMix, 28) / 100, 0.12, 0.32);
  const jumpN = num(strategy.jump, 22);

  if (memory.round !== obs.round) {
    memory.round = obs.round;
    memory.firedAt = 0;
    memory.noThrow = 0;
    memory.tech = 0;
    memory.prevMove = null;
    memory.afterBlock = 0;
  }
  if (self.body && typeof self.body.throwRange === 'number') TR = self.body.throwRange;
  if (self.move !== memory.prevMove) {
    if (self.move === 'throw') memory.noThrow = obs.frame + 40;
    if (self.move === '5SP') memory.firedAt = obs.frame;
    memory.prevMove = self.move;
  }
  if (mode(self) === 'blockstun') memory.afterBlock = 6;
  else if (memory.afterBlock > 0) memory.afterBlock--;
  if (memory.tech > 0) memory.tech--;

  if (opp.move === 'throw' && opp.phase !== 'recovery') {
    memory.tech = 2;
    return tech();
  }
  if (memory.tech > 0 && d < TR + 60) return tech();

  const sm = mode(self);
  if (sm === 'hitstun' || sm === 'thrown') return tech();
  if (sm === 'knockdown' || sm === 'wakeup') return N(1);

  if (self.air) {
    const y = num(self.y, 0);
    if (d < reach('j.H', 980) + 80 && y > 400 && y < 1400 && num(self.vy, 0) <= 5) return P('j.H');
    return N(6);
  }

  if (busy(self)) {
    if (opp.air || opp.move === 'j.H') return N(4);
    return N(1);
  }

  if (opp.air && opp.move === 'j.H' && num(opp.y, 0) > 500 && d < 900) return P('2SP');

  const left = recLeft(obs);
  if (opp.move === '5SP' && stuck5SP(opp, dly) && d > 1450 && d < 3400) {
    if (rng.next() < clamp(jumpN / 100 + 0.4, 0.3, 0.85)) return N(9);
  }
  if (opp.move === '5SP' && opp.phase === 'startup' && d <= TR - 100 && canThrow(obs, memory)) return G();

  if (opp.move && opp.phase === 'startup') {
    const mv = opp.move;
    if (mv === 'j.H') return N(4);
    if (mv === '5H' || mv === '6SP' || mv === '2L' || mv === '2SP' || mv === 'super' || mv === '5L') return N(1);
  }
  if (opp.move && opp.phase === 'active' && left < 0) {
    return N(opp.air || opp.move === 'j.H' ? 4 : 1);
  }
  if (left >= 18 && d <= reach('5H', 1050) && !opp.air) return P('5H');
  if (left >= 11 && d <= jabR - 40 && !opp.air) return P('5L');
  if (left >= 5 && canThrow(obs, memory)) return G();

  const tball = theirBall(obs);
  if (tball < 14) return N(1);
  if (tball < 46 && stuck5SP(opp, dly) && d > 1400) return N(9);
  if (tball < 40) return N(1);

  const om = mode(opp);
  if (om === 'knockdown' || om === 'wakeup') return d > 480 ? N(6) : N(1);

  if (memory.afterBlock > 0 && canThrow(obs, memory) && rng.next() < 0.5) return G();

  const have = myBall(obs, memory);
  const turtle = num(obs.timeLeft, 3600) < 210 && num(self.hp, 0) > num(opp.hp, 0) + 10;
  if (turtle) {
    if (d < jabR) return N(4);
    if (!have && d > 1400) { memory.firedAt = obs.frame; return P('5SP'); }
    return N(4);
  }

  if (!have && d > 1250 && d < 4400 && !opp.air && !(opp.move && opp.phase === 'startup')) {
    let p = clamp(zone / 100, 0.4, 0.9);
    if (d > 2100) p += 0.12;
    if (d > 3000) p += 0.08;
    if (rng.next() < p) {
      memory.firedAt = obs.frame;
      return P('5SP');
    }
  }

  if (have && d > jabR) return N(6);

  if (d <= TR - 90 && canThrow(obs, memory)) {
    const r = rng.next();
    if (r < tMix) return G();
    if (r < tMix + 0.26) return P('2L');
    if (r < tMix + 0.5) return P('5L');
    return N(1);
  }

  if (d <= jabR - 30) {
    const r = rng.next();
    if (r < 0.64) return P('5L');
    if (r < 0.82) return P('2L');
    return N(1);
  }

  if (d > jabR) {
    if (rng.next() < clamp(pressure / 100, 0.4, 0.88)) return N(6);
    if (d > 1700 && !have && rng.next() < 0.5) { memory.firedAt = obs.frame; return P('5SP'); }
    return N(5);
  }
  return P('5L');
}
