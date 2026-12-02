let I;
let M;
let OP;
let opHasCounter = false;

export function init(info) {
  I = info;
  M = info.self.moves;
  OP = info.opponent.moves;
  for (const slot in OP) {
    const m = OP[slot];
    if (m && m.counterWindow) opHasCounter = true;
  }
}

const press = m => ({ dir: m.input.dir, buttons: m.input.buttons });
const has = slot => !!M[slot];
const modeIs = (mode, re) => typeof mode === 'string' && re.test(mode);
const badThrowMode = mode => modeIs(mode, /stun|knock|thrown|land|wake/i);

export function decide(obs, memory, strategy, rng) {
  const me = obs.self;
  const op = obs.opponent;
  const d = obs.distance;
  const f = obs.frame;
  if (!memory.next) memory.next = { hp: op.hp };

  if (op.hp < memory.next.hp) memory.next.hitAt = f;
  memory.next.hp = op.hp;

  const opMove = op.move ? OP[op.move] : null;
  const counterNow = !!(opMove && opMove.counterWindow &&
                        (op.phase === 'startup' || op.phase === 'active'));

  if (me.air) {
    if (!op.air && d < 1100 && has('j.H') && !counterNow) return press(M['j.H']);
    return { dir: 5 };
  }

  for (const p of obs.projectiles) {
    if (p.mine) continue;
    const dx = p.x - me.x;
    if (dx * p.vx < 0 && Math.abs(dx) < 1100) return { dir: 4 };
  }

  const sp = M['super'];
  if (sp && me.meter >= sp.meterCost && !op.air && d < 800 &&
      (op.phase === 'active' || op.phase === 'startup') && rng.chance(0.6)) {
    return press(sp);
  }

  if (op.air && op.phase !== 'active' && d < 1000 && op.y > 200 && op.y < 1500 &&
      op.vy > -40 && has('2SP') && rng.chance(0.8)) {
    return press(M['2SP']);
  }

  if (op.phase === 'startup' || op.phase === 'active') {
    if (counterNow) {
      if (d < 900) return { dir: 1 };
    } else {
      const reach = opMove ? opMove.reach : 1000;
      if (d < reach + 280) {
        if (opMove && opMove.guard === 'low') return { dir: 1 };
        if (op.air) return { dir: 4 };
        return { dir: rng.chance(0.6) ? 1 : 4 };
      }
    }
  }

  const canThrow = op.phase === null || op.phase === 'recovery';
  const throwChance = opHasCounter ? 0.38 : 0.22;
  if (!op.air && canThrow && !badThrowMode(op.mode) && d < 850 &&
      f - (memory.next.hitAt || -999) > 25 &&
      f - (memory.next.throwAt || -999) > 100 && rng.chance(throwChance)) {
    memory.next.throwAt = f;
    return { dir: 6, buttons: ['G'] };
  }

  const own = obs.projectiles.some(p => p.mine);
  if (opHasCounter && d > 850 && !own && has('5SP') &&
      f - (memory.next.proj || -999) > 70 && rng.chance(0.55)) {
    memory.next.proj = f;
    return press(M['5SP']);
  }

  if (d > 1200) {
    if (!own && has('5SP') && f - (memory.next.proj || -999) > 90 && rng.chance(0.7)) {
      memory.next.proj = f;
      return press(M['5SP']);
    }
    return { dir: 6 };
  }

  if (d > 1000) {
    if (has('5SP') && !own && f - (memory.next.proj || -999) > 110 && rng.chance(0.25)) {
      memory.next.proj = f;
      return press(M['5SP']);
    }
    return { dir: 6 };
  }

  const pokeScale = opHasCounter ? 0.30 : 1.0;
  if (has('6SP') && d <= M['6SP'].reach &&
      f - (memory.next.sixAt || -999) > 60 && rng.chance(0.30 * pokeScale)) {
    memory.next.sixAt = f;
    memory.next.myAtk = f;
    return press(M['6SP']);
  }
  if (has('5H') && d <= M['5H'].reach && rng.chance(0.50 * pokeScale)) {
    memory.next.myAtk = f;
    return press(M['5H']);
  }
  if (has('2L') && d <= M['2L'].reach && rng.chance(0.44 * pokeScale)) {
    memory.next.myAtk = f;
    return press(M['2L']);
  }
  if (has('5L') && d <= M['5L'].reach && rng.chance(0.34 * pokeScale)) {
    memory.next.myAtk = f;
    return press(M['5L']);
  }

  if (d > 700) return { dir: 6 };
  if (op.crouching && has('5H') && rng.chance(0.4)) {
    memory.next.myAtk = f;
    return press(M['5H']);
  }
  return { dir: rng.chance(0.5) ? 4 : 5 };
}
