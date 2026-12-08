// 探针：丝影狐 + 中跳、蹲躲 / 跳过飞行道具，再加 rules-0.6 的起身选择、推防、追打滚动（S3 第 4 步验证用，不参赛）
let I;

export function init(info) {
  I = info;
  I.oppHasCounter = false;
  I.oppHasProj = false;
  I.oppProjectiles = [];
  I.oppMaxGround = 900;
  const moves = (info.opponent && info.opponent.moves) || {};
  for (const k in moves) {
    const m = moves[k];
    if (!m) continue;
    if (m.block === 'counter') I.oppHasCounter = true;
    if (m.projectile) {
      I.oppHasProj = true;
      I.oppProjectiles.push(m.projectile);
    }
    if (m.reach && k !== 'j.H' && m.block !== 'projectile' && m.reach > I.oppMaxGround) {
      I.oppMaxGround = m.reach;
    }
  }
}

function press(m) {
  if (!m || !m.input) return { dir: 5, buttons: [] };
  return { dir: m.input.dir, buttons: m.input.buttons ? m.input.buttons.slice() : [] };
}

function knob(strategy, name, fallback) {
  if (strategy && typeof strategy[name] === 'number') return strategy[name] / 100;
  if (strategy && strategy[name] && typeof strategy[name].value === 'number') {
    return strategy[name].value / 100;
  }
  return fallback;
}

function back() { return { dir: 4, buttons: [] }; }
function fwd() { return { dir: 6, buttons: [] }; }
function throwF() { return { dir: 6, buttons: ['G'] }; }

// 按弹体和受击框的圆矩形判定逐帧预测，接触也算命中。前跳太迟时可选原地或后跳。
function clearShot(jump, shot, px, ahead, obs, move) {
  const speed = Math.abs(shot.vx);
  const half = jump.hurt.w / 2;
  const reach = half + shot.r;
  if (px - speed * jump.prejump <= reach) return false;
  // 墙边只保守使用身体边缘以内的位移。
  const room = move === 0 ? 0 : Math.max(0, (move > 0 ? obs.wallFront : obs.wallBack) - half);
  for (let i = 0; i < jump.air.length; i++) {
    const pos = jump.air[i];
    const shifted = Math.min(pos.dx, room) * move * ahead;
    const gap = px - speed * (jump.prejump + i + 1) - shifted;
    const dx = Math.max(0, Math.abs(gap) - half);
    const dy = Math.max(0, pos.y - shot.y, shot.y - pos.y - jump.hurt.h);
    if (dx * dx + dy * dy <= shot.r * shot.r) return false;
    if (gap < -reach) return true;
  }
  return false;
}

export function decide(obs, memory, strategy, rng) {
  const me = obs.self;
  const op = obs.opponent;
  const d = obs.distance;
  const M = (I && I.self && I.self.moves) || {};
  const OM = (I && I.opponent && I.opponent.moves) || {};
  const agr = knob(strategy, 'aggression', 0.34);
  const baitN = knob(strategy, 'bait', 0.72);
  const opMv = op.move ? OM[op.move] : null;
  const inRec = !!(op.move && op.phase === 'recovery');
  const swinging = !!(op.move && (op.phase === 'startup' || op.phase === 'active'));

  if (!memory.t) memory.t = 0;
  memory.t++;
  if (memory.throwAt && memory.t - memory.throwAt > 40) memory.throwAt = 0;

  // 跳法和方向都已在起跳输入帧确定。
  if (me.mode === 'prejump') return { dir: 5, buttons: [] };

  const D = I.defense;
  // 起身：软倒地剩 3 帧时决定，同一次倒地只决定一次。背后靠墙且对手贴近就前滚穿过去，只是贴近就后滚，其余原地起
  if (D && me.mode === 'knockdown') {
    if (me.knockdown !== 'soft') return back();
    if (me.left > 3) return { dir: memory.wakeDir || 5, buttons: [] };
    if (memory.wakeEnd !== obs.frame + me.left) {
      memory.wakeEnd = obs.frame + me.left;
      const close = d < 1500;
      const cornered = obs.wallBack < D.roll.back + 300;
      memory.wakeDir = close && cornered ? 6 : close && rng.chance(0.7) ? 4 : 5;
    }
    return { dir: memory.wakeDir, buttons: memory.wakeDir !== 5 && me.left === 3 ? ['L'] : [] };
  }
  memory.wakeDir = 5;
  // 推防：丝影狐靠控距吃饭，挡下近身攻击就推开（满能量留给超必杀）
  if (D && me.mode === 'blockstun') {
    if (me.pushblock && me.meter < 1000 && memory.pbChain !== me.blockChain) {
      memory.pbChain = me.blockChain;
      return { dir: 4, buttons: ['L', 'H'] };
    }
  } else memory.pbChain = 0;
  // 追打滚动：推算真实帧号和落点，能在无敌结束后的破绽里打到就出招，否则向落点走
  if (D && op.mode === 'roll' && !me.move && !me.air) {
    const t = op.phaseFrame + obs.delay;
    const dist = op.rollDir === op.facing ? D.roll.fwd : D.roll.back;
    const endX = Math.max(-3000, Math.min(3000, op.x + op.rollDir * dist * Math.max(0, D.roll.invuln - op.phaseFrame) / D.roll.invuln));
    const gap = Math.abs(endX - me.x);
    let best = null;
    for (const k of ['5L', '2L', '5H', '6SP']) {
      const m = M[k];
      if (m && t + m.startup >= D.roll.invuln && t + m.startup < D.roll.frames - 1 && (m.reach || 0) + (m.travel || 0) >= gap - 50
        && (!best || m.damage > best.damage)) best = m;
    }
    if (best) return press(best);
    if (t < D.roll.frames) return { dir: (endX - me.x) * me.facing > 0 ? 6 : 4, buttons: [] };
  }

  // 自己出招中：命中取消，否则后撤
  if (me.move && me.phase) {
    const mine = M[me.move];
    const canSpecial = mine && mine.cancel && mine.cancel.indexOf('special') >= 0;
    const canSuper = mine && mine.cancel && mine.cancel.indexOf('super') >= 0;
    if (me.combo >= 1 && me.phase !== 'recovery') {
      if (canSuper && me.meter >= 1000 && M.super) return press(M.super);
      if (canSpecial && op.air && M['2SP'] && d < 1500) return press(M['2SP']);
      if (canSpecial && M['6SP'] && !(I.oppHasCounter && !inRec)) return press(M['6SP']);
    }
    return back();
  }

  if (me.air) {
    if (M['j.H'] && d < 1100 && me.vy < 0) return press(M['j.H']);
    return fwd();
  }

  const hpLead = me.hp - op.hp;
  if (obs.timeLeft < 700 && hpLead > 30) return back();

  // 对空：只打跳过来的人，不跟对方升龙对挥
  if (op.air && M['2SP'] && d < 1400 && op.y > 280 && op.y < 1500) {
    const theyAA = opMv && opMv.block === 'anti_air';
    if (!theyAA) return press(M['2SP']);
  }

  // 飞行道具的位置滞后 obs.delay 帧，自己的位置是当前帧。
  const projs = obs.projectiles || [];
  let threatProj = null;
  for (let i = 0; i < projs.length; i++) {
    const p = projs[i];
    const x = p.x + p.vx * obs.delay;
    if (!p.mine && (x - me.x) * p.vx < 0) {
      const px = Math.abs(x - me.x);
      if (!threatProj || px / Math.abs(p.vx) < threatProj.px / Math.abs(threatProj.p.vx)) threatProj = { p, x, px };
    }
  }
  if (threatProj) {
    const { p, x, px } = threatProj;
    const move = I.oppProjectiles.find(m => m.y === p.y && m.radius === p.r && m.speed === Math.abs(p.vx));
    const evade = move && move.evade;
    if (evade && evade.crouch && px < 2400) return { dir: 1, buttons: [] };
    if (evade && evade.jump && I.jumps) {
      const ahead = (x - me.x) * me.facing > 0 ? 1 : -1;
      for (const move of [1, 0, -1]) {
        if (clearShot(I.jumps.jump, p, px, ahead, obs, move)) return { dir: 8 + move, buttons: [] };
      }
    }
    if (px < 2400) return back();
  }

  // 对手当身窗口内：不伸手，贴了就投
  if (opMv && opMv.block === 'counter' && !inRec) {
    if (d < 880 && !op.air && memory.t - (memory.throwAt || 0) > 25) {
      memory.throwAt = memory.t;
      return throwF();
    }
    return back();
  }

  // 对手出招：射程内当身，射程外等收招再罚
  if (swinging && opMv) {
    const theirReach = opMv.reach || 0;
    const isStrike = opMv.block === 'strike' || opMv.block === 'rush';
    if (isStrike && !op.air && d < theirReach + 80 && d < 1300 && M['5SP']) {
      return press(M['5SP']);
    }
    if (M.super && me.meter >= 1000 && op.phase === 'startup' && (opMv.startup || 0) >= 14 && d < 1800 && isStrike) {
      return press(M.super);
    }
    if (d > theirReach + 100 || op.phase === 'active') {
      // 可能挥空：先靠近，等收招
      if (d > 1400) return fwd();
      return back();
    }
  }

  // 收招惩罚：这是诱空的兑现
  if (inRec && !op.air) {
    if (M.super && me.meter >= 1000 && d < 2000 && (opMv && (opMv.recovery || 0) >= 18)) {
      return press(M.super);
    }
    if (M['6SP'] && d > 900 && d < (M['6SP'].travel || 1500) + 900) return press(M['6SP']);
    if (M['5L'] && d <= (M['5L'].reach || 800) + 80) return press(M['5L']);
    if (M['5H'] && !I.oppHasCounter && d <= (M['5H'].reach || 1200)) return press(M['5H']);
    return fwd();
  }

  const jabR = M['5L'] ? M['5L'].reach : 800;
  const hR = M['5H'] ? M['5H'].reach : 1200;

  // 对当身手：默认走投，不查场
  if (I.oppHasCounter) {
    if (d < 860 && !op.air && memory.t - (memory.throwAt || 0) > 28) {
      memory.throwAt = memory.t;
      return throwF();
    }
    if (d < 900 && M['2L'] && rng.chance(0.2)) return press(M['2L']);
    if (d > 950) return fwd();
    return back();
  }

  // 贴身
  if (d <= jabR) {
    if (rng.chance(0.14 * baitN)) return back();
    if (d < 880 && !op.air && memory.t - (memory.throwAt || 0) > 30 && rng.chance(0.16)) {
      memory.throwAt = memory.t;
      return throwF();
    }
    if (M['2L'] && rng.chance(0.24)) return press(M['2L']);
    if (rng.chance(0.62 + agr * 0.2)) return press(M['5L']);
    return back();
  }

  // 5H 查场（不当身手）
  if (d <= hR && d > jabR + 40) {
    if (rng.chance(0.16)) return press(M['5H']);
    if (rng.chance(baitN * 0.5)) return back();
    return { dir: 5, buttons: [] };
  }

  // 中距离偶尔尝试中跳接近，空中仍沿用原来的 j.H 逻辑。
  if (I.jumps && I.jumps.hop && d > 1200 && d < 1700 && !swinging && rng.chance(0.06 + agr * 0.08)) {
    return { dir: 9, buttons: ['L'] };
  }
  const sweet = (I.oppMaxGround || 900) + 140;
  if (d < sweet - 200) return back();
  if (d > sweet + 420) {
    if (M['6SP'] && d > 2000 && d < 3200 && rng.chance(0.12 + agr * 0.15)) return press(M['6SP']);
    if (obs.timeLeft < 900 && hpLead < -160 && M['6SP'] && d > 1100) return press(M['6SP']);
    return fwd();
  }

  if (rng.chance(0.5 * baitN)) return back();
  return { dir: 5, buttons: [] };
}
