// 玄霜 · 断浪 战斗 AI v4：v2 的强进攻 + 略宽的防波窗口 + 少量修正。
// 5SP 改为三段下段波后是主火力（站防挡不住、单发约 150 伤），故适度多发；
// 对手站姿用下段/快拳/突进破防，满能量用无敌超必穿波反打。
let I = null;

export function init(info) {
  I = info;
  I.oppProjJump = false;
  I.oppProjHigh = false;
  var om = info.opponent.moves;
  for (var k in om) {
    var mv = om[k];
    if (mv && mv.projectile) {
      if (mv.projectile.evade && mv.projectile.evade.jump) I.oppProjJump = true;
      if (mv.guard === 'high') I.oppProjHigh = true;
    }
  }
}

function press(m, defDir) {
  if (!m) return { dir: defDir || 5, buttons: [] };
  var inp = m.input || { dir: defDir || 5, buttons: ['L'] };
  return { dir: inp.dir, buttons: (inp.buttons || []).slice() };
}

function guardDir(o, OM) {
  if (o && o.air) return 4;
  var mv = (o && o.move && OM[o.move]) ? OM[o.move] : null;
  if (mv && mv.guard === 'high') return 4;
  return 1; // 蹲防：挡中段 + 下段
}

function projBlockDir() { return I.oppProjHigh ? 4 : 1; }

function hasMine(obs) {
  var ps = obs.projectiles;
  for (var i = 0; i < ps.length; i++) if (ps[i].mine) return true;
  return false;
}

function enemyProj(obs) {
  var ps = obs.projectiles;
  for (var i = 0; i < ps.length; i++) if (!ps[i].mine) return ps[i];
  return null;
}

export function decide(obs, memory, strategy, rng) {
  var s = obs.self, o = obs.opponent;
  var M = I.self.moves, OM = I.opponent.moves;
  var d = obs.distance;
  var meter = s.meter;

  var m5L = M['5L'], m5H = M['5H'], m2L = M['2L'], mjH = M['j.H'];
  var m5SP = M['5SP'], m6SP = M['6SP'], m2SP = M['2SP'], mSuper = M['super'];

  var r5H = m5H ? m5H.reach : 1400;
  var r5L = m5L ? m5L.reach : 800;
  var r6SP = m6SP ? (m6SP.reach + (m6SP.travel || 0)) : 2600;
  var eProj = enemyProj(obs);

  if (!memory.init) { memory.init = true; memory.airAtk = false; }

  var free = (s.phase === null || s.phase === undefined) && (s.left === 0);

  // ---- 空中 ----
  if (s.air) {
    if (!memory.airAtk && mjH && d < (mjH.reach + 350)) { memory.airAtk = true; return press(mjH, 5); }
    return { dir: 9, buttons: [] };
  }
  memory.airAtk = false;

  // ---- 被控/锁定 ----
  if (!free) {
    if (s.phase !== null && s.phase !== undefined) return { dir: 5, buttons: [] };
    if (s.mode === 'knockdown' || s.knockdown) {
      if (s.left <= 2 && s.knockdown === 'soft' && rng.chance(0.5)) return { dir: 4, buttons: ['L'] };
      return { dir: 4, buttons: [] };
    }
    if (s.pushblock && meter >= 250 && d < 950 && rng.chance(0.4)) return { dir: 4, buttons: ['L', 'H'] };
    return { dir: guardDir(o, OM), buttons: [] };
  }

  // ---- 自由、在地 ----
  var oAttacking = (o.phase === 'startup' || o.phase === 'active');
  var oRecovering = (o.phase === 'recovery');
  var oMove = (o.move && OM[o.move]) ? OM[o.move] : null;
  var oReach = oMove ? (oMove.reach + (oMove.travel || 0)) : 900;
  var oThreat = oAttacking && (d <= oReach + 260);

  var turtling = (obs.timeLeft < 480 && s.hp > o.hp + 120);

  // 1) 满能量：无敌突进超必杀——穿波、反打、破防
  if (mSuper && meter >= 1000) {
    var danger = (oThreat && d < 1300) || (eProj && Math.abs(eProj.x - s.x) < 1800);
    if (rng.chance(0.6)) {
      if (danger) return press(mSuper, 5);
      if (d > 900 && d < 3200 && rng.chance(0.45)) return press(mSuper, 5);
    }
  }

  // 2) 对空（克制误触发）；否则站防挡空中上段
  if (o.air && m2SP && d < 1100 && rng.chance(0.4)) return press(m2SP);
  if (o.air && d < 1400) return { dir: 4, buttons: [] };

  // 3) 挥空反击
  if (oRecovering) {
    if (m5H && d <= r5H) return press(m5H);
    if (m6SP && d <= r6SP) return press(m6SP);
  }

  // 4) 对手倒地：压起身
  if ((o.mode === 'knockdown' || o.knockdown) && m5SP && !hasMine(obs) && d < 2400 && rng.chance(0.5)) return press(m5SP);

  // 5) 防御：来袭飞行道具 / 近身攻击（延迟快照下略放宽防波窗口）
  if (eProj && Math.abs(eProj.x - s.x) < 2400) return { dir: projBlockDir(), buttons: [] };
  if (oThreat) return { dir: guardDir(o, OM), buttons: [] };

  // 6) 中立
  var pokeMax = r5H + 60;
  var closeMax = Math.max(r5L + 40, 850);

  if (turtling) {
    if (m5SP && !hasMine(obs) && rng.chance(0.4)) return press(m5SP);
    return { dir: 4, buttons: [] };
  }

  if (d > pokeMax) {
    if (I.oppProjJump && d > 1500 && rng.chance(0.08)) return { dir: 9, buttons: [] };
    if (m6SP && d < r6SP + 300 && rng.chance(0.28)) return press(m6SP);
    if (m5SP && !hasMine(obs) && !o.crouching && rng.chance(0.22)) return press(m5SP);
    return { dir: 6, buttons: [] };
  }

  if (d > closeMax) {
    if (m5H && rng.chance(0.16)) return press(m5H);
    if (m6SP && rng.chance(0.22)) return press(m6SP);
    if (m5SP && !hasMine(obs) && !o.crouching && rng.chance(0.12)) return press(m5SP);
    return { dir: 6, buttons: [] };
  }

  // 近身：下段破站防 + 快拳 + 突进 + 贴身投（收紧距离减少挥空）
  var r = rng.next();
  if (r < 0.42 && m2L) return press(m2L);
  if (r < 0.62 && m5L) return press(m5L);
  if (r < 0.82 && m6SP) return press(m6SP);
  if (d < 620 && !o.air && !(o.left > 0)) return { dir: 5, buttons: ['G'] };
  if (m5H) return press(m5H);
  return { dir: 6, buttons: [] };
}
