// 纸鹤镜像 AI：安全立回 + 对空升鹤 + 近身投择 + 确认连段。
let I;

export function init(info) {
  I = info;
}

function press(m) {
  if (!m || !m.input) return null;
  return { dir: m.input.dir, buttons: m.input.buttons.slice() };
}

function has(mode, sub) {
  return typeof mode === 'string' && mode.indexOf(sub) >= 0;
}

// 不依赖具体状态名：包含这些片段的通常不可行动（受击、防御硬直、倒地、起身）。
function stunned(mode) {
  return has(mode, 'stun') || has(mode, 'hit') || has(mode, 'knock') ||
    has(mode, 'down') || has(mode, 'wake') || has(mode, 'thrown') ||
    has(mode, 'dead');
}

function isLowMove(name) {
  return name === '2L' || name === '6SP';
}

export function decide(obs, memory, strategy, rng) {
  const moves = I.self.moves;
  const jab = moves['5L'];
  const heavy = moves['5H'];
  const low = moves['2L'];
  const sweep = moves['6SP'];
  const proj = moves['5SP'];
  const dp = moves['2SP'];
  const sup = moves['super'];

  const s = obs.self;
  const o = obs.opponent;
  const d = obs.distance;
  const aggr = strategy && typeof strategy.aggression === 'number'
    ? strategy.aggression : 0.6;

  if (memory.round !== obs.round) {
    memory.round = obs.round;
    memory.lastHp = s.hp;
    memory.techUntil = -1;
    memory.downUntil = -1;
  }
  if (memory.lastHp === undefined) memory.lastHp = s.hp;
  if (memory.techUntil === undefined) memory.techUntil = -1;
  if (memory.downUntil === undefined) memory.downUntil = -1;

  // 被抓后无法从观测看到，用掉血事件预判并按 G 拆投。
  if (s.hp < memory.lastHp) {
    const loss = memory.lastHp - s.hp;
    if (loss >= 100 && loss <= 140 && d < 1000) memory.techUntil = obs.frame + 7;
  }
  memory.lastHp = s.hp;
  if (memory.techUntil >= obs.frame) {
    return { dir: 5, buttons: ['G'] };
  }

  // 确认连段：普通技命中后取消成升鹤/超杀；5H 被防时取消成纸鹤保平安。
  if (!s.air && s.move && s.phase === 'active' &&
      (s.move === '5L' || s.move === '5H')) {
    if (s.combo > 0) {
      if (sup && s.meter >= 1000 && s.move === '5H') return press(sup);
      if (dp) return press(dp);
    } else if (s.move === '5H' && proj) {
      return press(proj);
    }
  }
  if (!s.air && s.move && s.phase === 'active' && s.combo > 0 &&
      (s.move === '2SP' || s.move === '6SP' || s.move === 'super')) {
    memory.downUntil = obs.frame + 46;
  }

  const busy = s.air || s.move !== null || stunned(s.mode);
  if (busy) return { dir: 5, buttons: [] };

  const ownProj = obs.projectiles.some(function (p) { return p.mine; });
  let incoming = false;
  let incomingDist = 99999;
  for (let i = 0; i < obs.projectiles.length; i++) {
    const p = obs.projectiles[i];
    if (!p.mine && (s.x - p.x) * p.vx > 0) {
      incoming = true;
      const dd = Math.abs(s.x - p.x);
      if (dd < incomingDist) incomingDist = dd;
    }
  }

  // 对空：只对真正进入升鹤高度的对手出 2SP，避免空挥。
  if (o.air) {
    if (dp && d < dp.reach + 150 && o.y > 120 && o.y < 1150) {
      return press(dp);
    }
    if (o.y >= 1150 && d > 900) return { dir: 4, buttons: [] };
  }

  // 飞行道具来袭：立防最稳（中段上下都能挡）。
  if (incoming && incomingDist < 1500) {
    return { dir: 4, buttons: [] };
  }

  // 对手正在出招：按段位选择站防/蹲防。
  const oAttacking = o.move !== null && (o.phase === 'startup' || o.phase === 'active');
  if (oAttacking && d < 1500) {
    if (o.move === 'throw') {
      if (d < 1000 && rng.chance(0.8)) return { dir: 5, buttons: ['G'] };
    }
    const lowThreat = !o.air && isLowMove(o.move);
    return { dir: lowThreat ? 1 : 4, buttons: [] };
  }

  // 惩罚收招：按剩余收招帧挑能赶上的最快招式。
  if (o.move !== null && o.phase === 'recovery' && d < 1400) {
    let rec = 20;
    const om = I.opponent.moves[o.move];
    if (om) rec = om.recovery;
    const remain = rec - o.phaseFrame - obs.delay;
    if (remain > 2) {
      if (sup && s.meter >= 1000 && remain >= 14 &&
          d <= sup.reach + 120) return press(sup);
      if (dp && remain >= dp.startup - 1 && d <= dp.reach + 160) {
        if (!o.crouching) return press(dp);
      }
      if (jab && remain >= jab.startup - 2 && d <= jab.reach + 60) return press(jab);
      if (low && remain >= low.startup - 2 && d <= low.reach + 60) return press(low);
      if (heavy && remain >= heavy.startup - 2 && d <= heavy.reach + 80) return press(heavy);
      if (sweep && remain >= sweep.startup - 2 && d <= sweep.reach + 80) return press(sweep);
    }
  }

  const oppDown = has(o.mode, 'knock') || has(o.mode, 'down') ||
    has(o.mode, 'wake') || memory.downUntil >= obs.frame;

  // 对手倒地：补一个纸鹤或用前走压位置。
  if (oppDown) {
    if (!ownProj && proj && d > 900) return press(proj);
    return { dir: 6, buttons: [] };
  }

  const oppThrowable = !o.air && o.vx < 30 &&
    (o.move !== null || (!stunned(o.mode) && !has(o.mode, 'dash')));

  // 近身：投技克制防御与大部分地面出招；再混普通技避免被跳开。
  if (d < 840 && oppThrowable) {
    let throwChance = 0.34 + (aggr - 0.6) * 0.4;
    if (o.crouching) throwChance += 0.28;
    if (has(o.mode, 'block') || has(o.mode, 'guard')) throwChance += 0.25;
    if (rng.chance(throwChance)) return { dir: 5, buttons: ['G'] };
  }

  if (d <= 820) {
    // 对手蹲着：用中段普通技压制；否则下段/平拳择。
    if (o.crouching && heavy && d <= heavy.reach) return press(heavy);
    if (o.crouching && jab && d <= jab.reach && rng.chance(0.5)) return press(jab);
    if (low && d <= low.reach && rng.chance(0.55)) return press(low);
    if (jab && d <= jab.reach) return press(jab);
    if (heavy && d <= heavy.reach && rng.chance(0.25)) return press(heavy);
    return { dir: 6, buttons: [] };
  }

  if (d <= 1150) {
    if (aggr > 0.5 && low && d <= low.reach && rng.chance(0.3)) return press(low);
    if (!ownProj && proj && !incoming && rng.chance(0.16 + aggr * 0.1)) return press(proj);
    return { dir: 6, buttons: [] };
  }

  // 远距离：铺纸鹤，然后跟过去。
  if (!ownProj && proj && !incoming) {
    if (d > 1500 && rng.chance(0.55)) return press(proj);
    if (d > 1100 && rng.chance(0.25)) return press(proj);
  }
  if (obs.wallBack < 260 && d > 1200) return { dir: 4, buttons: [] };
  return { dir: 6, buttons: [] };
}
