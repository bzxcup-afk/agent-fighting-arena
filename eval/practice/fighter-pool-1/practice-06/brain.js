// 诱影 lure-shade 的战斗 AI
// 核心循环：卡在对手"快速招够不着"的边缘上晃，逼他先出手；
// 他的招式一旦甩出去、又打不到我，就把"他还有几帧才能行动"算出来，用够得着的最痛的一招贴上去。
// 观测里的对手状态滞后 delay 帧，所以全部推算都要加上这 D 帧。
let I = null;

export function init(info) { I = info; }

const NEUTRAL = { dir: 5, buttons: [] };
const press = m => ({ dir: m.input.dir, buttons: m.input.buttons });
const hold = d => ({ dir: d, buttons: [] });

// 受击区半宽 300。reach 是理论最大伸展，实战要打折，不然全是挥空
function inRange(m, d, f) { return !!m && (d - 300) <= m.reach * (f || 0.85); }
function grabOk(m, d) { return !!m && m.block === 'command_grab' && d < (m.reach || 800) * 0.95; }

// 对手"零成本就能打到我"的范围：快的、不位移的招，加上投技
function pokeRange(list) {
  let r = 900;
  for (const k in list) {
    const m = list[k];
    if (!m || m.block === 'projectile' || m.startup > 16) continue;
    if (m.travel > 0 || m.rise > 0) continue;
    const rr = m.reach + 300;
    if (rr > r) r = rr;
  }
  return r;
}

// 按"够得着 + 来得及"从最痛的往下挑。left = 对手还能被我白打的帧数
function pickPunish(d, left, M, me) {
  const sup = M['super'];
  if (sup && me.meter >= 1000 && inRange(sup, d) && sup.startup <= left) return sup;
  const h = M['5H'];
  if (h && inRange(h, d) && h.startup <= left) return h;
  const cg = M['5SP'];
  if (cg && grabOk(cg, d) && cg.startup <= left) return cg;
  const l = M['2L'];                     // 下段，比 5L 更容易实打实吃上
  if (l && inRange(l, d) && l.startup <= left) return l;
  const j = M['5L'];
  if (j && inRange(j, d) && j.startup <= left) return j;
  const rf = M['6SP'];
  if (rf && d > 950 && d - 1700 <= rf.reach + 300 && rf.startup <= left + 4) return rf;
  return null;
}

export function decide(obs, memory, strategy, rng) {
  const M = I.self.moves, OP = I.opponent.moves;
  const me = obs.self, op = obs.opponent, d = obs.distance, D = obs.delay || 10;

  if (memory.round !== obs.round) {
    memory.round = obs.round; memory.t = 0; memory.cd = 0; memory.d0 = 9999; memory.gap = 9999;
  }
  memory.t++;
  if (memory.cd > 0) memory.cd--;

  // 观测里对手的位移方向（滞后 D 帧，但退后这件事是连续的）
  const gapNow = Math.abs(op.x - me.x);
  const gapDelta = memory.gap === 9999 ? 0 : gapNow - memory.gap;
  memory.gap = gapNow;

  // 自己出招时：生效帧里把 5L/2L 取消成突进（够得着才取消，别原地放空）
  if (me.move) {
    if ((me.move === '5L' || me.move === '2L') && me.phase === 'active' &&
        M['6SP'] && memory.d0 > 850) {
      return press(M['6SP']);
    }
    return NEUTRAL;
  }

  const om = op.move ? OP[op.move] : null;
  const baitR = pokeRange(OP) + 90;

  // ---- 0. 飞过来的飞行道具：先举盾
  const ps = obs.projectiles;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.mine) continue;
    const towardMe = (p.vx > 0 && p.x < me.x) || (p.vx < 0 && p.x > me.x);
    if (towardMe && Math.abs(p.x - me.x) < 1500) return hold(4);
  }

  // ---- 1. 对手跳进来 → 贴到脸上才对空，不然宁可举盾
  const aa = M['2SP'];
  if (aa && op.air && op.vy < 0 && d < 560) return press(aa);

  // ---- 2. 他还能被我白打多少帧（把 D 帧滞后补回来）
  //    realFrame = 观测到的阶段内帧号 + D；剩余到他能行动 = total - realFrame
  const tailLeft = om ? (om.total - (op.phaseFrame + D)) : 0;
  const theirHit = om ? (om.reach + (om.travel || 0) + 340) : 0;

  // ---- 2a. 已经确认在收招
  if (om && op.phase === 'recovery' && tailLeft >= 3) {
    const p = pickPunish(d, tailLeft, M, me);
    if (p) { memory.d0 = d; memory.cd = 4; return press(p); }
  }

  // ---- 2b. 预测式挥空惩罚：他这招够不到我，那我先起手，等他收招正好吃上
  if (om && !op.air && tailLeft > 3 && d > theirHit &&
      (op.phase === 'startup' || op.phase === 'active')) {
    const p = pickPunish(d, tailLeft, M, me);
    if (p) { memory.d0 = d; memory.cd = 4; return press(p); }
  }

  if (om && op.phase === 'recovery' && d > baitR + 100) return hold(6);

  // ---- 3. 他这一招确实会打到我：按段位挡好
  if (om && (op.phase === 'startup' || op.phase === 'active') && d <= theirHit) {
    return hold(om.guard === 'low' ? 1 : 4);
  }

  // ---- 4. 中立
  if (!op.air && !op.move && memory.cd === 0) {
    // 他贴到身前还举着盾：拽进来（17 帧前摇，赌他不动）
    const cg = M['5SP'];
    if (cg && grabOk(cg, d) && d < 680 && rng.chance(0.24)) {
      memory.cd = 40;
      return press(cg);
    }
    // 普通投：只在确定贴住的时候用，投空要挨打
    if (d < 620 && rng.chance(0.26)) {
      memory.cd = 34;
      return { dir: 5, buttons: ['G'] };
    }
  }

  if (d <= baitR + 60) {
    // 卡在边缘点一下，逼他反应。留足余量、对手没在退才出：挥空就是送人头
    if (!op.move && !op.air && gapDelta <= 0 && memory.cd === 0 &&
        inRange(M['2L'], d, 0.66) && rng.chance(0.16)) {
      memory.d0 = d; memory.cd = 12;
      return press(rng.chance(0.75) ? M['2L'] : M['5L']);
    }
    if (d < baitR - 240) return hold(4);
    // 诱敌步：迈半步进去再退回来
    if (memory.t % 48 < 10) return hold(6);
    return hold(4);
  }

  if (d < baitR + 420) return hold(rng.chance(0.6) ? 6 : 4);
  return hold(6);
}
