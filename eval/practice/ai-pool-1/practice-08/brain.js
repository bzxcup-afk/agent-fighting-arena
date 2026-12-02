// 镜像纸鹤 AI：牵制 + 对空 + 惩罚 + 概率择。
// 所有射程/帧数都在 init 里从 MoveInfo 读取，不写死。
let ME = {};
let OPP = {};

export function init(info) {
  ME = {};
  OPP = {};
  const sm = (info && info.self && info.self.moves) || {};
  const om = (info && info.opponent && info.opponent.moves) || {};
  for (const k in sm) ME[k] = sm[k];
  for (const k in om) OPP[k] = om[k];
}

const NEUTRAL = { dir: 5, buttons: [] };
const hold = d => ({ dir: d, buttons: [] });
const press = m => (m ? { dir: m.input.dir, buttons: m.input.buttons } : hold(5));

function knob(strategy, name, def) {
  const v = strategy ? strategy[name] : undefined;
  if (typeof v === 'number') return v;
  if (v && typeof v.value === 'number') return v.value;
  return def;
}

function modeStr(x) {
  return String((x && x.mode) || '').toLowerCase();
}

// 是否可以自由行动（不在出招、受击硬直、防御硬直、倒地、起身、投技中）
function canAct(s) {
  if (!s) return false;
  if (s.move !== null && s.move !== undefined) return false;
  const m = modeStr(s);
  if (/hit|hurt|block|stun|down|wake|ko|knock|thrown|win|lose/.test(m)) return false;
  return true;
}

function stunned(o) {
  const m = modeStr(o);
  return /hit|hurt|stagger/.test(m) && !/block/.test(m);
}

function cannotBeThrown(o) {
  const m = modeStr(o);
  return /hit|hurt|block|stun|down|wake|ko|knock|thrown/.test(m);
}

// 把延迟快照推进 D 帧，判断对手这一招现在处于什么阶段
function predict(o, D) {
  if (!o || !o.move) return { state: 'none', recLeft: 0, reach: 0, guard: 'mid' };
  const m = OPP[o.move];
  if (!m) return { state: 'none', recLeft: 0, reach: 0, guard: 'mid' };
  const ph = o.phase || 'startup';
  let base = 0;
  if (ph === 'active') base = m.startup;
  else if (ph === 'recovery') base = m.startup + m.active;
  const t = base + (o.phaseFrame || 1) + D;
  const total = m.total || m.startup + m.active + m.recovery;
  if (t <= m.startup) {
    return { state: 'startup', toActive: m.startup - t + 1, move: o.move,
      guard: m.guard, reach: m.reach, recLeft: total - t };
  }
  if (t <= m.startup + m.active) {
    return { state: 'active', toRecover: m.startup + m.active - t + 1, move: o.move,
      guard: m.guard, reach: m.reach, recLeft: total - t };
  }
  if (t <= total) {
    return { state: 'recovery', recLeft: total - t + 1, move: o.move,
      guard: m.guard, reach: m.reach };
  }
  return { state: 'ended', recLeft: total - t, move: o.move, guard: m.guard, reach: m.reach };
}

function enemyProjectile(obs, D) {
  const ps = obs.projectiles || [];
  const sx = obs.self.x;
  let nearest = 9999;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.mine) continue;
    const vx = p.vx || 0;
    if (vx === 0) { if (Math.abs(p.x - sx) < 400) return 0; continue; }
    const px = p.x + vx * D;
    const toMe = sx - px;
    if (toMe * vx < 0) continue;
    const t = Math.abs(toMe) / Math.abs(vx);
    if (t < nearest) nearest = t;
  }
  return nearest;
}

function myProjectile(obs) {
  const ps = obs.projectiles || [];
  for (let i = 0; i < ps.length; i++) if (ps[i].mine) return true;
  return false;
}

function guardDir(g) {
  return g === 'low' ? 1 : 4;
}

export function decide(obs, memory, strategy, rng) {
  const mem = memory || {};
  if (mem.started === undefined) mem.started = 1;
  const s = obs.self;
  const o = obs.opponent;
  const D = obs.delay || 10;
  const dist = obs.distance;
  const A = knob(strategy, 'aggression', 0.5);
  const P = knob(strategy, 'projectileRate', 0.5);
  const sm = modeStr(s);

  // 被投时拆投：被投后 7 帧内按 G
  if (/thrown|grabbed/.test(sm)) return { dir: 5, buttons: ['G'] };

  if (!canAct(s)) {
    // 硬直中不要乱按，避免缓冲出意外输入
    return NEUTRAL;
  }

  const jab = ME['5L'];
  const heavy = ME['5H'];
  const low = ME['2L'];
  const aa = ME['2SP'];
  const proj = ME['5SP'];
  const sup = ME['super'];
  const jh = ME['j.H'];
  const meter = s.meter || 0;
  const hpLead = s.hp > o.hp + 60;
  const clutch = obs.timeLeft !== undefined && obs.timeLeft < 600 && hpLead;
  const cornered = (obs.wallBack !== undefined && obs.wallBack < 700) ||
                   (obs.wallFront !== undefined && obs.wallFront < 700);
  const lowHp = s.hp < 400;

  // 空中：下落时用 j.H 打落点
  if (s.air) {
    if (jh && dist < 780 && rng.chance(0.85)) return press(jh);
    return NEUTRAL;
  }

  const opp = predict(o, D);
  const inc = enemyProjectile(obs, D); // 敌方飞行道具还有几帧到

  // 1) 飞行道具马上到：立防（中段）
  if (inc < 16) return hold(4);

  // 1b) 对手正在放纸鹤：贴脸就打断，否则先立防，别在自家收招里硬吃
  if (opp.move === '5SP' && (opp.state === 'startup' || opp.state === 'active')) {
    if (opp.state === 'startup' && jab && dist <= jab.reach + 40 && opp.toActive >= 4) {
      return press(jab);
    }
    return hold(4);
  }

  // 2) 对手攻击已经/即将生效：按段位防御
  if (opp.state === 'active' && dist <= opp.reach + 260) {
    return hold(guardDir(opp.guard));
  }
  if (opp.state === 'startup' && opp.toActive <= 3 && dist <= opp.reach + 420) {
    return hold(guardDir(opp.guard));
  }

  // 3) 对空
  if (o.air) {
    const hNow = (o.y || 0) + (o.vy || 0) * D;
    if (sup && meter >= 1000 && dist < 520 && hNow > 500 && rng.chance(0.55)) return press(sup);
    if (aa && dist < 620 && hNow > 340 && rng.chance(0.6)) return press(aa);
    if (dist < 950) return hold(4);
    return hold(6);
  }

  // 4) 惩罚对手收招
  if (opp.state === 'recovery' && opp.recLeft > 0) {
    if (sup && meter >= 1000 && opp.recLeft >= 14 && dist < 430) return press(sup);
    if (heavy && opp.recLeft >= (heavy.startup + 2) && dist <= heavy.reach + 40) return press(heavy);
    if (jab && opp.recLeft >= (jab.startup + 2) && dist <= jab.reach + 40) return press(jab);
    if (low && opp.recLeft >= (low.startup + 2) && dist <= low.reach + 30) return press(low);
    if (opp.recLeft >= 22) return hold(6);
    if (aa && opp.recLeft >= 14 && dist <= aa.reach + 60) return press(aa);
  }

  // 5) 满能量反制：贴身被压、角落或血少时用无敌超必杀
  if (sup && meter >= 1000 && dist < 520 && (lowHp || cornered) &&
      (opp.state === 'active' || opp.state === 'startup') && rng.chance(0.6)) {
    return press(sup);
  }

  // 6) 对手在受击硬直：继续压
  if (stunned(o)) {
    if (dist <= (heavy ? heavy.reach : 800) && rng.chance(0.7)) return press(heavy || jab);
    if (dist <= (jab ? jab.reach : 700) && rng.chance(0.6)) return press(jab);
    return hold(6);
  }

  // 7) 时间快到自己领先：控住距离
  if (clutch && dist > 1200) {
    if (proj && !myProjectile(obs) && inc > 999 && rng.chance(0.6)) return press(proj);
    return hold(4);
  }
  if (clutch && dist <= 1200) {
    if (aa && dist < 500 && rng.chance(0.3)) return press(aa);
    return hold(4);
  }

  // 8) 远距离：纸鹤牵制 + 前压
  if (dist > 2300) {
    if (proj && inc > 999 && !myProjectile(obs) && rng.chance(0.35 + P * 0.5)) return press(proj);
    if (rng.chance(0.03 + A * 0.05)) return hold(9); // 偶尔跳入
    return hold(6);
  }
  if (dist > 1550) {
    if (proj && inc > 999 && opp.state === 'none' && !myProjectile(obs) && rng.chance(0.22 + P * 0.5)) return press(proj);
    return hold(6);
  }

  // 9) 中距离：走进 5L 射程
  if (dist > (jab ? jab.reach : 700) + 120) {
    if (heavy && dist <= heavy.reach && rng.chance(0.1 + A * 0.3)) return press(heavy);
    if (low && dist <= low.reach + 60 && rng.chance(0.12 + A * 0.15)) return press(low);
    return hold(6);
  }

  // 10) 近身择
  if (jab && dist <= jab.reach + 80) {
    const r = rng.next();
    if (cornered && r < 0.10) return hold(9); // 角落跳出
    const canThrow = dist <= 860 && !cannotBeThrown(o) &&
                     (opp.state === 'none' || opp.state === 'startup' || opp.state === 'active' || opp.state === 'ended');
    if (canThrow && r < 0.16 + A * 0.10) return { dir: 5, buttons: ['G'] };
    if (low && dist <= low.reach + 40 && r < 0.32) return press(low);
    if (heavy && dist <= heavy.reach && r < 0.40) return press(heavy);
    if (r < 0.78) return press(jab);
    return hold(4);
  }

  return hold(6);
}
