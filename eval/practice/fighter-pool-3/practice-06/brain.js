// 铁潮 Iron Tide 的战斗 AI。
// 观测：self 是当前帧；opponent / projectiles 是 D 帧前的快照，所以对手的位置和招式进度都按 D 帧外推。
// 思路：① 自己出招中只管取消：命中才取消，被防不取消。命中靠能量增量判断（命中 = 伤害，被防 = 伤害/2）；
//    能量满了看不出增量时，改看打击停顿（命中冻结 8 帧、被防 6 帧：自己的阶段帧号连续 7 帧不动就是打中了）；
// ② 先防守：对空；飞行道具按高度处理（高的蹲下躲、能对消才推浪、模拟跳跃轨迹找安全跳、否则防），
//    对手刚出手、道具还在观测盲区里时按招式表估算它的位置；对手的招式按段位和判定高度选立防 / 蹲防 / 蹲躲；
// ③ 惩罚对手的收招和防住后的硬直差；④ 中距离用 5H 卡位，远距离冲刺逼近；
// ⑤ 贴身用投 / 刺拳 / 下段三择，倒地起身压投；投老被拆就自动少投、多打。
// mode 取值（实测）：stand walk_f walk_b crouch prejump air landing attack dash_f dash_b hitstun block* throw thrown recover knockdown ko win

let I = null, ME = {}, OP = {};
let OPP_PROJ = null;
const CROUCH_H = 1100;     // 蹲姿受击框高
const MY_PROJ_Y = 1050;    // 我方潮浪的大致高度
const THROW_DMG = 120;

function reachOf(m) {
  if (!m) return 0;
  return Math.max(m.reach || 0, m.grabRange || 0) + (m.travel || 0);
}

export function init(info) {
  I = info;
  ME = (info.self && info.self.moves) || {};
  OP = (info.opponent && info.opponent.moves) || {};
  for (const k in OP) {
    const m = OP[k];
    if (m && m.block === 'projectile' && (!OPP_PROJ || m.total < OPP_PROJ.total)) OPP_PROJ = m;
  }
}

const N = { dir: 5, buttons: [] };
function press(slot) {
  const m = ME[slot];
  if (!m) return N;
  return { dir: m.input.dir, buttons: m.input.buttons.slice() };
}
function hold(dir) { return { dir, buttons: [] }; }
const THROW = { dir: 5, buttons: ['G'] };

function has(mode, s) { return typeof mode === 'string' && mode.indexOf(s) >= 0; }
function inHitstun(f) { return f.mode === 'hitstun'; }
function inBlockstun(f) { return has(f.mode, 'block'); }
function isDown(f) { return f.mode === 'knockdown' || f.mode === 'recover' || has(f.mode, 'wake'); }
function isThrown(f) { return f.mode === 'thrown'; }

// 对手招式（延迟观测）外推到当前帧
function oppMoveNow(op, D) {
  if (!op.move || op.move === 'throw') return null;
  const m = OP[op.move];
  if (!m) return null;
  let el;
  if (op.phase === 'startup') el = op.phaseFrame;
  else if (op.phase === 'active') el = m.startup + op.phaseFrame;
  else el = m.startup + m.active + op.phaseFrame;
  el += D;
  return { m, slot: op.move, el, toActive: m.startup + 1 - el, left: m.total - el };
}

// 判定整体高于蹲姿受击框：蹲下就躲过
function duckable(m) { return !!(m && m.reachY && m.reachY[0] > CROUCH_H + 20); }
function defendDir(m) {
  if (!m) return 1;
  if (duckable(m)) return 1;
  return m.guard === 'high' ? 4 : 1;
}

// 跳跃轨迹：起跳 4 帧 + 滞空 40 帧，高 1400：vy0 = 140，g = 7
function predictY(y, vy, t) { return y + vy * t - 3.5 * t * t; }
function jumpY(k) { const a = k - 4; return a <= 0 ? 0 : 140 * a - 3.5 * a * a; }

// 现在往前跳，会不会被这颗飞行道具打到（逐帧模拟双方位置）
function jumpClears(me, fwd, p, pxNow) {
  for (let k = 1; k <= 44; k++) {
    const x = me.x + (k > 4 ? fwd * 50 * (k - 4) : 0);
    const y = jumpY(k);
    const px = pxNow + p.vx * k;
    const h = k > 4 ? 1400 : 1700;
    if (Math.abs(px - x) < 300 + p.r + 20 && p.y + p.r + 20 > y && p.y - p.r < y + h) return false;
    if ((px - x) * p.vx > 0 && Math.abs(px - x) > 300 + p.r + 40) return true; // 已经飞到身后
  }
  return true;
}

export function decide(obs, mem, strategy, rng) {
  const me = obs.self, op = obs.opponent;
  const D = obs.delay || 10;
  if (mem.t === undefined) {
    mem.t = 0; mem.prevMeter = me.meter; mem.confirm = -99; mem.confirmMove = null; mem.lastOppSlot = null; mem.lastOppSlotT = -99;
    mem.wasBlockstun = false; mem.downSeen = -99; mem.dash = 0;
    mem.prevMode = me.mode; mem.thTry = 0; mem.thHit = 0; mem.thGot = false; mem.thCount = false;
    mem.pfKey = ''; mem.frozen = 0;
  }
  mem.t++;

  // 命中确认 ①：能量增量 ≈ 伤害（命中）或 ≈ 伤害/2（被防）
  const dMeter = me.meter - mem.prevMeter;
  const meterBefore = mem.prevMeter;
  mem.prevMeter = me.meter;
  if (me.move && ME[me.move] && dMeter > 0) {
    const dmg = ME[me.move].damage;
    if (dMeter >= dmg * 0.75) { mem.confirm = mem.t; mem.confirmMove = me.move; }
  }
  // 命中确认 ②：打击停顿。阶段帧号连续不动 ≥ 7 帧 → 命中（被防只停 6 帧）
  const pfKey = me.move ? me.move + '/' + me.phase + '/' + me.phaseFrame : '';
  if (pfKey && pfKey === mem.pfKey) mem.frozen++; else mem.frozen = 0;
  mem.pfKey = pfKey;
  if (me.move && mem.frozen >= 7 && me.meter >= 1000 - 60) { mem.confirm = mem.t; mem.confirmMove = me.move; }

  // 投技成功率：进入 throw 状态算一次尝试，期间能量涨了投技伤害就算投中（能量快满时看不出来，不计）
  if (me.mode === 'throw' && mem.prevMode !== 'throw') {
    mem.thCount = meterBefore < 1000 - THROW_DMG;
    if (mem.thCount) mem.thTry++;
    mem.thGot = false;
  }
  if (me.mode === 'throw' && mem.thCount && !mem.thGot && dMeter >= THROW_DMG * 0.75) { mem.thHit++; mem.thGot = true; }
  mem.prevMode = me.mode;
  const throwBad = mem.thTry >= 3 && mem.thHit < mem.thTry * 0.34;
  const pThrow = throwBad ? 0.06 : 0.32;

  const dx = op.x - me.x;
  const dist = Math.abs(dx);
  const fwd = dx >= 0 ? 1 : -1;               // 朝对手的世界方向
  const approach = -op.vx * fwd;              // >0 表示对手在靠近
  const estX = op.air ? op.x + op.vx * D : op.x + (op.move ? 0 : op.vx * D);
  const estDist = Math.max(0, Math.abs(Math.max(-5000, Math.min(5000, estX)) - me.x));
  const halfW = (op.body && op.body.hurtW ? op.body.hurtW / 2 : 300);
  const omv = oppMoveNow(op, D);
  if (op.move && op.move !== 'throw') { mem.lastOppSlot = op.move; mem.lastOppSlotT = mem.t; }

  const R5L = ME['5L'] ? ME['5L'].reach + halfW - 40 : 1100;
  const R5H = ME['5H'] ? ME['5H'].reach + halfW - 40 : 1350;
  const R6SP = ME['6SP'] ? ME['6SP'].reach + ME['6SP'].travel + halfW - 150 : 2300;
  const RTHROW = (me.body && me.body.throwRange ? me.body.throwRange : 900) - 40;
  const meterFull = me.meter >= 1000 && ME['super'];

  // ---------------------------------------------------------- ① 自己在出招：只处理取消
  if (me.move) {
    mem.dash = 0;
    if (mem.t - mem.confirm <= 10 && mem.confirmMove === me.move && (me.move === '5L' || me.move === '2L' || me.move === '5H')) {
      if (me.move === '5H' && meterFull) return press('super');
      if (ME['6SP']) return press('6SP');
    }
    return N;
  }

  // 被打 / 被投 / 倒地：只能等
  if (inHitstun(me) || isThrown(me) || isDown(me)) {
    mem.wasBlockstun = false; mem.dash = 0;
    return hold(1);
  }

  // 防住中：保持防御，记下对手招式
  if (inBlockstun(me)) {
    mem.wasBlockstun = true; mem.dash = 0;
    const lm = omv ? omv.m : (mem.lastOppSlot ? OP[mem.lastOppSlot] : null);
    return hold(op.air ? 4 : defendDir(lm));
  }

  // 冲刺输入序列：6 → 5 → 6
  if (mem.dash > 0) {
    mem.dash--;
    if (mem.dash === 1) return hold(5);
    if (mem.dash === 0) return hold(6);
  }

  // 刚从防御硬直出来：按对手被防后的帧数劣势反击
  if (mem.wasBlockstun) {
    mem.wasBlockstun = false;
    const lm = mem.lastOppSlot && mem.t - mem.lastOppSlotT < 40 ? OP[mem.lastOppSlot] : null;
    if (lm && !op.air && lm.block !== 'projectile') {
      const gap = -lm.onBlock;
      if (gap >= 17 && dist <= R5H) return press('5H');
      if (gap >= 17 && dist <= R6SP) return press('6SP');
      if (gap >= 11 && dist <= R5L) return press('5L');
      if (gap >= 6 && dist <= RTHROW && !throwBad) return THROW;
    }
  }

  if (me.air) {
    // 空中：落下且够得着就砸
    if (dist < 1100 && me.vy <= 40 && ME['j.H']) return press('j.H');
    return N;
  }

  // ---------------------------------------------------------- ② 对空
  if (op.air && ME['2SP']) {
    const t = D + (ME['2SP'].startup + 2);
    const px = op.x + op.vx * t;
    const py = predictY(op.y, op.vy, t);
    const pdx = Math.abs(px - me.x);
    if (py > 0 && py < 1600 && pdx < 750) return press('2SP');
    const ny = predictY(op.y, op.vy, D);
    if (Math.abs(op.x + op.vx * D - me.x) < 1600 && ny > 0) return hold(pdx < 1200 ? 4 : 5);
  }

  // ---------------------------------------------------------- ③ 飞行道具
  let threat = null, myProj = false;
  for (const p of obs.projectiles || []) {
    if (p.mine) { myProj = true; continue; }
    const pxNow = p.x + p.vx * D;
    const rel = pxNow - me.x;
    if (rel * p.vx >= 0 && Math.abs(rel) > 300 + p.r) continue; // 已经飞过去了
    const gap = Math.max(0, Math.abs(rel) - 300 - p.r);
    const tArrive = gap / Math.max(1, Math.abs(p.vx));
    const tClose = gap / Math.max(1, Math.abs(p.vx) + 40);   // 我往前走时的相遇时间
    if (!threat || tArrive < threat.t) threat = { t: tArrive, tc: tClose, p, pxNow };
  }
  let projSoon = 999;
  if (threat) {
    const p = threat.p;
    const high = p.y - p.r > CROUCH_H + 20;       // 蹲下就能躲
    if (high) {
      // 高飞的道具：靠近时蹲一下，其他时间照常前进
      if (threat.tc <= 8) return hold(1);
      projSoon = threat.tc;
    } else {
      const myP = ME['5SP'];
      const sameLane = Math.abs(p.y - MY_PROJ_Y) < p.r + 130;
      if (myP && !myProj && sameLane && dist > 1300) {
        const meet = (Math.abs(threat.pxNow - me.x) - 850) / Math.max(1, Math.abs(p.vx));
        if (meet >= myP.startup + 2 && rng.chance(0.7)) return press('5SP');
      }
      if (threat.t > 3 && dist > 1300 && dist < 3400 && jumpClears(me, fwd, p, threat.pxNow) && rng.chance(0.5)) return hold(9);
      if (threat.tc <= 8) {
        const g = OPP_PROJ ? OPP_PROJ.guard : 'mid';
        return hold(g === 'high' ? 4 : 1);
      }
      projSoon = threat.tc;
    }
  }

  // ---------------------------------------------------------- ④ 对手在出招
  if (omv && !op.air) {
    const theirReach = reachOf(omv.m) + 300;
    if (omv.m.block !== 'projectile' && omv.m.block !== 'buff' && omv.m.block !== 'teleport') {
      if (omv.toActive > -omv.m.active && estDist <= theirReach + 100) {
        if (omv.m.block === 'command_grab') {
          if (omv.toActive > 4) return hold(8);
          return hold(4);
        }
        return hold(defendDir(omv.m));
      }
      const left = omv.left;
      if (omv.toActive <= -omv.m.active && left > 0) {
        if (left >= 24 && meterFull && dist <= 2600) return press('super');
        if (left >= 17 && dist <= R5H) return press('5H');
        if (left >= 17 && dist <= R6SP) return press('6SP');
        if (left >= 11 && dist <= R5L) return press('5L');
        if (left >= 6 && dist <= RTHROW) return THROW;
      }
    } else if (omv.m.block === 'projectile') {
      const pm = omv.m;
      const py = pm.reachY ? (pm.reachY[0] + pm.reachY[1]) / 2 : 1000;
      const pr = pm.projectile ? pm.projectile.radius : 120;
      const pv = pm.projectile ? pm.projectile.speed : 60;
      const duck = py - pr > CROUCH_H + 20;
      if (omv.toActive > 0) {
        // 对手在放波的前摇：近了直接打断；否则准备蹲躲 / 对消 / 跳
        if (omv.toActive >= 11 && dist <= R5L) return press('5L');
        if (omv.toActive >= 17 && dist <= R5H) return press('5H');
        if (duck) return hold(1);
        if (ME['5SP'] && !myProj && dist > 1300 && Math.abs(py - MY_PROJ_Y) < pr + 130 && rng.chance(0.6)) return press('5SP');
        if (dist > 1300 && dist < 2700 && rng.chance(0.3)) return hold(9);
        return hold(defendDir(pm));
      }
      if (!threat) {
        // 道具已出手但还在观测盲区：按招式表估算它飞到哪了
        const flown = (pm.reach || 600) + (-omv.toActive + 1) * pv;
        if (flown < dist + 300 + pr) return hold(duck ? 1 : defendDir(pm));
        // 已经从身边过去了：惩罚对手的长收招
        if (omv.left >= 24 && meterFull && dist <= 2600) return press('super');
        if (omv.left >= 17 && dist <= R5H) return press('5H');
        if (omv.left >= 17 && dist <= R6SP) return press('6SP');
      }
    }
  }

  // ---------------------------------------------------------- ⑤ 对手倒地：上前压起身
  if (isDown(op)) {
    mem.downSeen = mem.t;
    if (dist > 760) return hold(6);
    return hold(1);
  }
  if (mem.t - mem.downSeen < 14 && dist <= RTHROW && !op.air) {
    const r = rng.next();
    if (r < pThrow * 1.5) return THROW;
    if (r < 0.75) return press('2L');
    return hold(1);
  }

  // ---------------------------------------------------------- ⑥ 立回
  const timeAhead = me.hp > op.hp + 80 && obs.timeLeft < 900;
  const r = rng.next();
  const ok = slot => ME[slot] && ME[slot].total <= projSoon - 2;     // 道具到达前来得及做完
  if (estDist <= RTHROW) {
    // 贴身：投 / 刺拳 / 下段 / 防（投被拆得多就把比例让给打击）
    if (inHitstun(op) || inBlockstun(op)) return hold(1);
    if (r < pThrow && projSoon > 25) return THROW;
    if (r < pThrow + 0.20 && ok('5L')) return press('5L');
    if (r < pThrow + 0.38 && ok('2L')) return press('2L');
    if (r < pThrow + 0.46 && ok('5H')) return press('5H');
    return hold(1);
  }
  if (estDist <= R5L) {
    if (r < 0.25 && ok('5L')) return press('5L');
    if (r < 0.45 && ok('2L')) return press('2L');
    if (r < 0.60) return hold(6);
    if (r < 0.68 && ok('5H')) return press('5H');
    return hold(1);
  }
  if (estDist <= R5H) {
    const pk = approach > 10 ? 0.30 : 0.10;
    if (r < pk && ok('5H')) return press('5H');
    if (r < pk + 0.35) return hold(timeAhead ? 4 : 6);
    if (r < pk + 0.40 && op.move == null && ok('6SP')) return press('6SP');
    return hold(1);
  }
  // 远距离：没有道具威胁时冲刺逼近；对手没有飞行道具时偶尔推浪
  if (timeAhead) return hold(rng.chance(0.5) ? 4 : 5);
  if (!myProj && ME['5SP'] && estDist > 2400 && !OPP_PROJ && rng.chance(0.03)) return press('5SP');
  if (estDist > 1900 && projSoon > 30 && !omv && rng.chance(0.08)) { mem.dash = 2; return hold(6); }
  return hold(6);
}
