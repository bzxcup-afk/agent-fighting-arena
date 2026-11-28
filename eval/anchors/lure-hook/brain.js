// 空钩：格挡认招，挥空再罚；有当身的对手用投拆，有弹的对手先跳。
let I;
let oppHasCounter = false;

export function init(info) {
  I = info;
  oppHasCounter = false;
  const oms = info.opponent && info.opponent.moves;
  if (oms) {
    for (const k in oms) {
      if (oms[k] && oms[k].block === 'counter') oppHasCounter = true;
    }
  }
}

const press = (m) => ({ dir: m.input.dir, buttons: m.input.buttons.slice() });

function oppMove(obs) {
  const id = obs.opponent.move;
  if (!id || id === 'throw') return null;
  return I.opponent.moves[id] || null;
}

export function decide(obs, memory, strategy, rng) {
  const me = obs.self;
  const opp = obs.opponent;
  const d = obs.distance;
  const delay = obs.delay || 10;
  const moves = I.self.moves;
  const om = oppMove(obs);
  const jab = moves['5L'];
  const poke = moves['5H'];
  const low = moves['2L'];
  const counter = moves['5SP'];
  const rush = moves['6SP'];
  const aa = moves['2SP'];
  const superM = moves['super'];

  memory.back = memory.back || 0;

  if (me.move === '5L' && me.combo > 0 && me.phase !== 'startup') {
    if (opp.air && aa) return press(aa);
    if (!oppHasCounter && rush && d > 450) return press(rush);
  }

  if (opp.air && aa && d < 1500 && (opp.y > 280 || d < 1100)) return press(aa);

  if (om && om.block === 'counter') return { dir: 4 };

  const bullet = obs.projectiles.find((p) => !p.mine);
  if (bullet && !me.air) {
    const dist = Math.abs(bullet.x - me.x);
    if (dist < 2200) {
      if (dist > 350 && dist < 1900) return { dir: 9 };
      return { dir: 4 };
    }
  }

  let attacking = false;
  let recovering = false;
  let timeToActive = 999;
  if (om && opp.phase) {
    const reach = om.reach || 0;
    if (opp.phase === 'startup') {
      timeToActive = om.startup - opp.phaseFrame - delay;
      if (d > reach + 140) recovering = true;
      else if (timeToActive <= 12) attacking = true;
    } else if (opp.phase === 'active') {
      const activeLeft = om.active - opp.phaseFrame - delay;
      if (activeLeft > 0 && d <= reach + 80) attacking = true;
      else recovering = true;
    } else if (opp.phase === 'recovery') {
      recovering = true;
    }
  }

  if (superM && me.meter >= 1000 && attacking && d < 1400 && !opp.air) {
    return press(superM);
  }

  if (
    counter &&
    attacking &&
    !opp.air &&
    !oppHasCounter &&
    d < 1100 &&
    timeToActive >= 2 &&
    timeToActive <= 8 &&
    om &&
    om.block !== 'projectile' &&
    om.block !== 'anti_air' &&
    om.block !== 'counter'
  ) {
    return press(counter);
  }

  if (attacking) {
    if (om && om.guard === 'low') return { dir: 1 };
    return { dir: 4 };
  }

  if (recovering) {
    if (jab && d <= jab.reach + 20) return press(jab);
    if (d < 820 && !opp.air && opp.y < 40) return { dir: 6, buttons: ['G'] };
    if (!oppHasCounter && rush && d > 700 && d < 2200 && !bullet) return press(rush);
    if (!oppHasCounter && poke && d <= poke.reach) return press(poke);
    return { dir: 6 };
  }

  // 对面有当身：近身投，不拿慢招去撞
  if (oppHasCounter && !om) {
    if (d < 840 && !opp.air) {
      if (rng.chance(0.55)) return { dir: 6, buttons: ['G'] };
      if (low && rng.chance(0.25)) return press(low);
      return { dir: 4 };
    }
    if (d < 1600) return { dir: 6 };
    return { dir: 6 };
  }

  if (jab && d <= jab.reach) {
    if (low && !opp.crouching && rng.chance(0.22)) return press(low);
    if (rng.chance(0.18)) return { dir: 4 };
    return press(jab);
  }

  if (poke && d <= poke.reach + 160) {
    if (memory.back > 0) {
      memory.back -= 1;
      return { dir: 4 };
    }
    if (rng.chance(0.26)) {
      memory.back = 18 + rng.int(10);
      return { dir: 4 };
    }
    if (!oppHasCounter && rng.chance(0.22)) return press(poke);
    if (rng.chance(0.2)) return { dir: 4 };
    return { dir: 6 };
  }

  if (!oppHasCounter && !bullet && rush && d < 2500 && rng.chance(0.03)) return press(rush);
  return { dir: 6 };
}
