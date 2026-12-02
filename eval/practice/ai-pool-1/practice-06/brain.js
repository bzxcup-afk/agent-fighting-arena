// 纸鹤镜像 AI：延迟观测下的帧数推断 + 升龙对空 + 纸鹤牵制 + 收招超必杀惩罚。
let S = {};
let O = {};
let DELAY = 10;

function press(mv) {
  if (!mv || !mv.input) return { dir: 5, buttons: [] };
  return { dir: mv.input.dir, buttons: mv.input.buttons ? mv.input.buttons.slice() : [] };
}
function reachOf(mv, def) {
  return (mv && typeof mv.reach === 'number' && mv.reach > 0) ? mv.reach : def;
}
function startupOf(mv, def) {
  return (mv && typeof mv.startup === 'number' && mv.startup > 0) ? mv.startup : def;
}
function guardDir(g) {
  return g === 'low' ? 1 : 4;
}
function hasMine(projs) {
  for (let i = 0; i < projs.length; i++) if (projs[i].mine) return true;
  return false;
}
function passiveState(mode) {
  return mode === 'block_stand' || mode === 'block_crouch' || mode === 'idle' ||
         mode === 'crouch' || mode === 'walk_f' || mode === 'walk_b';
}

export function init(info) {
  S = (info && info.self && info.self.moves) || {};
  O = (info && info.opponent && info.opponent.moves) || {};
  DELAY = (info && typeof info.delay === 'number') ? info.delay : 10;
}

export function decide(obs, memory, strategy, rng) {
  const me = obs.self;
  const op = obs.opponent;
  const projs = obs.projectiles || [];
  const frame = obs.frame || 0;
  let d = obs.distance;
  if (typeof d !== 'number' || d < 0) d = Math.abs((op.x || 0) - (me.x || 0));

  const jab = S['5L'], heavy = S['5H'], low = S['2L'], airH = S['j.H'];
  const dp = S['2SP'], proj = S['5SP'], sup = S['super'];
  if (!memory) memory = {};
  const A = function (mv) { memory.lastAtk = frame; return press(mv); };
  const aggr = (strategy && typeof strategy.aggression === 'number') ? strategy.aggression : 0.55;

  // 被投：7 帧内按 G 拆投
  if (me.mode === 'thrown' && (me.phaseFrame || 0) <= 6) return { dir: 5, buttons: ['G'] };
  // 受击硬直：按住防御，避免尾帧缓冲出招
  if (me.mode === 'hitstun') return { dir: 4, buttons: [] };

  // 用延迟快照反推对手现在所处的招式时间轴
  let om = null, elapsed = 0, oStart = false, oActive = false, oRec = null;
  if (op.move && op.move !== 'throw' && op.phase && O[op.move]) {
    om = O[op.move];
    const pf = op.phaseFrame || 0;
    let e = pf;
    if (op.phase === 'active') e = (om.startup || 0) + pf;
    else if (op.phase === 'recovery') e = (om.startup || 0) + (om.active || 0) + pf;
    e += DELAY;
    elapsed = e;
    if (e <= om.startup) oStart = true;
    else if (e <= om.startup + om.active) oActive = true;
    else {
      const rem = om.total - e;
      if (rem > 0) oRec = rem;
    }
  }

  // 空中：下落时用 j.H
  if (me.air) {
    if (!me.move && airH && (me.vy || 0) <= 0 && d <= 1400 && (op.y || 0) <= (me.y || 0) + 200) {
      return A(airH);
    }
    return { dir: 5, buttons: [] };
  }

  // 自己的普通技命中后取消成升鹤，形成伤害连段
  if (me.move) {
    if ((me.move === '5L' || me.move === '5H') && dp && (me.combo || 0) >= 1 &&
        me.phase !== 'startup' && (me.phaseFrame || 0) <= 4) {
      return A(dp);
    }
    return { dir: 5, buttons: [] };
  }

  // 起身：先防御；不盲目交超必杀
  if (me.mode === 'knockdown' || me.mode === 'wakeup') return { dir: 4, buttons: [] };

  // 对手倒地/起身：不空挥，拉开距离或用纸鹤压起身
  if (op.mode === 'knockdown' || op.mode === 'wakeup' || op.mode === 'thrown') {
    if (proj && d > 1300 && !hasMine(projs) && rng.chance(0.45)) return A(proj);
    if (d < 1200) return { dir: 4, buttons: [] };
  }

  // 对方飞行道具逼近：立防
  for (let i = 0; i < projs.length; i++) {
    const p = projs[i];
    if (p.mine) continue;
    const gap = Math.abs((p.x || 0) - me.x);
    const coming = ((me.x - (p.x || 0)) * (p.vx || 0)) > 0;
    if (coming && gap < (p.r || 120) + 700) return { dir: 4, buttons: [] };
  }

  // 超必杀：只在对手收招足够长、确保命中时用，避免空发
  if (sup && me.meter >= 1000 && d <= reachOf(sup, 1000) - 60 &&
      oRec !== null && oRec >= startupOf(sup, 14) + 6) {
    return A(sup);
  }

  // 对空：升鹤。按延迟+前摇预测对手落点，避免盲目挥空
  if (dp && op.air) {
    const t = DELAY + startupOf(dp, 12);
    const px = (op.x || 0) + (op.vx || 0) * t;
    const dx = (px - me.x) * (me.facing || 1);
    const dr = reachOf(dp, 900);
    const descending = (op.vy || 0) < 0;
    const near = Math.abs(px - me.x) <= dr + 250;
    if (near && dx >= -120 && (descending || Math.abs(px - me.x) <= dr + 60)) return A(dp);
    if (d < 1500) return { dir: 4, buttons: [] };
  }

  // 对手起招：能抢就抢前摇，否则按段位防御
  if (om && (oStart || oActive)) {
    const threatReach = (om.block === 'projectile') ? 2000 : reachOf(om, 900);
    if (d <= threatReach + 230) {
      if (oStart && jab) {
        const remain = (om.startup || 0) - elapsed;
        if (remain >= startupOf(jab, 11) + 4 && d <= reachOf(jab, 800) + 40) return A(jab);
      }
      return { dir: guardDir(om.guard), buttons: [] };
    }
  }

  // 对手收招：按可用帧数选惩罚；重击只在稳定距离用
  if (oRec !== null && oRec > 0) {
    if (heavy && d <= reachOf(heavy, 900) - 60 && oRec >= startupOf(heavy, 18) + 4) return A(heavy);
    if (jab && d <= reachOf(jab, 800) + 50 && oRec >= startupOf(jab, 11) + 2) return A(jab);
    if (low && d <= reachOf(low, 700) + 50 && oRec >= startupOf(low, 14) + 2) return A(low);
  }

  // 近身：对手摆防御/站着不动时用投技破防（避免刚出过招被防硬直时投空）
  if (d <= 900 && !op.air) {
    const passive = (op.mode === 'block_stand' || op.mode === 'block_crouch' ||
                     op.mode === 'idle' || op.mode === 'crouch' || op.mode === 'walk_f');
    if (passive && (frame - (memory.lastAtk || -999)) > 26 && rng.chance(0.4 + 0.15 * (1 - aggr))) {
      memory.lastAtk = frame;
      return { dir: 5, buttons: ['G'] };
    }
  }

  // 近身连携：以 5L 为主，混入 2L 下段与 5H 重击
  if (jab && d <= reachOf(jab, 800) + 30) {
    const r = rng.next();
    if (low && r < 0.15 && d <= reachOf(low, 700) + 30) return A(low);
    if (heavy && r >= 0.15 && r < 0.30 && d <= reachOf(heavy, 900) + 30) return A(heavy);
    return A(jab);
  }
  if (heavy && d <= reachOf(heavy, 900) + 50 && rng.chance(0.3)) return A(heavy);

  // 中远距离：纸鹤牵制。近距离不乱发，避免收招被跳入惩罚
  const mine = hasMine(projs);
  if (proj && !mine && !op.air && d > reachOf(jab, 800) + 300) {
    const far = d > 1800;
    const safe = passiveState(op.mode) || oRec !== null || (om && om.block === 'projectile');
    if (far || safe) {
      if (rng.chance(far ? 0.62 : 0.45)) return A(proj);
    }
  }

  // 时间将尽且领先：拉开距离，别送
  const t = obs.timeLeft || 0;
  if (t < 480 && me.hp > op.hp + 40) {
    if (obs.wallBack > 700 && d < 1600) return { dir: 4, buttons: [] };
    if (proj && !mine && d > 1100 && rng.chance(0.5)) return A(proj);
    return { dir: 5, buttons: [] };
  }

  // 默认前进逼近
  return { dir: 6, buttons: [] };
}
