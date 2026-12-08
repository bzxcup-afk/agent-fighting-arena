// brain.js — 震岳 Volt-Striker 实战格斗 AI (v5)
// 核心策略：
// 1. 延迟补偿：用保守速度外推与飞行道具实时追踪弥补 D=10 帧观测延迟
// 2. 精确防御与压进：静止蹲防（dir=1）稳住阵地，遇空中技或高段转立防（dir=4）；挡波后立即前冲刺拉近距离
// 3. 严谨确反与确认：绝不裸放超必杀与 -13 突进，仅在命中确认取消、相手明显破绽或可计算必中硬直（remFrames >= 23 / 18）时打满伤害
// 4. 精准对空（2SP）：仅在对手上升/顶点且水平移动未后退撤离时出招，避免对方落地防住

let I = null;
let OPP = {};

export function init(info) {
  I = info;
  const oppMoves = info.opponent && info.opponent.moves ? info.opponent.moves : {};
  let maxMelee = 950;
  let lowReach = 0;
  let highGroundReach = 0;
  let hasCounter = false;
  let hasInvulnReversal = false;
  let projMove = null;
  let cgrabRange = 0;
  let fastestStartup = 99;
  let hasAntiAir = false;

  for (const [slot, m] of Object.entries(oppMoves)) {
    if (!m) continue;
    if (m.startup < fastestStartup) fastestStartup = m.startup;
    if (m.block !== 'projectile' && m.block !== 'teleport' && m.block !== 'buff' && slot !== 'j.H') {
      const effReach = (m.reach || 0) + (m.travel || 0);
      if (effReach > maxMelee) maxMelee = effReach;
      if (m.guard === 'low' && effReach > lowReach) lowReach = effReach;
      if (m.guard === 'high' && effReach > highGroundReach) highGroundReach = effReach;
    }
    if (m.block === 'counter') hasCounter = true;
    if (m.block === 'anti_air') hasAntiAir = true;
    if (m.invuln && m.invuln.kind === 'all' && slot !== 'super') hasInvulnReversal = true;
    if (m.block === 'projectile') projMove = m;
    if (m.block === 'command_grab' && m.grabRange > cgrabRange) cgrabRange = m.grabRange;
  }

  OPP = {
    moves: oppMoves,
    maxMelee,
    lowReach,
    highGroundReach,
    hasCounter,
    hasAntiAir,
    hasInvulnReversal,
    projMove,
    cgrabRange,
    fastestStartup,
  };
}

const act = (dir, buttons = []) => ({ dir, buttons });
const press = (m) => (m ? { dir: m.input.dir, buttons: m.input.buttons } : { dir: 5, buttons: [] });

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function moveElapsed(opp, move) {
  if (!move || !opp.phase) return 0;
  if (opp.phase === 'startup') return opp.phaseFrame;
  if (opp.phase === 'active') return move.startup + opp.phaseFrame;
  if (opp.phase === 'recovery') return move.startup + move.active + opp.phaseFrame;
  return 0;
}

export function decide(obs, memory, strategy, rng) {
  const self = obs.self;
  const opp = obs.opponent;
  const moves = I.self.moves;
  const d = obs.distance;
  const delay = obs.delay || 10;

  if (!memory.inited || memory.round !== obs.round) {
    memory.inited = true;
    memory.round = obs.round;
    memory.dashStep = 0;
    memory.dashDir = 0;
    memory.dashCd = 0;
    memory.throwCd = 0;
    memory.attackStartFrame = -1;
    memory.attackStartOppHp = opp.hp;
    memory.attackConfirmed = false;
    memory.lastSelfMove = null;
    memory.postBlockFrames = 0;
    memory.justBlockedProj = 0;
    memory.noSpamTimer = 0;
  }

  if (memory.dashCd > 0) memory.dashCd--;
  if (memory.throwCd > 0) memory.throwCd--;
  if (memory.noSpamTimer > 0) memory.noSpamTimer--;
  if (memory.justBlockedProj > 0) memory.justBlockedProj--;

  if (self.mode === 'block_stand' || self.mode === 'block_crouch' || self.mode === 'block') {
    memory.postBlockFrames = 14;
  } else if (memory.postBlockFrames > 0) {
    memory.postBlockFrames--;
  }

  const vxClamped = clamp(opp.vx, -40, 40);
  const oppXEst = clamp(opp.x + vxClamped * Math.min(delay, 5), -4700, 4700);
  const dEst = Math.max(450, Math.abs(self.x - oppXEst));
  const dClose = Math.max(dEst, d - 80);
  const oppVelToward = opp.x < self.x ? opp.vx : -opp.vx;

  let incomingProj = null;
  let projHitFrames = 999;
  for (let i = 0; i < obs.projectiles.length; i++) {
    const p = obs.projectiles[i];
    if (p.mine) continue;
    const pxNow = p.x + p.vx * delay;
    const relX = self.x - pxNow;
    if ((p.vx > 0 && relX > -160) || (p.vx < 0 && relX < 160)) {
      const distP = Math.max(0, Math.abs(relX) - (p.r + 310));
      const t = Math.abs(p.vx) > 0 ? distP / Math.abs(p.vx) : 999;
      if (t < projHitFrames) {
        projHitFrames = t;
        incomingProj = { pxNow, vx: p.vx, r: p.r, t };
      }
    }
  }

  const m5L = moves['5L'];
  const m2L = moves['2L'];
  const m5H = moves['5H'];
  const mjH = moves['j.H'];
  const m5SP = moves['5SP'];
  const m6SP = moves['6SP'];
  const m2SP = moves['2SP'];
  const mSuper = moves['super'];

  const hasSuper = self.meter >= 1000 && !!mSuper;

  let blockDir = 1;
  if (opp.air) {
    blockDir = 4;
  } else if (opp.move && OPP.moves[opp.move] && OPP.moves[opp.move].guard === 'high') {
    blockDir = 4;
  } else if (OPP.highGroundReach > 0 && OPP.lowReach === 0 && d <= OPP.highGroundReach + 120) {
    blockDir = 4;
  }

  // ── 1. 空中攻击控制 ──────────────────────────────────────────
  if (self.air) {
    memory.dashStep = 0;
    if (mjH && !self.move && d <= 1050 && self.vy < 40 && self.y <= 1020) {
      return press(mjH);
    }
    return act(4);
  }

  // ── 2. 招式取消与命中确认 ────────────────────────────────────
  if (self.mode === 'attack' || (self.move && self.move !== 'throw')) {
    memory.dashStep = 0;
    if (memory.attackStartFrame < 0 || memory.lastSelfMove !== self.move) {
      memory.attackStartFrame = obs.frame;
      memory.attackStartOppHp = opp.hp;
      memory.attackConfirmed = false;
    }
    memory.lastSelfMove = self.move;

    if (
      opp.hp < memory.attackStartOppHp ||
      opp.combo > 0 ||
      opp.mode === 'hitstun' ||
      opp.mode === 'knockdown'
    ) {
      memory.attackConfirmed = true;
    }

    const cur = moves[self.move];
    if (cur && cur.cancel && cur.cancel.length > 0 && (self.phase === 'active' || self.phase === 'recovery')) {
      const canSpecial = cur.cancel.includes('special');
      const canSuper = cur.cancel.includes('super');

      if (memory.attackConfirmed) {
        if (canSuper && hasSuper && dEst <= 1650 && opp.hp > 65) {
          return press(mSuper);
        }
        if (canSpecial && m6SP && dEst <= 1350) {
          return press(m6SP);
        }
        if (canSuper && hasSuper && dEst <= 1650) {
          return press(mSuper);
        }
      }

      if (self.move === '5H' && self.phase === 'recovery' && self.phaseFrame <= 4) {
        if (canSpecial && m5SP && !incomingProj && d >= 950 && opp.mode !== 'attack' && rng.chance(0.25)) {
          return press(m5SP);
        }
      }
    }

    return act(blockDir);
  }
  memory.attackStartFrame = -1;
  memory.lastSelfMove = null;

  // ── 3. 进行中的冲刺指令序列 ──────────────────────────────────
  if (memory.dashStep === 1) {
    if (incomingProj && incomingProj.t <= 8) {
      memory.dashStep = 0;
      return act(OPP.projMove && OPP.projMove.guard === 'high' ? 4 : 1);
    }
    memory.dashStep = 2;
    return act(5);
  }
  if (memory.dashStep === 2) {
    if (incomingProj && incomingProj.t <= 8) {
      memory.dashStep = 0;
      return act(OPP.projMove && OPP.projMove.guard === 'high' ? 4 : 1);
    }
    memory.dashStep = 0;
    memory.dashCd = 18;
    return act(memory.dashDir);
  }

  // ── 4. 不可行动状态：保持防御方向 ───────────────────────────
  if (self.mode === 'hitstun' || self.mode === 'knockdown' || self.mode === 'wakeup' || self.mode === 'thrown') {
    return act(blockDir);
  }

  // ── 5. 精准对空（防跳入，只在对手上升/顶点且不后撤时出手） ────
  if (opp.air) {
    if (m2SP && d <= 980 && opp.y > 180 && opp.vy > -60 && oppVelToward >= -10) {
      return press(m2SP);
    }
    if (d <= 1700) {
      return act(4);
    }
  }

  // ── 6. 精确延迟补偿确反（Punish） & 当身反制 ──────────────────
  if (opp.move && OPP.moves[opp.move]) {
    const om = OPP.moves[opp.move];
    const elapsed = moveElapsed(opp, om);
    const totalNow = elapsed + delay;
    const remFrames = om.total - totalNow;

    if (om.block === 'counter' && om.counterWindow) {
      const cwEnd = om.counterWindow[1];
      if (totalNow <= cwEnd + 2) {
        if (dClose <= 840 && memory.throwCd === 0 && remFrames >= 12) {
          memory.throwCd = 20;
          return act(5, ['G']);
        }
        return act(blockDir);
      }
    }

    if (opp.phase === 'recovery' || totalNow > om.startup + om.active) {
      if (remFrames >= 23 && hasSuper && d <= 1550) {
        return press(mSuper);
      }
      if (remFrames >= 18 && m6SP && d <= 1480 && d >= 780 && !incomingProj) {
        return press(m6SP);
      }
      if (remFrames >= 18 && m5H && d <= 1160) {
        return press(m5H);
      }
      if (remFrames >= 11 && m5L && d <= 830) {
        return press(m5L);
      }
      if (remFrames >= 7 && dClose <= 840 && memory.throwCd === 0 && !opp.air) {
        memory.throwCd = 20;
        return act(5, ['G']);
      }
    }

    if (om.block === 'projectile' && opp.phase === 'startup' && opp.phaseFrame <= 4 && remFrames >= 23) {
      if (hasSuper && d <= 1500) {
        return press(mSuper);
      }
    }
  }

  // ── 7. 敌方飞行道具应对 ──────────────────────────────────────
  if (incomingProj) {
    if (incomingProj.t <= 7) {
      memory.justBlockedProj = 14;
      return act(OPP.projMove && OPP.projMove.guard === 'high' ? 4 : 1);
    }
    if (incomingProj.t <= 22) {
      return act(6);
    }
  }

  if (memory.justBlockedProj > 0 && !incomingProj && d >= 1350 && memory.dashCd === 0 && obs.wallFront > 500) {
    memory.justBlockedProj = 0;
    memory.dashStep = 1;
    memory.dashDir = 6;
    return act(6);
  }

  // ── 8. 起身压制（Oki）与受压反制 ──────────────────────────────
  if (opp.mode === 'knockdown' || opp.mode === 'wakeup') {
    if (d > 900) {
      if (d > 1650 && memory.dashCd === 0 && obs.wallFront > 450) {
        memory.dashStep = 1;
        memory.dashDir = 6;
        return act(6);
      }
      return act(6);
    }
    if (OPP.hasInvulnReversal && rng.chance(0.55)) {
      return act(blockDir);
    }
    if (opp.mode === 'wakeup' && opp.phaseFrame >= 15) {
      const r = rng.next();
      if (r < 0.42 && m2L) return press(m2L);
      if (r < 0.78 && m5L) return press(m5L);
      if (memory.throwCd === 0 && dClose <= 840) {
        memory.throwCd = 20;
        return act(5, ['G']);
      }
    }
    return act(blockDir);
  }

  if (memory.postBlockFrames >= 10 && d <= 860) {
    if (opp.mode === 'attack' && opp.phase === 'startup' && m2SP && self.hp > 260 && rng.chance(0.10)) {
      return press(m2SP);
    }
    if ((opp.mode === 'idle' || opp.mode === 'walk_f') && dClose <= 830 && rng.chance(0.42)) {
      return press(m5L);
    }
  }

  // ── 9. 近身攻防与择（dEst <= 860） ────────────────────────────
  if (OPP.cgrabRange > 0 && d <= OPP.cgrabRange + 150 && opp.mode !== 'hitstun') {
    const r = rng.next();
    if (r < 0.48 && m5L) return press(m5L);
    if (r < 0.72 && m2L) return press(m2L);
    if (r < 0.85) return act(7);
    return act(blockDir);
  }

  if (dEst <= 860) {
    if (opp.mode === 'attack' && opp.phase !== 'recovery') {
      if (rng.chance(0.75)) return act(blockDir);
      if (m5L && rng.chance(0.60)) return press(m5L);
    }

    const r = rng.next();
    if (r < 0.34 && m2L) return press(m2L);
    if (r < 0.68 && m5L) return press(m5L);
    if (r < 0.84 && !opp.air && dClose <= 840 && memory.throwCd === 0 && opp.mode !== 'dash_b') {
      memory.throwCd = 20;
      return act(5, ['G']);
    }
    return act(blockDir);
  }

  // ── 10. 中距离立回（860 < dEst <= 1550） ───────────────────────
  if (dEst <= 1550) {
    if (opp.mode === 'attack' && opp.phase !== 'recovery' && rng.chance(0.55)) {
      return act(blockDir);
    }
    if (m6SP && opp.mode === 'dash_f' && d >= 900 && d <= 1450 && !incomingProj && !OPP.hasCounter) {
      return press(m6SP);
    }
    const r = rng.next();
    if (m5H && d <= 1160 && r < 0.48) return press(m5H);
    if (r < 0.86) return act(6);
    return act(blockDir);
  }

  // ── 11. 中远与远距离（dEst > 1550）：稳健控波 + 前冲贴身 ────────
  const lifeLead = self.hp - opp.hp;
  const lowTime = obs.timeLeft < 720;

  if (lifeLead > 140 && lowTime) {
    if (m5SP && memory.noSpamTimer === 0 && !opp.air && !incomingProj && rng.chance(0.45)) {
      memory.noSpamTimer = 28;
      return press(m5SP);
    }
    return act(blockDir);
  }

  if (m5SP && memory.noSpamTimer === 0 && !opp.air && !incomingProj && d >= 1850 && opp.mode !== 'attack' && rng.chance(d > 2200 ? 0.40 : 0.28)) {
    memory.noSpamTimer = 28;
    return press(m5SP);
  }

  if (memory.dashCd === 0 && d >= 1550 && !incomingProj && obs.wallFront > 550 && rng.chance(0.48)) {
    memory.dashStep = 1;
    memory.dashDir = 6;
    return act(6);
  }

  return act(6);
}
