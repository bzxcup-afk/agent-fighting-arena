// 通用陪练 AI（generic，rules-0.5：投技距离按体型、会用下段扫腿）：只读语义化招式表，能驱动任意角色（spec §8.2）。
// 风格由策略旋钮决定：aggression、range、block、antiAir、zoning、throwRate、jump（见 styles.ts）。
// 输出相对方向：6 = 前进，4 = 后退 / 立防，1 = 蹲防。所有随机都来自 rng，同种子可复现。
// rules-0.6（S3）：另外会选起身方式、推防、追打滚动破绽、压起身、中跳，并按 evade 蹲躲或跳过飞行道具。
// 这些分支在 rules-0.6 起进入；rules-0.5 下随机数的消耗顺序和输出与之前逐帧一致。

let I = null;
/** 根据对手招式表算出的针对性信息（init 时算一次） */
let A = null;

const reachOf = moves => Math.max(0, ...['5L', '5H', '2L'].map(s => (moves[s] ? moves[s].reach : 0)));
const NEUTRAL = ['stand', 'crouch', 'walk_f', 'walk_b'];

export function init(info) {
  I = info;
  const om = Object.values(info.opponent.moves);
  const myReach = reachOf(info.self.moves);
  const opReach = reachOf(info.opponent.moves);
  A = {
    myReach,
    outranged: opReach > myReach + 200,
    opCounter: om.some(m => m.block === 'counter'),
    opGrab: om.find(m => m.block === 'command_grab' && m.slot !== 'super') || null,
    opReversal: om.some(m => m.invuln && m.invuln.kind === 'all'),
    v6: (info.rulesVersion === 'rules-0.6' || info.rulesVersion === 'rules-0.7') && !!info.defense,
    opProj: om.filter(m => m.projectile).map(m => m.projectile),
  };
}

// ---------- rules-0.6 ----------

/** 倒地快结束时选起身方式：背后靠墙且对手贴近就前滚，只是贴近就按概率后滚，其余原地起。每次倒地只决定一次 */
function wakeChoice(obs, mem, s, rng) {
  const me = obs.self;
  if (me.knockdown !== 'soft' || me.left > 3) return null;
  if (mem.wakeT !== me.left + obs.frame) {
    mem.wakeT = me.left + obs.frame; // 同一次倒地的结束帧不变
    const close = obs.distance < 1500;
    const cornered = obs.wallBack < I.defense.roll.back + 300;
    mem.wakeDir = close && cornered && rng.chance(0.4 + 0.4 * s.block) ? 6
      : close && !cornered && rng.chance(0.3 + 0.5 * (1 - s.aggression)) ? 4 : 5;
  }
  // 按住方向到倒地结束；L 只在决定的那一帧按一次（输入缓冲内有效）
  return out(mem, mem.wakeDir, mem.wakeDir !== 5 && me.left === 3 ? ['L'] : []);
}

/** 防御硬直中按概率推防：靠墙或连防 2 次以上时更常用；满能量时概率减半（多半留给超必杀）。每多被防一下重新决定一次 */
function pushblockChoice(obs, mem, s, rng, guardDir) {
  const me = obs.self;
  if (!me.pushblock || mem.pbChain === me.blockChain) return null;
  mem.pbChain = me.blockChain;
  const want = obs.wallBack < 1200 || me.blockChain >= 2;
  const p = (want ? 0.25 + 0.5 * s.block : 0.1) * (me.meter >= 1000 ? 0.5 : 1);
  return rng.chance(p) ? out(mem, guardDir, ['L', 'H']) : null;
}

/** 能打到对手 dist 处、在 frame 帧内出判定的地面招式（不含飞行道具、瞬移、增益、当身） */
const strikes = me => all().filter(m => m.slot !== 'j.H' && !['projectile', 'teleport', 'buff', 'counter', 'anti_air'].includes(m.block)
  && (m.slot !== 'super' || me.meter >= m.meterCost));

/**
 * 对手滚动：看到的是 delay 帧之前的状态。推算真实帧号和落点，能在无敌结束后的破绽里打到就出招，否则向落点走。
 * 对手倒地或起身（全程无敌）：按剩余帧挑刚好在起身结束时出判定的招（压起身），否则靠近
 */
function wakeupOffense(obs, mem) {
  const me = obs.self;
  const op = obs.opponent;
  const D = I.defense;
  if (op.mode === 'roll') {
    const t = op.phaseFrame + obs.delay;
    const dist = op.rollDir === op.facing ? D.roll.fwd : D.roll.back;
    const rest = dist * Math.max(0, D.roll.invuln - op.phaseFrame) / D.roll.invuln;
    const endX = Math.max(-3000, Math.min(3000, op.x + op.rollDir * rest));
    const d = Math.abs(endX - me.x);
    const ok = strikes(me).filter(m => t + m.startup >= D.roll.invuln && t + m.startup < D.roll.frames - 1 && m.reach + m.travel >= d - 50);
    if (ok.length) return use(mem, ok.reduce((a, b) => (b.damage > a.damage ? b : a)));
    if (t < D.roll.frames) return out(mem, (endX - me.x) * me.facing > 0 ? 6 : 4, []);
    return null;
  }
  if ((op.mode === 'rise' || op.mode === 'knockdown') && !A.opReversal) {
    // 倒地中的对手如果原地起，还要再过 rise 帧才能被打；它也可能滚走，那这一下就会落空
    const left = op.left - obs.delay + (op.mode === 'knockdown' ? D.rise : 0);
    const ok = strikes(me).filter(m => m.startup >= left && m.startup <= left + 2 && m.reach >= obs.distance - 50);
    if (ok.length) return use(mem, ok.reduce((a, b) => (b.damage > a.damage ? b : a)));
    if (left > 0) return out(mem, obs.distance > A.myReach - 100 ? 6 : 5, []);
  }
  return null;
}

/** 起跳后这颗飞行道具会不会碰到自己（逐帧判断弹体圆和空中受击框）；move 是 1 前跳、0 原地、-1 后跳 */
function clearShot(arc, shot, px, ahead, obs, move) {
  const speed = Math.abs(shot.vx);
  const half = arc.hurt.w / 2;
  if (px - speed * arc.prejump <= half + shot.r) return false;
  const room = move === 0 ? 0 : Math.max(0, (move > 0 ? obs.wallFront : obs.wallBack) - half);
  for (let i = 0; i < arc.air.length; i++) {
    const pos = arc.air[i];
    const gap = px - speed * (arc.prejump + i + 1) - Math.min(pos.dx, room) * move * ahead;
    const dx = Math.max(0, Math.abs(gap) - half);
    const dy = Math.max(0, pos.y - shot.y, shot.y - pos.y - arc.hurt.h);
    if (dx * dx + dy * dy <= shot.r * shot.r) return false;
    if (gap < -(half + shot.r)) return true;
  }
  return false;
}

/** 迎面最近的对手飞行道具：位置按延迟补到当前帧 */
function incoming(obs) {
  const me = obs.self;
  let best = null;
  for (const p of obs.projectiles) {
    const x = p.x + p.vx * obs.delay;
    if (p.mine || (x - me.x) * p.vx >= 0) continue;
    const px = Math.abs(x - me.x);
    if (!best || px / Math.abs(p.vx) < best.px / Math.abs(best.p.vx)) best = { p, x, px };
  }
  return best;
}

/** 来弹：能蹲躲就蹲；能跳过就按概率跳（每颗只决定一次），先试中跳再试大跳 */
function evadeShot(obs, mem, s, rng) {
  const hit = incoming(obs);
  if (!hit) return null;
  const { p, x, px } = hit;
  const m = A.opProj.find(q => q.y === p.y && q.radius === p.r && q.speed === Math.abs(p.vx));
  const ev = m && m.evade;
  if (!ev || !ev.hitsStanding) return null;
  const frames = px / Math.abs(p.vx);
  if (ev.crouch && frames < 12) return out(mem, 1, []);
  if (frames > 40 || (mem.shotSeen || -999) > obs.frame) return null;
  mem.shotSeen = obs.frame + Math.ceil(frames); // 这颗飞行道具到达之前不再重新掷骰
  if (!rng.chance(0.3 + 0.5 * s.aggression)) return null;
  const ahead = (x - obs.self.x) * obs.self.facing > 0 ? 1 : -1;
  const arcs = [ev.hop && I.jumps.hop ? [I.jumps.hop, ['L']] : null, ev.jump ? [I.jumps.jump, []] : null].filter(Boolean);
  for (const [arc, btn] of arcs) for (const move of [1, 0, -1]) {
    if (clearShot(arc, p, px, ahead, obs, move)) return out(mem, 8 + move, btn);
  }
  return null;
}

/** 按对手招式表和对局情况调整策略（不改原对象） */
function adapt(st, mem, obs) {
  const s = Object.assign({}, st);
  const close = () => { s.range = Math.min(s.range, Math.max(600, A.myReach - 100)); s.aggression = Math.max(s.aggression, 0.6); };
  if (A.outranged) close();
  else if (A.opGrab) s.range = Math.max(s.range, A.opGrab.grabRange + 200);
  if (A.opCounter) s.throwRate = Math.min(1, s.throwRate + 0.15);
  if ((mem.approachUntil || 0) > obs.frame) { close(); s.aggression = Math.min(1, s.aggression + 0.3); }
  return s;
}

const all = () => Object.values(I.self.moves);

/** 想按的键上一帧还按着：这一帧先全部松开，下一帧才是新的一次按下（sim 只认按下的边沿） */
function out(mem, dir, buttons) {
  const held = mem.held || [];
  const btns = buttons.some(b => held.includes(b)) ? [] : buttons;
  mem.held = btns;
  return { dir, buttons: btns };
}
const use = (mem, m) => out(mem, m.input.dir, m.input.buttons);

export function decide(obs, mem, st, rng) {
  const me = obs.self;
  const op = obs.opponent;
  const dist = obs.distance;
  const moves = I.self.moves;

  // 动态贴近：在自己够不着的距离上 900 帧内挨打 2 次，接下来 600 帧主动贴近
  if (mem.lastHp !== undefined && me.hp < mem.lastHp && dist > A.myReach + 200) {
    mem.farHits = (mem.farHits || []).filter(f => obs.frame - f < 900);
    mem.farHits.push(obs.frame);
    if (mem.farHits.length >= 2) mem.approachUntil = obs.frame + 600;
  }
  mem.lastHp = me.hp;
  // 对手倒地 / 刚起身：记下起身时刻
  if (mem.opDown && op.mode !== 'knockdown') mem.wokeAt = obs.frame;
  mem.opDown = op.mode === 'knockdown';
  const s = adapt(st, mem, obs);

  // 空中：下落时够得着就出 j.H，每次跳跃只出一次
  if (me.mode === 'air') {
    const jh = moves['j.H'];
    if (jh && !mem.airAtk && me.vy <= 0 && dist <= jh.reach + 250) { mem.airAtk = true; return out(mem, 5, ['H']); }
    return out(mem, 5, []);
  }
  mem.airAtk = false;

  const opMove = op.move && op.move !== 'throw' ? I.opponent.moves[op.move] : null;
  const threat = op.mode === 'attack' && op.phase !== 'recovery' && opMove && dist <= opMove.reach + opMove.travel + 400;
  // 只有约 8 帧内会撞上的飞行道具才算威胁；远处的飞行道具不停下，趁间隙走近
  const shot = obs.projectiles.some(p => !p.mine && (me.x - p.x) * p.vx > 0 && Math.abs(me.x - p.x) - 300 <= Math.abs(p.vx) * 8);
  const guardDir = opMove && opMove.guard === 'low' ? 1 : 4;

  if (A.v6 && me.mode === 'knockdown') { const r = wakeChoice(obs, mem, s, rng); if (r) return r; }
  if (A.v6 && me.mode === 'blockstun') { const r = pushblockChoice(obs, mem, s, rng, guardDir); if (r) return r; }
  if (A.v6 && me.mode !== 'blockstun') mem.pbChain = 0;
  // 不能行动时（硬直、出招中、倒地……）：有威胁就按住防御方向，否则中立
  if (!NEUTRAL.includes(me.mode)) { mem.dash = 0; return out(mem, threat || shot ? guardDir : 5, []); }
  // 冲刺输入进行中：按 5 6 5 6 连续给出
  if (mem.dash) {
    const d = [5, 6, 5, 6][mem.dash - 1];
    mem.dash = mem.dash >= 4 ? 0 : mem.dash + 1;
    return out(mem, d, []);
  }

  // 对手有全身无敌技：倒地期间和起身后 12 帧只立防（不压起身）
  if (A.opReversal && (op.mode === 'knockdown' || obs.frame - (mem.wokeAt ?? -999) < 12)) return out(mem, 4, []);

  if (A.v6) { const r = wakeupOffense(obs, mem); if (r) return r; }

  // 对空
  const aa = moves['2SP'];
  if (aa && aa.block === 'anti_air' && op.air && dist < 1500 && rng.chance(s.antiAir)) return use(mem, aa);

  // 当身：看到威胁时，有一部分概率用当身代替防御
  const ctr = all().find(m => m.block === 'counter' && m.slot !== 'super');
  // 当身接不住飞行道具：对手在放飞行道具时只防御
  if (ctr && threat && opMove.block !== 'projectile' && rng.chance(s.block * 0.4)) return use(mem, ctr);

  if (A.v6 && !threat) { const r = evadeShot(obs, mem, s, rng); if (r) return r; }

  // 防御
  if ((threat || shot) && rng.chance(s.block)) return out(mem, guardDir, []);

  // 确反：对手在收招里，挑来得及打到的伤害最高的招（扣掉观测延迟）
  if (op.mode === 'attack' && op.phase === 'recovery' && opMove) {
    const left = opMove.recovery - op.phaseFrame - obs.delay;
    const ok = all().filter(m => m.slot !== 'j.H' && !['projectile', 'teleport', 'buff', 'counter'].includes(m.block) && m.startup <= left
      && m.reach + m.travel >= dist && (m.slot !== 'super' || me.meter >= m.meterCost));
    if (ok.length) return use(mem, ok.reduce((a, b) => (b.damage > a.damage ? b : a)));
  }

  // 投（投技距离随体型：rules-0.5 起读自己的 body.throwRange）
  if (dist < me.body.throwRange - 150 && rng.chance(s.throwRate * 0.1)) return out(mem, 5, ['G']);

  // 指令投：贴身时使用，两次尝试至少隔 90 帧（超必杀版需要满能量）
  const cg = all().find(m => m.block === 'command_grab' && (m.slot !== 'super' || me.meter >= m.meterCost));
  if (cg && dist <= cg.grabRange - 50 && obs.frame - (mem.lastGrab ?? -999) >= 90 && rng.chance(s.throwRate * 0.5)) {
    mem.lastGrab = obs.frame;
    return use(mem, cg);
  }

  // 远程牵制：场上没有自己的飞行道具时才放
  const proj = all().find(m => m.block === 'projectile' && m.slot !== 'super');
  if (proj && dist > 2200 && !obs.projectiles.some(p => p.mine) && rng.chance(s.zoning * 0.1)) return use(mem, proj);

  // 突进
  const rush = all().find(m => m.block === 'rush' && m.slot !== 'super');
  if (rush && dist > 1200 && dist <= rush.travel + rush.reach && rng.chance(s.aggression * 0.03)) return use(mem, rush);

  // 瞬移：绕到对手身后（进攻型），或者向后拉开距离（被逼近时）
  const tp = all().find(m => m.block === 'teleport' && m.slot !== 'super');
  if (tp && tp.teleport.anchor === 'opponent' && dist > 1800 && rng.chance(s.aggression * 0.03)) return use(mem, tp);
  if (tp && tp.teleport.anchor === 'self' && tp.teleport.offset < 0 && dist < 900 && obs.wallBack > -tp.teleport.offset
    && rng.chance((1 - s.aggression) * 0.03)) return use(mem, tp);
  // 增益：拉开距离、身上没有增益时使用
  const bf = all().find(m => m.block === 'buff' && m.slot !== 'super');
  if (bf && !me.buff && dist > 2000 && rng.chance(0.04)) return use(mem, bf);

  // 下段扫腿（rules-0.5）：非普通技槽位上的下段击倒打击技，对手站着时用，概率是普通牵制的一半
  const sweep = all().find(m => m.block === 'strike' && m.guard === 'low' && m.knockdown !== 'none' && !['5L', '5H', '2L', 'j.H', 'super'].includes(m.slot));
  if (sweep && op.mode !== 'crouch' && !op.crouching && sweep.reach >= dist - 50
    && rng.chance(s.aggression * 0.075 * (A.opCounter ? 0.5 : 1))) return use(mem, sweep);

  // 地面牵制：射程够得着的普通技
  const pokes = all().filter(m => (m.slot === '5L' || m.slot === '5H' || m.slot === '2L') && m.reach >= dist - 50);
  if (pokes.length && rng.chance(s.aggression * 0.15 * (A.opCounter ? 0.5 : 1))) return use(mem, pokes[rng.int(pokes.length)]);

  // 冲刺接近：距离远、没有迎面飞行道具时
  if (dist > s.range + 900 && !shot && rng.chance(s.aggression * 0.04)) { mem.dash = 2; return out(mem, 5, []); }

  // 中跳接近（rules-0.6）：比大跳低、落得早，距离更近时用
  if (A.v6 && I.jumps.hop && dist > 1100 && dist < 1700 && rng.chance(s.jump)) return out(mem, 9, ['L']);

  // 跳入
  if (dist > 1600 && dist < 2600 && rng.chance(s.jump)) return out(mem, 9, []);

  // 走位：保持理想距离
  if (dist > s.range + 250) return out(mem, 6, []);
  if (dist < s.range - 250 && obs.wallBack > 600) return out(mem, 4, []);
  return out(mem, 5, []);
}
