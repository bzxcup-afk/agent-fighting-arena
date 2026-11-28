// 白狐 AI：中距离晃步 + 狐火逼对手行动，抓挥空用突进贴身；贴身用投与必杀择。
// rng 是对象：rng.next() / rng.int(n) / rng.chance(p)。
let I = null;

export function init(info) {
  I = info;
}

function mv(slot) {
  return (I && I.self && I.self.moves && I.self.moves[slot]) || null;
}

function press(m) {
  return { dir: m.input.dir, buttons: m.input.buttons };
}

function oppMoveInfo(slot) {
  if (!I || !I.opponent || !I.opponent.moves || !slot) return null;
  return I.opponent.moves[slot] || null;
}

// 观测是 delay 帧前的快照：把阶段内帧号换算到"现在"
function timings(op, om, delay) {
  const f = (op.phaseFrame || 1) + delay;
  if (op.phase === 'startup') {
    const left = om.startup - f;
    if (left >= 0) return { untilHit: left, untilFree: left + om.active + om.recovery, phaseNow: 'startup' };
    return timings({ phase: 'active', phaseFrame: 1 - left }, om, 0);
  }
  if (op.phase === 'active') {
    const left = om.active - f;
    if (left >= 0) return { untilHit: 0, untilFree: left + om.recovery, phaseNow: 'active' };
    return { untilHit: -1, untilFree: om.recovery - (1 - left), phaseNow: 'recovery' };
  }
  return { untilHit: -1, untilFree: om.recovery - f, phaseNow: 'recovery' };
}

export function decide(obs, memory, strategy, rng) {
  if (!memory.setup) {
    memory.setup = true;
    memory.bait = 0;
    memory.blockHold = 0;
    memory.guardLow = false;
    memory.fireCd = 0;
  }
  if (memory.fireCd > 0) memory.fireCd--;

  const me = obs.self;
  const op = obs.opponent;
  const d = obs.distance;
  const delay = obs.delay || 10;

  const jab = mv('5L');
  const heavy = mv('5H');
  const low = mv('2L');
  const fire = mv('5SP');
  const rush = mv('6SP');
  const aa = mv('2SP');
  const sup = mv('super');
  const meter = me.meter || 0;

  // ---- 出招中：普通技命中后取消成突进 ----
  if (me.move) {
    const isNormal = me.move === '5L' || me.move === '5H' || me.move === '2L';
    if (rush && isNormal && me.combo > 0 && (me.phase === 'active' || me.phase === 'recovery')) {
      if (!memory.canceled) {
        memory.canceled = true;
        return press(rush);
      }
    }
    return { dir: 5, buttons: [] };
  }
  memory.canceled = false;

  // ---- 被击倒 / 起身 / 硬直：不抢招 ----
  if (me.mode === 'knockdown' || me.mode === 'wakeup' || me.mode === 'hitstun') {
    return { dir: 5, buttons: [] };
  }

  // ---- 对手在空中：贴脸才对空，否则稳防 ----
  if (op.air) {
    if (aa && d < 700) return press(aa);
    if (d < 1200) return { dir: 4, buttons: [] };
    return { dir: 6, buttons: [] };
  }

  const om = op.move ? oppMoveInfo(op.move) : null;
  const t = om && op.phase ? timings(op, om, delay) : null;

  // ---- 反击核心：对手挥空 / 收招中，突进贴身 ----
  if (t && t.phaseNow === 'recovery' && rush && t.untilFree >= 9 && d < (rush.travel || 0) + 700) {
    if (sup && meter >= 1000 && d < 850) return press(sup);
    return press(rush);
  }

  // ---- 对手在出招：防（看不清段位就按招式表猜） ----
  if (op.move && d < 1700) {
    if (om && om.guard === 'low') return { dir: 1, buttons: [] };
    if (om && om.guard === 'high') return { dir: 4, buttons: [] };
    if (memory.blockHold <= 0) {
      memory.guardLow = rng.chance(0.3);
      memory.blockHold = 10;
    }
    memory.blockHold--;
    return { dir: memory.guardLow ? 1 : 4, buttons: [] };
  }

  // ---- 飞行道具 ----
  let enemyShot = false;
  let myShot = false;
  if (obs.projectiles) {
    for (let i = 0; i < obs.projectiles.length; i++) {
      if (obs.projectiles[i].mine) myShot = true;
      else enemyShot = true;
    }
  }
  if (enemyShot) return { dir: 4, buttons: [] };

  // ---- 贴身：择（含普通投） ----
  if (d < 900) {
    if (sup && meter >= 1000 && d < 850 && rng.chance(0.5)) return press(sup);
    const r = rng.next();
    if (r < 0.28 && jab) return press(jab);
    if (r < 0.44 && low) return press(low);
    if (r < 0.54 && heavy) return press(heavy);
    if (r < 0.66) return { dir: 5, buttons: ['G'] };
    if (r < 0.74) return { dir: 6, buttons: [] };
    return { dir: 4, buttons: [] };
  }

  // ---- 中远距离：偶尔放一发狐火逼对手行动（有冷却，场上没有自己的弹） ----
  if (fire && !myShot && memory.fireCd === 0 && d > 1400 && d < 3400 && rng.chance(0.35)) {
    memory.fireCd = 100;
    return press(fire);
  }

  // ---- 中距离：诱敌 ----
  if (d < 1900) {
    if (memory.bait > 0) {
      memory.bait--;
      return { dir: 4, buttons: [] };   // 后撤步同时立防
    }
    if (heavy && d < (heavy.reach || 0) + 100 && rng.chance(0.22)) {
      return press(heavy);
    }
    const r = rng.next();
    if (r < 0.40) {
      memory.bait = 8 + rng.int(16);
      return { dir: 4, buttons: [] };
    }
    if (r < 0.66) return { dir: 6, buttons: [] };
    if (r < 0.74) return { dir: 5, buttons: [] };
    return { dir: 4, buttons: [] };
  }

  // ---- 远距离：跟着弹幕前压 ----
  return { dir: 6, buttons: [] };
}
