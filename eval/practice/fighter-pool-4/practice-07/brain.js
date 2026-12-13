// 雷鬼 · 紫电 的 AI。
// 平衡型：近身三择（下段 / 投技 / 刺拳）、中距离推进、对手起手就防、对手收招就惩罚；
// 雷球远程牵制；满能量收招用超必杀；5H 命中后预输入取消成雷冲 / 超必杀。
// 观测有 D 帧延迟：快招靠预先的攻防节奏，不靠临场反应；飞行道具一律蹲防。
let I;
let oppHasRush = false;

export function init(info) {
  I = info;
  const om = (info.opponent && info.opponent.moves) || {};
  oppHasRush = Object.keys(om).some(k => om[k] && om[k].travel > 800);
}

const press = m => ({ dir: m.input.dir, buttons: m.input.buttons });
const hold = dir => ({ dir, buttons: [] });

function selfMove(slot) { return (I.self.moves && I.self.moves[slot]) || null; }

function oppMove(obs) {
  const slot = obs.opponent.move;
  if (!slot || !I.opponent.moves) return null;
  return I.opponent.moves[slot] || null;
}

function inReach(m, d) { return !!m && d <= m.reach; }

export function decide(obs, memory, strategy, rng) {
  const me = obs.self, op = obs.opponent, d = obs.distance;
  const jab = selfMove('5L'), poke = selfMove('5H'), low = selfMove('2L'), airAtk = selfMove('j.H');
  const orb = selfMove('5SP'), rush = selfMove('6SP'), aa = selfMove('2SP'), sup = selfMove('super');
  const opM = oppMove(obs);
  const delay = obs.delay || 10;
  const finisher = op.hp < 320;
  const scared = me.hp < 300;
  const meterFull = me.meter >= 1000 && !!sup;
  memory.cd = memory.cd || {};
  const ready = k => !memory.cd[k] || obs.frame >= memory.cd[k];
  const wait = (k, n) => { memory.cd[k] = obs.frame + n; };
  const throwable = !op.air && !op.knockdown && op.left === 0 && op.phase === null;

  // 预输入连段：5H 命中后取消成雷冲 / 超必杀。
  if (memory.combo && obs.frame >= memory.combo.at) {
    const c = memory.combo;
    memory.combo = null;
    if (me.phase !== null) {
      const m = selfMove(c.slot);
      if (m) return press(m);
    }
  }

  if (me.pushblock) return { dir: 4, buttons: ['L', 'H'] };

  if (me.knockdown) {
    if (me.knockdown === 'soft' && ready('wake') && rng.chance(0.25)) {
      wait('wake', 40);
      return { dir: 4, buttons: ['L'] };
    }
    return hold(5);
  }

  if (me.left > 0 && me.phase === null) return hold(op.air ? 4 : 1);

  if (me.air) {
    if (me.phase !== null) return hold(6);
    if (airAtk && d < 950 && rng.chance(0.8)) return press(airAtk);
    return hold(6);
  }

  if (me.phase !== null) return hold(5);

  if (op.air && op.y > 120 && d < 1400 && aa && rng.chance(0.85)) return press(aa);

  // 对方飞行道具：一律蹲防。
  const proj = (obs.projectiles || []).find(p => !p.mine) || null;
  if (proj && Math.abs(proj.x - me.x) < 2600) return hold(1);

  // 对手起手 / 出招中：按段位防御。
  if (opM && (op.phase === 'startup' || op.phase === 'active') && d < 1700) {
    return hold(opM.guard === 'high' ? 4 : 1);
  }

  // 对手收招：惩罚（5H 命中后接超必杀或雷冲）。
  if (opM && op.phase === 'recovery') {
    const remain = (opM.recovery || 0) - (op.phaseFrame || 0) - delay;
    if (remain > 10 && inReach(jab, d) && rng.chance(0.8)) return press(jab);
    if (remain > 16 && inReach(poke, d) && rng.chance(0.75)) {
      memory.combo = { at: obs.frame + 20, slot: meterFull ? 'super' : '6SP' };
      return press(poke);
    }
    if (remain > 22 && meterFull && d < 900) return press(sup);
    if (remain > 26 && rush && d > 700 && d < 1600) return press(rush);
  }

  // 对手倒地或大硬直：压上，或免费放个雷球。
  if (op.knockdown || op.left > 12) {
    if (orb && d > 900 && rng.chance(0.5)) return press(orb);
    if (d > 700) return hold(6);
    if (jab && rng.chance(0.4)) return press(jab);
    if (low && rng.chance(0.3)) return press(low);
    return hold(1);
  }

  const blockBias = scared ? 0.55 : (finisher ? 0.30 : 0.42);

  // 近身三择：下段 / 刺拳 / 投技（只在贴身时）/ 后跳 / 防御。
  if (d < 520) {
    const r = rng.next();
    if (r < blockBias) return hold(1);
    if (r < blockBias + 0.22 && jab) return press(jab);
    if (r < blockBias + 0.40 && low) return press(low);
    if (r < blockBias + 0.50 && d < 380 && throwable && ready('throw')) {
      wait('throw', 50);
      return { dir: 5, buttons: ['G'] };
    }
    if (r < blockBias + 0.60) return hold(7);            // 后跳躲投
    if (r < blockBias + 0.72) return hold(4);
    return hold(1);
  }

  // 中距离：推进为主，推进时保持蹲防节奏。
  if (d < 1200) {
    const r = rng.next();
    if (r < 0.45) return hold(6);
    if (r < 0.68) return hold(1);
    if (r < 0.82 && jab) return press(jab);
    return hold(6);
  }
  if (d < 1800) {
    const r = rng.next();
    if (r < 0.50) return hold(6);
    if (r < 0.66) return hold(1);
    if (r < 0.86 && inReach(poke, d)) return press(poke);
    return hold(6);
  }

  // 远距离：放雷球或推进。
  if (orb && !proj && !oppHasRush && rng.chance(0.5)) return press(orb);
  if (rush && rng.chance(0.12)) return press(rush);
  return hold(6);
}
