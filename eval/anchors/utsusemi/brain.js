// 空蝉 Utsusemi 的战斗 AI
// 核心：站在对手最大攻击距离外一步（诱饵距离），后退立防诱其挥空/撞防；
// 用「预测确反」抵消 10 帧观测延迟——在对手出招/收招的窗口里按距离选
// 5SP 影袭（远距离突进） / 5H 贯手 / 5L 刺拳 / 超必杀 贴身反击。
// 对空 2SP 蝉蜕升；对飞行道具防御并在其收招时逼近；领先拖时间，落后主动压上。

let INFO = null;

function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }

// 沙箱里的 rng 不一定是函数，做兼容；否则用帧号确定性伪随机
function rnd01(frame, salt) {
  let x = (Math.imul(frame | 0, 1103515245) + Math.imul(salt | 0, 12345)) & 2147483647;
  x = (x ^ (x >>> 13)) >>> 0;
  x = Math.imul(x, 1274126177) >>> 0;
  return ((x >>> 8) % 10000) / 10000;
}
function roll(rng, frame) {
  try { if (typeof rng === 'function') return rng(); } catch (e) {}
  return rnd01(frame, 7);
}

function deepDist(o) {
  if (!o || typeof o !== 'object') return 0;
  let best = 0;
  for (const k in o) {
    const v = o[k];
    if (typeof v === 'number' && isFinite(v) && v > best) best = v;
  }
  return best;
}

function threatOf(m, isAir) {
  if (!m) return 0;
  const kind = m.block;
  if (kind === 'projectile') return 0;
  if (m.guard === 'high' && !isAir) return 0;
  let t = n(m.reach, 0);
  if (kind === 'rush') t += deepDist(m.travel) || 900;
  if (kind === 'teleport') t += deepDist(m.teleport) || 700;
  if (kind === 'command_grab' || n(m.grabRange, 0) > 0) t = Math.max(t, n(m.grabRange, 0));
  return t;
}

function buildProfile(info) {
  const moves = (info && info.opponent && info.opponent.moves) || {};
  const prof = { maxThreat: 0, maxReach: 0, hasProjectile: false, hasLow: false, bySlot: moves };
  for (const slot in moves) {
    const m = moves[slot];
    if (!m) continue;
    const t = threatOf(m, false);
    if (t > prof.maxThreat) prof.maxThreat = t;
    if (n(m.reach, 0) > prof.maxReach) prof.maxReach = n(m.reach, 0);
    if (m.block === 'projectile') prof.hasProjectile = true;
    if (m.guard === 'low') prof.hasLow = true;
  }
  if (!prof.maxThreat) prof.maxThreat = 900;
  return prof;
}

export function init(info) {
  INFO = info || {};
  try {
    const sm = (INFO.self && INFO.self.moves) || {};
    for (const slot in sm) {
      const m = sm[slot];
      m._startup = n(m.startup, 15);
      m._total = n(m.total, 40);
      m._reach = n(m.reach, 800);
      let tr = 0;
      if (m.block === 'rush') tr = deepDist(m.travel) || 1200;
      m._range = m._reach + tr;
    }
  } catch (e) {}
}

function myMove(slot) { return (INFO && INFO.self && INFO.self.moves && INFO.self.moves[slot]) || null; }

function canAct(me) {
  if (me.move !== null && me.move !== undefined) return false;
  if (me.air) return false;
  const bad = ['hitstun', 'blockstun', 'knockdown', 'wakeup', 'thrown', 'landing', 'win', 'dizzy'];
  if (me.mode && bad.indexOf(me.mode) >= 0) return false;
  return true;
}

// 把延迟 D 帧的观测折算成「现在」的招式进度
function oppTiming(om, phase, pf, D) {
  if (!om) return { elapsed: 0, recoveryLeft: 0, inRecovery: false };
  const st = n(om.startup, 20), ac = n(om.active, 3), rc = n(om.recovery, 20), tot = n(om.total, st + ac + rc);
  let elapsed;
  if (phase === 'active') elapsed = st + pf + D;
  else if (phase === 'recovery') elapsed = st + ac + pf + D;
  else elapsed = pf + D;
  elapsed = Math.max(0, Math.min(elapsed, tot));
  return { elapsed: elapsed, recoveryLeft: Math.max(0, tot - elapsed), inRecovery: elapsed >= st + ac };
}

function choosePunish(dist, recLeft, me, opp) {
  const meter = n(me.meter, 0);
  const oppHp = n(opp.hp, 1000);
  const sp = myMove('5SP'), h = myMove('5H'), l = myMove('5L'), su = myMove('super');
  if (su && meter >= 1000 && dist <= (su._reach || 950) && (oppHp <= 320 || recLeft >= 32)) {
    return { dir: 5, buttons: ['SP', 'H'] };
  }
  if (sp && recLeft >= 23 && dist <= (sp._range || 2100)) return { dir: 5, buttons: ['SP'] };
  if (h && recLeft >= 19 && dist <= (h._reach || 900) + 150) return { dir: 5, buttons: ['H'] };
  if (l && recLeft >= 12 && dist <= (l._reach || 800) + 120) return { dir: 5, buttons: ['L'] };
  return null;
}

function nearestProjectile(obs, me) {
  const ps = obs.projectiles || [];
  let best = null;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (!p || p.mine) continue;
    const rel = n(p.x, 0) - n(me.x, 0);
    const vx = n(p.vx, 0);
    const t = Math.abs(vx) > 1 ? Math.abs(rel) / Math.abs(vx) : 999;
    if (!best || t < best.t) best = { t: t, rel: rel, approaching: (rel * vx < 0) || Math.abs(rel) < 250 };
  }
  return best;
}

// 双击前方向触发前冲
function dashPattern(frame) {
  const ph = frame % 26;
  if (ph === 0 || ph === 2) return { dir: 6, buttons: [] };
  return { dir: 5, buttons: [] };
}

export function decide(obs, memory, strategy, rng) {
  try {
    if (!memory.prof) memory.prof = buildProfile(INFO);
    const prof = memory.prof;
    const me = obs.self || {};
    const opp = obs.opponent || {};
    const D = n(obs.delay, 10);
    const dist = n(obs.distance, Math.abs(n(me.x, 0) - n(opp.x, 0)));
    const frame = n(obs.frame, 0);
    const round = n(obs.round, 1);
    const timeLeft = n(obs.timeLeft, 3600);
    const myHp = n(me.hp, 1000), oppHp = n(opp.hp, 1000);
    const rnd = roll(rng, frame + round * 131);

    const om = opp.move ? prof.bySlot[opp.move] : null;
    const timing = oppTiming(om, opp.phase, n(opp.phaseFrame, 0), D);
    const omThreat = om ? threatOf(om, !!opp.air) : 0;

    if (!canAct(me)) {
      return { dir: me.air ? 5 : (om && om.guard === 'low' ? 1 : 4), buttons: [] };
    }

    // 1. 对空
    if (opp.air && dist < 1250 && n(opp.y, 0) < 1350) {
      return { dir: 2, buttons: ['SP'] };
    }

    // 2. 对手出招：会打到就防；打不到或已在收招就确反/逼近
    if (om) {
      const st = n(om.startup, 20), ac = n(om.active, 3);
      const dangerous = dist <= omThreat + 140 && timing.elapsed < st + ac + 2;
      if (dangerous) {
        return { dir: om.guard === 'low' ? 1 : 4, buttons: [] };
      }
      const r = choosePunish(dist, timing.recoveryLeft, me, opp);
      if (r) return r;
      if (timing.recoveryLeft > 3) return { dir: 6, buttons: [] };
    }

    // 3. 飞行道具
    const proj = nearestProjectile(obs, me);
    if (proj && proj.approaching && proj.t < 15) {
      return { dir: 4, buttons: [] };
    }

    // 4. 局面
    const clockLow = timeLeft < 700;
    const leading = myHp > oppHp + 40;
    const losing = myHp + 40 < oppHp;
    const bait = Math.max(650, prof.maxThreat + 140);
    const nearWall = Math.abs(n(me.x, 0)) > 4200;

    if (clockLow && leading) {
      if (dist < prof.maxThreat + 250) return { dir: 4, buttons: [] };
      return { dir: 5, buttons: [] };
    }
    if (opp.air) {
      if (dist < prof.maxThreat + 300) return { dir: 4, buttons: [] };
      return { dir: 5, buttons: [] };
    }

    // 5. 走位与压迫
    if (dist > bait + 120) {
      if (prof.hasProjectile && dist > 2100) return dashPattern(frame);
      return { dir: 6, buttons: [] };
    }
    if (nearWall && dist < bait + 250) {
      if (dist < 830 && rnd < 0.18) return { dir: 5, buttons: ['G'] };
      if (dist < 830 && rnd < 0.42) return { dir: 2, buttons: ['L'] };
      return { dir: 4, buttons: [] };
    }
    if (dist >= bait - 160 && dist <= bait + 120) {
      const cycle = frame % 64;
      if (cycle < 10) return { dir: 6, buttons: [] };
      return { dir: 4, buttons: [] };
    }

    // 6. 近身择：下段/投技/刺拳/贯手
    const h = myMove('5H'), l = myMove('5L'), low = myMove('2L'), sp = myMove('5SP');
    if (dist < bait - 160) {
      if (dist < 860 && rnd < 0.14) return { dir: 5, buttons: ['G'] };
      if (dist <= (low && low._reach ? low._reach : 800) && rnd < 0.38) return { dir: 2, buttons: ['L'] };
      if (dist <= (l && l._reach ? l._reach : 800) + 60 && rnd < 0.60) return { dir: 5, buttons: ['L'] };
      if (dist <= (h && h._reach ? h._reach : 900) + 90 && rnd < 0.74) return { dir: 5, buttons: ['H'] };
      if (rnd < 0.18 && sp && dist <= (sp._range || 2100)) return { dir: 5, buttons: ['SP'] };
      return { dir: 4, buttons: [] };
    }

    if (clockLow && losing) {
      if (dist > 1100) return { dir: 6, buttons: [] };
      if (rnd < 0.4) return { dir: 5, buttons: ['L'] };
      return { dir: 2, buttons: ['L'] };
    }

    return { dir: 4, buttons: [] };
  } catch (e) {
    return { dir: 5, buttons: [] };
  }
}
