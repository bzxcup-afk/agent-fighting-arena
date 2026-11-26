// 通用陪练 AI（generic）：只读语义化招式表，能驱动任意角色（spec §8.2）。
// 风格由策略旋钮决定：aggression、range、block、antiAir、zoning、throwRate、jump（见 styles.ts）。
// 输出相对方向：6 = 前进，4 = 后退 / 立防，1 = 蹲防。所有随机都来自 rng，同种子可复现。

let I = null;
const NEUTRAL = ['stand', 'crouch', 'walk_f', 'walk_b'];

export function init(info) { I = info; }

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

  // 空中：下落时够得着就出 j.H，每次跳跃只出一次
  if (me.mode === 'air') {
    const jh = moves['j.H'];
    if (jh && !mem.airAtk && me.vy <= 0 && dist <= jh.reach + 250) { mem.airAtk = true; return out(mem, 5, ['H']); }
    return out(mem, 5, []);
  }
  mem.airAtk = false;

  const opMove = op.move && op.move !== 'throw' ? I.opponent.moves[op.move] : null;
  const threat = op.mode === 'attack' && op.phase !== 'recovery' && opMove && dist <= opMove.reach + opMove.travel + 400;
  const shot = obs.projectiles.some(p => !p.mine && (me.x - p.x) * p.vx > 0 && Math.abs(me.x - p.x) < 1800);
  const guardDir = opMove && opMove.guard === 'low' ? 1 : 4;

  // 不能行动时（硬直、出招中、倒地……）：有威胁就按住防御方向，否则中立
  if (!NEUTRAL.includes(me.mode)) return out(mem, threat || shot ? guardDir : 5, []);

  // 对空
  const aa = moves['2SP'];
  if (aa && aa.block === 'anti_air' && op.air && dist < 1500 && rng.chance(st.antiAir)) return use(mem, aa);

  // 防御
  if ((threat || shot) && rng.chance(st.block)) return out(mem, guardDir, []);

  // 确反：对手在收招里，挑来得及打到的伤害最高的招（扣掉观测延迟）
  if (op.mode === 'attack' && op.phase === 'recovery' && opMove) {
    const left = opMove.recovery - op.phaseFrame - obs.delay;
    const ok = all().filter(m => m.slot !== 'j.H' && m.block !== 'projectile' && m.startup <= left
      && m.reach + m.travel >= dist && (m.slot !== 'super' || me.meter >= m.meterCost));
    if (ok.length) return use(mem, ok.reduce((a, b) => (b.damage > a.damage ? b : a)));
  }

  // 投
  if (dist < I.rules.throw.range - 150 && rng.chance(st.throwRate * 0.1)) return out(mem, 5, ['G']);

  // 远程牵制：场上没有自己的飞行道具时才放
  const proj = all().find(m => m.block === 'projectile' && m.slot !== 'super');
  if (proj && dist > 2200 && !obs.projectiles.some(p => p.mine) && rng.chance(st.zoning * 0.1)) return use(mem, proj);

  // 突进
  const rush = all().find(m => m.block === 'rush' && m.slot !== 'super');
  if (rush && dist > 1200 && dist <= rush.travel + rush.reach && rng.chance(st.aggression * 0.03)) return use(mem, rush);

  // 地面牵制：射程够得着的普通技
  const pokes = all().filter(m => (m.slot === '5L' || m.slot === '5H' || m.slot === '2L') && m.reach >= dist - 50);
  if (pokes.length && rng.chance(st.aggression * 0.15)) return use(mem, pokes[rng.int(pokes.length)]);

  // 跳入
  if (dist > 1600 && dist < 2600 && rng.chance(st.jump)) return out(mem, 9, []);

  // 走位：保持理想距离
  if (dist > st.range + 250) return out(mem, 6, []);
  if (dist < st.range - 250 && obs.wallBack > 600) return out(mem, 4, []);
  return out(mem, 5, []);
}
