// 通用陪练 AI（generic，rules-0.5：投技距离按体型、会用下段扫腿）：只读语义化招式表，能驱动任意角色（spec §8.2）。
// 风格由策略旋钮决定：aggression、range、block、antiAir、zoning、throwRate、jump（见 styles.ts）。
// 输出相对方向：6 = 前进，4 = 后退 / 立防，1 = 蹲防。所有随机都来自 rng，同种子可复现。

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
  };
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

  // 对空
  const aa = moves['2SP'];
  if (aa && aa.block === 'anti_air' && op.air && dist < 1500 && rng.chance(s.antiAir)) return use(mem, aa);

  // 当身：看到威胁时，有一部分概率用当身代替防御
  const ctr = all().find(m => m.block === 'counter' && m.slot !== 'super');
  // 当身接不住飞行道具：对手在放飞行道具时只防御
  if (ctr && threat && opMove.block !== 'projectile' && rng.chance(s.block * 0.4)) return use(mem, ctr);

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

  // 跳入
  if (dist > 1600 && dist < 2600 && rng.chance(s.jump)) return out(mem, 9, []);

  // 走位：保持理想距离
  if (dist > s.range + 250) return out(mem, 6, []);
  if (dist < s.range - 250 && obs.wallBack > 600) return out(mem, 4, []);
  return out(mem, 5, []);
}
