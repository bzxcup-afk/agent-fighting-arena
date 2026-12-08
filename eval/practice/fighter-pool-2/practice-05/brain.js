// 雷牙 Raiga 的战斗 AI v4.3
// 思路：对手观测延迟 10 帧 -> 用帧数据推算对手"现在"的状态；反应式格挡 + 惩罚收招 / 挥空的投技 + 命中确认连段 + 对空 + 间距压制。
// 连段：2L -> 5L -> 5H（命中硬直长，直接接）-> 取消 6SP / 超必杀。
// 近距离对手出慢招（前摇 >= 18）：5 帧的投技能在对方生效前抓走他（对指令投、慢重拳都有效）。
// 对手有当身技：近身几乎只用投技（当身挡不住投），打击技只用来惩罚他挥空后的收招。
// 飞行道具快到时先格挡（优先于惩罚），否则会一边惩罚一边挨火球。
// 自适应：近身选项（投 / 5L / 2L / 5H）按在线收益估计调整权重（收益 = 能量增量 - 1.5 倍承伤），遇到会拆投 / 当身 / 死守的对手自动换打法。
let ME, OP, DELAY, HAS_COUNTER = false, PROJ_GUARD = 'mid';
const ACT = new Set(['stand', 'walk_f', 'walk_b', 'crouch']);
const NEUTRAL = { dir: 5, buttons: [] };
const BACK = { dir: 4, buttons: [] };
const CROUCH_BACK = { dir: 1, buttons: [] };
const FWD = { dir: 6, buttons: [] };
const THROW = { dir: 5, buttons: ['G'] };
const press = slot => ({ dir: ME[slot].input.dir, buttons: ME[slot].input.buttons.slice() });
const PRIOR = { T: 60, L: 40, D: 28, H: 50 };   // 各选项的期望收益先验
const SLOT = { L: '5L', D: '2L', H: '5H' };

export function init(info) {
  ME = info.self.moves; OP = info.opponent.moves; DELAY = info.delay || 10;
  HAS_COUNTER = Object.keys(OP).some(k => OP[k].block === 'counter');
  const pm = Object.keys(OP).map(k => OP[k]).find(m => m.projectile);
  PROJ_GUARD = pm ? pm.guard : 'mid';
}

// 对手"现在"处在其招式的第几帧（已补偿观测延迟）
function oppMoveNow(op) {
  if (op.mode !== 'attack' || !op.move || !OP[op.move]) return null;
  const m = OP[op.move];
  const base = op.phase === 'startup' ? 0 : op.phase === 'active' ? m.startup : m.startup + m.active;
  const n = base + op.phaseFrame + DELAY;
  return { m, n, left: m.total - n, toActive: m.startup + 1 - n, activeLeft: m.startup + m.active - n };
}

// ---- 选项收益统计 ----
function track(obs, mem, me) {
  if (!mem.st) mem.st = { T: { n: 0, sum: 0 }, L: { n: 0, sum: 0 }, D: { n: 0, sum: 0 }, H: { n: 0, sum: 0 } };
  const dm = me.meter - (mem.pm === undefined ? me.meter : mem.pm); mem.pm = me.meter;
  const dh = (mem.ph === undefined ? me.hp : mem.ph) - me.hp; mem.ph = me.hp;
  const busy = !ACT.has(me.mode);
  const ep = mem.ep;
  if (ep) {
    if (dm > 0) ep.gain += dm;
    if (dh > 0) ep.taken += dh;
    if (busy) ep.lastBusy = obs.frame;
    if ((!busy && obs.frame - ep.lastBusy >= 22) || obs.frame - ep.t0 > 220) {
      const s = mem.st[ep.opt];
      s.n++; s.sum += ep.gain - 1.5 * ep.taken;
      mem.ep = null;
    }
  } else if (mem.pend && busy && obs.frame - mem.pend.f <= 4) {
    mem.ep = { opt: mem.pend.opt, t0: obs.frame, gain: 0, taken: 0, lastBusy: obs.frame };
    mem.pend = null;
  }
  if (mem.pend && obs.frame - mem.pend.f > 4) mem.pend = null;
}
const val = (mem, k) => (mem.st[k].sum + PRIOR[k] * 3) / (mem.st[k].n + 3);
// base: { T, L, D, H } 的基础概率；返回按收益调整后的权重（总和保持不变）
function adjust(mem, base) {
  const ks = Object.keys(base);
  const vs = ks.map(k => val(mem, k));
  const mean = vs.reduce((a, b) => a + b, 0) / vs.length;
  const w = {}; let tot = 0, tb = 0;
  ks.forEach((k, i) => { w[k] = base[k] * Math.min(2.2, Math.max(0.45, Math.exp((vs[i] - mean) / 70))); tot += w[k]; tb += base[k]; });
  ks.forEach(k => { w[k] *= tb / tot; });
  return w;
}
function pick(w, r) {
  let acc = 0;
  for (const k of Object.keys(w)) { acc += w[k]; if (r < acc) return k; }
  return null;
}

export function decide(obs, mem, strat, rng) {
  try { return think(obs, mem, rng); } catch (e) { return NEUTRAL; }
}

function think(obs, mem, rng) {
  const me = obs.self, op = obs.opponent, f = me.facing;
  if (mem.round !== obs.round) { mem.round = obs.round; mem.seq = []; mem.curMove = null; mem.ep = null; mem.pend = null; }
  track(obs, mem, me);
  if (mem.seq && mem.seq.length) {
    const nx = mem.seq.shift();
    if (me.mode === 'stand' || me.mode === 'walk_f' || me.mode === 'walk_b') return nx;
    mem.seq = [];
  }

  // 命中 / 被防检测：自己的能量不延迟
  if (me.move !== mem.curMove) { mem.curMove = me.move; mem.mStart = me.meter; }
  const gained = me.meter - (mem.mStart || 0);

  const moving = op.mode === 'walk_f' || op.mode === 'walk_b' || op.mode === 'dash_f' || op.mode === 'dash_b' || op.mode === 'air' || op.mode === 'prejump' || op.mode === 'launched';
  const opX = op.x + (moving ? op.vx * DELAY : 0);
  const dx = (opX - me.x) * f;
  const dist = Math.abs(dx);
  const opAct = ACT.has(op.mode);
  const lead = me.hp - op.hp;
  const late = obs.timeLeft < 1500;
  const stall = lead > 0 && late;
  const chase = lead < 0 && late;
  const hasSuper = me.meter >= 1000 && !!ME.super;
  const om = oppMoveNow(op);
  const reachOf = (slot, slack = 0) => ME[slot] ? ME[slot].reach + 280 - slack : -1;
  const canHit = (slot, slack = 0) => !!ME[slot] && dist <= reachOf(slot, slack);
  const lowHp = me.hp < 300;

  // ---------- 自己正在出招：命中确认连段 ----------
  if (me.mode === 'attack') {
    const s = me.move;
    const hit = ME[s] && gained >= ME[s].damage * 0.75;
    const win = me.phase === 'active' || me.phase === 'recovery';
    if (hit && win) {
      if (s === '5H') {
        if (hasSuper) return press('super');
        if (ME['6SP']) return press('6SP');
      } else if (s === '5L') {
        return press('5H');                       // 命中硬直 36：收招后直接接 5H
      } else if (s === '2L') {
        return press('5L');
      }
    }
    return NEUTRAL;
  }
  if (!ACT.has(me.mode)) {
    if (me.mode === 'blockstun') return { dir: om && om.m.guard === 'low' ? 1 : 4, buttons: [] };
    return BACK;
  }

  // ---------- 对手飞行道具：9 帧内到达就先格挡 ----------
  let projThreat = false;
  for (const p of obs.projectiles) {
    if (p.mine) continue;
    const px = p.x + p.vx * DELAY;
    const rel = (px - me.x) * f;
    const closing = -p.vx * f;
    if (closing > 0 && rel > -200 && rel - p.r - 300 < closing * 9) projThreat = true;
  }

  // ---------- 对空 ----------
  if (op.air && ME['2SP']) {
    const t = DELAY + 12;
    const fx = (op.x + op.vx * t - me.x) * f;
    if (Math.abs(fx) < 650 && op.y < 1600 && (op.phaseFrame + DELAY) < 34 && rng.chance(0.85)) return press('2SP');
  }
  if (projThreat) return PROJ_GUARD === 'low' ? CROUCH_BACK : BACK;

  // ---------- 对手挥空的投技：5 帧前摇 + 20 帧收招，看到时已过 10 帧，投回去 ----------
  if ((op.mode === 'throw' && op.phaseFrame <= 8) || (op.mode === 'recover' && op.phaseFrame <= 3)) {
    if (dist <= 850) return THROW;
  }

  // ---------- 反应式格挡 / 惩罚 ----------
  let counterDanger = false;
  if (om) {
    const m = om.m;
    if (m.counterWindow && om.n <= m.counterWindow[1] + 4) counterDanger = true;
    // 近距离对手出慢招：前摇还剩 >= 8 帧，我的 5 帧投技先到，直接抓走他（无敌帧招式除外）
    if (!counterDanger && m.block !== 'counter' && om.toActive >= 8 && dist <= 800 && !(m.invuln && om.n <= m.invuln.frames + 2) && !m.projectile) return THROW;
    const reachNeed = m.reach + (m.travel || 0) + 300;
    const arrives = om.toActive <= 9 && om.activeLeft >= 0 && m.block !== 'counter';
    if (arrives && dist <= reachNeed + 100) {
      if (hasSuper && om.toActive <= 6 && m.damage >= 90 && rng.chance(lowHp ? 0.7 : 0.3)) return press('super');
      return { dir: m.guard === 'low' ? 1 : 4, buttons: [] };
    }
    const inRecovery = om.n > m.startup + m.active && om.left > 0;
    if (inRecovery) {
      const left = om.left;
      if (dist <= 800 && left >= 7) return THROW;
      if (hasSuper && left >= 27 && dist < 1500) return press('super');
      if (left >= 18 && canHit('5H', 40)) return press('5H');
      if (left >= 21 && ME['6SP'] && dist < 2200 && dist > 700) return press('6SP');
      if (left >= 12 && canHit('5L', 40)) return press('5L');
      if (left >= 14 && canHit('2L', 40)) return press('2L');
    }
  }
  if (counterDanger) {
    if (dist <= 800) return THROW;
    return dist < 1200 ? BACK : NEUTRAL;
  }
  if (op.air && dist < 900) return BACK;   // 空中攻击只能站防

  // ---------- 对手倒地 / 被打 ----------
  if (op.mode === 'knockdown' || op.mode === 'launched' || op.mode === 'thrown') {
    if (dist > 1000) return FWD;
    return NEUTRAL;
  }
  if (op.mode === 'hitstun' || op.mode === 'blockstun') {
    if (canHit('5L', 80) && rng.chance(0.35)) return press('5L');
    if (dist < 800 && rng.chance(0.3)) return THROW;
  }

  // ---------- 中立 / 压制 ----------
  if (dist > 2300) { mem.seq = [{ dir: 5, buttons: [] }, FWD, FWD, FWD]; return FWD; }
  if (dist > 1250) {
    if (stall && dist < 1700) return NEUTRAL;
    if (ME['6SP'] && dist < 2300 && opAct && rng.chance(chase ? 0.012 : 0.004)) return press('6SP');
    return FWD;
  }
  if (stall && dist > 800) return dist < 1250 ? BACK : NEUTRAL;
  const r = rng.next();
  if (dist <= 800) {
    // 近身：投 / 刺拳 / 下段 / 重拳，按在线收益调权重
    const w = adjust(mem, HAS_COUNTER ? { T: 0.64, L: 0.05, D: 0.03, H: 0.03 } : { T: 0.30, L: 0.22, D: 0.12, H: 0.12 });
    const k = pick(w, r);
    if (k) {
      mem.pend = { opt: k, f: obs.frame };
      return k === 'T' ? THROW : press(SLOT[k]);
    }
    return r < 0.92 ? BACK : NEUTRAL;
  }
  // 中距离：5L / 5H / 2L 能打到就打（对手有当身技时几乎不戳）
  const sc = HAS_COUNTER ? 0.25 : 1;
  const w2 = adjust(mem, { L: 0.28 * sc, H: 0.18 * sc, D: 0.14 * sc });
  let acc = 0;
  for (const k of ['L', 'H', 'D']) {
    acc += w2[k];
    if (r < acc) {
      if (canHit(SLOT[k], 30)) { mem.pend = { opt: k, f: obs.frame }; return press(SLOT[k]); }
      break;
    }
  }
  if (r < 0.82) return FWD;
  return NEUTRAL;
}
