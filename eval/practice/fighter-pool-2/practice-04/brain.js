// 霆枢战斗 AI：延迟感知下的控距、段位防御、确反与取消确认。
let I = null;
const NEUTRAL = { dir: 5, buttons: [] };
const walk = dir => ({ dir, buttons: [] });
const press = m => ({ dir: m.input.dir, buttons: m.input.buttons.slice() });

export function init(info) { I = info; }

export function decide(obs, memory, strategy, rng) {
  if (!I) return NEUTRAL;
  const s = obs.self;
  const o = obs.opponent;
  const m = I.self.moves;
  const d = obs.distance;
  const delay = obs.delay || 0;
  if (memory.round !== obs.round) {
    memory.round = obs.round;
    memory.projCool = 0;
    memory.rushCool = 20;
    memory.throwCool = 0;
  }
  memory.projCool = Math.max(0, (memory.projCool || 0) - 1);
  memory.rushCool = Math.max(0, (memory.rushCool || 0) - 1);
  memory.throwCool = Math.max(0, (memory.throwCool || 0) - 1);

  const jab = m['5L'];
  const heavy = m['5H'];
  const low = m['2L'];
  const air = m['j.H'];
  const shot = m['5SP'];
  const rush = m['6SP'];
  const aa = m['2SP'];
  const sup = m['super'];
  const jabRange = jab ? jab.reach + 285 : 1100;
  const lowRange = low ? low.reach + 275 : 1150;
  const heavyRange = heavy ? heavy.reach + 280 : 1450;
  const om = o.move && o.move !== 'throw' ? I.opponent.moves[o.move] : null;
  let enemyCounter = false;
  let enemyAA = false;
  for (const slot in I.opponent.moves) {
    const v = I.opponent.moves[slot];
    if (v.block === 'counter') enemyCounter = true;
    if (v.block === 'anti_air') enemyAA = true;
  }

  // 普通技等延迟受击确认再取消；被防或挥空时不自动送出第二个收招。
  if (s.move && s.move !== 'throw') {
    if ((s.move === '5L' || s.move === '5H') && (s.phase === 'active' || s.phase === 'recovery')) {
      if (o.mode === 'hitstun') {
        if (sup && s.meter >= 1000 && d < 1700) return press(sup);
        if (rush && d < 2300) return press(rush);
        if (shot && d >= 2300) return press(shot);
      }
    } else if (s.move === '6SP' && sup && s.meter >= 1000 && d < 1600 && s.phase !== 'startup') {
      if (o.mode === 'hitstun') return press(sup);
    }
    return NEUTRAL;
  }
  if (s.move === 'throw') return NEUTRAL;

  if (s.air) {
    if (air && d < air.reach + 390 && !o.air) return press(air);
    return walk(6);
  }

  const threatRange = om ? om.reach + (om.travel || 0) + (om.grabRange || 0) + 390 : 0;
  if (d < 980 && (o.move === 'throw' || (om && om.block === 'command_grab'))) {
    memory.throwCool = 24;
    return { dir: 5, buttons: ['G'] };
  }

  // 在上升段出升雷：按对手水平速度预计首个生效帧的距离，并排除已经跨过头顶的情况。
  if (aa && o.air && o.mode !== 'knockdown' && o.vy > 10) {
    const toward = Math.max(0, o.vx * (s.x >= o.x ? 1 : -1));
    const impactDistance = d - toward * (delay + aa.startup);
    if (impactDistance > 80 && impactDistance < 950) return press(aa);
  }

  // 弹道快照同样延迟 D 帧，因此预计接触时间必须减去 D。
  let incoming = null;
  let incomingTime = 9999;
  for (const p of obs.projectiles) {
    if (p.mine) continue;
    const dx = s.x - p.x;
    if (p.vx * dx <= 0) continue;
    const t = Math.max(0, Math.abs(dx) - p.r - 260) / Math.max(1, Math.abs(p.vx)) - delay;
    if (t < incomingTime) { incoming = p; incomingTime = t; }
  }
  if (incoming) {
    if (incomingTime < 18) return walk(4);
    if (air && incomingTime < 38 && d > 1400 && rng.chance(enemyAA ? 0.08 : 0.28)) return walk(9);
    if (incomingTime < 27) return walk(4);
  }

  // 对有当身的对手只做严格确反；其他情况下飞膝也可作为接近手段。
  if (om && o.phase === 'recovery') {
    const left = om.recovery - o.phaseFrame - delay;
    if (left > 0) {
      if (sup && s.meter >= 1000 && d < sup.reach + 330 && left > sup.startup) return press(sup);
      if (rush && d < 2700 && left > (enemyCounter ? 18 : 6)) { memory.rushCool = 50; return press(rush); }
      if (heavy && d < heavyRange && left > heavy.startup + 1) return press(heavy);
      if (jab && d < jabRange && left > jab.startup) return press(jab);
      if (low && d < lowRange && left > low.startup) return press(low);
    }
  }

  if (om && (o.phase === 'startup' || o.phase === 'active') && d < threatRange) {
    if (sup && s.meter >= 1000 && o.phase === 'startup' && om.startup - o.phaseFrame >= 3) return press(sup);
    if (om.block === 'command_grab' && d < om.grabRange + 150) return { dir: 5, buttons: ['G'] };
    return walk(om.guard === 'low' ? 1 : 4);
  }

  if (o.mode === 'hitstun') {
    if (jab && d < jabRange) return press(jab);
    if (rush && d < 2350 && memory.rushCool === 0) { memory.rushCool = 45; return press(rush); }
  }

  if (d < Math.max(980, jabRange)) {
    if (memory.throwCool === 0 && d < 900 && rng.chance(o.mode === 'block' ? 0.30 : 0.14)) {
      memory.throwCool = 34;
      return { dir: 5, buttons: ['G'] };
    }
    const roll = rng.next();
    if (jab && d <= jabRange && roll < 0.34) return press(jab);
    if (low && d <= lowRange && roll < 0.64) return press(low);
    if (heavy && d <= heavyRange && roll >= 0.64 && roll < 0.69) return press(heavy);
    if (roll < 0.85) return walk(1);
    return walk(4);
  }

  const enemyShotStart = om && om.block === 'projectile' && o.phase === 'startup';
  const safeToShoot = !incoming || incomingTime > 50;

  if (d < 2200) {
    if (rush && memory.rushCool === 0 && d > heavyRange && (enemyShotStart || rng.chance(enemyCounter ? 0.018 : 0.075))) {
      memory.rushCool = 58;
      return press(rush);
    }
    if (shot && safeToShoot && memory.projCool === 0 && !obs.projectiles.some(p => p.mine) && rng.chance(0.12)) {
      memory.projCool = 42 + rng.int(20);
      return press(shot);
    }
    if (jab && d <= jabRange && rng.chance(0.22)) return press(jab);
    if (low && d <= lowRange && rng.chance(0.18)) return press(low);
    if (d > 1450) return walk(6);
    return rng.chance(0.52) ? walk(1) : walk(6);
  }

  if (rush && d < 2700 && memory.rushCool === 0 && (enemyShotStart || (!incoming && rng.chance(enemyCounter ? 0.005 : 0.025)))) {
    memory.rushCool = 60;
    return press(rush);
  }
  if (shot && safeToShoot && !enemyShotStart && memory.projCool === 0 && !obs.projectiles.some(p => p.mine)) {
    memory.projCool = 46 + rng.int(22);
    return press(shot);
  }
  return walk(6);
}
