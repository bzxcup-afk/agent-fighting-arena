// 霆隼 Thunder Falcon 战斗 AI（最终）：
// 进攻核心：2L 下段扫踢、6SP 迅雷突、5L 快拳、贴脸时投技择、满能量万雷冲惩罚。
// 防守：对手起手飞行道具或场上存在敌方弹丸时蹲防；对突进型中距离先蹲防；
// 对指令投角色不与之互投、看到抓技起手就后跳；自己收招阶段拉后；5H 只在稳定惩罚时用。
let I, oppRush = false, oppProj = false, oppAA = false, oppGrab = false;

export function init(info) {
  I = info;
  const om = (info.opponent && info.opponent.moves) || {};
  for (const k in om) {
    const m = om[k];
    if (!m) continue;
    if (m.travel > 0) oppRush = true;
    if (m.projectile) oppProj = true;
    if (m.block === 'anti_air') oppAA = true;
    if (m.block === 'command_grab') oppGrab = true;
  }
}

const NEUTRAL = { dir: 5, buttons: [] };
const press = m => ({ dir: m.input.dir, buttons: m.input.buttons });
const locked = m => /stun|knock|wake|throw|thrown|ko|win|dead/i.test(String(m || ''));

export function decide(obs, memory, strategy, rng) {
  const M = I.self.moves;
  const s = obs.self, o = obs.opponent, d = obs.distance;
  const mem = memory;
  if (mem.ja === undefined) mem.ja = false;

  if (s.hp <= 0) return NEUTRAL;
  if (locked(s.mode)) return NEUTRAL;

  const om = o.move && o.move !== 'throw' ? I.opponent.moves[o.move] : null;
  const lead = s.hp > o.hp + 60;
  const incoming = (obs.projectiles || []).some(p => !p.mine);

  // 自己出招收招阶段：拉后防御，避免被反打 / 缓冲错招
  if (s.mode === 'attack' && s.phase === 'recovery') return { dir: 4 };

  // 领先且时间不多：退防消耗时间
  if (lead && obs.timeLeft < 720 && s.mode !== 'attack') return { dir: 4 };

  // 空中：只在对手没有对空技时跳入
  if (s.air) {
    if (!mem.ja && s.move === null && s.y > 850 && s.vy <= 80 && !oppAA) {
      mem.ja = true;
      return { dir: 5, buttons: ['H'] };
    }
    return NEUTRAL;
  }
  mem.ja = false;

  // 连段取消：5L / 2L 命中后取消成迅雷突；能量满用超必杀收尾
  if ((s.move === '5L' || s.move === '2L') && s.phase === 'active' && s.combo >= 1) {
    if (s.meter >= 1000 && M.super) return press(M.super);
    if (M['6SP']) return press(M['6SP']);
  }

  // 对空：对手跳到近处
  if (o.air && M['2SP'] && d < 1050 && (o.vy <= 0 || d < 750)) return press(M['2SP']);

  // 看到指令投起手：后跳躲开（被投也看不到，只能预判）
  if (oppGrab && om && om.block === 'command_grab' && (o.phase === 'startup' || o.phase === 'active')) {
    return { dir: 7 };
  }

  // 场上有敌方弹丸：蹲防等它过去（近身才跳，且对手没有对空技）
  if (incoming) {
    for (const p of obs.projectiles || []) {
      if (p.mine) continue;
      const vx = p.vx || 0;
      const tx = p.x + vx * obs.delay;
      const gap = tx - s.x;
      if (Math.abs(gap) > 700 && Math.abs(gap) < 1250 && gap * vx < 0 && !oppAA && rng.chance(0.25)) return { dir: 9 };
    }
    return { dir: 1 };
  }

  // 对手起手飞行道具：立刻蹲防（弹丸会飞过来，不能等它近身）
  if (om && om.projectile && (o.phase === 'startup' || o.phase === 'active')) {
    if (d > 1300 && !oppAA && rng.chance(0.3)) return { dir: 9 };
    return { dir: 1 };
  }

  // 防：对手出招且距离在其攻击范围内
  if (om && om.block !== 'command_grab' && (o.phase === 'startup' || o.phase === 'active') && d < om.reach + 420) {
    if (om.guard === 'high') return { dir: 4 };
    return { dir: 1 };
  }

  // 惩罚：对手收招 / 挥空（飞行道具的收招不追，弹丸可能还在）
  if (om && !om.projectile && o.phase === 'recovery' && d < 2400) {
    if (s.meter >= 1000 && M.super && d > 600) return press(M.super);
    if (d < 700 && M['5L']) return press(M['5L']);
    if (M['2L'] && d < M['2L'].reach) return press(M['2L']);
    if (M['6SP']) return press(M['6SP']);
    if (M['5H'] && d < 1200) return press(M['5H']);
  }

  // 满能量：对手出招时用万雷冲硬碰（起手无敌）
  if (s.meter >= 1000 && M.super && !o.air && d > 600 && d < 2600) {
    if (om && !om.projectile && (o.phase === 'startup' || o.phase === 'recovery')) return press(M.super);
  }

  // 对突进型对手：中距离先蹲防（1 能挡中段和下段）
  if (oppRush && d > 650 && d < 1750 && rng.chance(0.7)) return { dir: 1 };

  // 远距离
  if (d > 1750) {
    if (M['5SP'] && !oppRush && !oppProj && rng.chance(0.3)) return press(M['5SP']);
    if (rng.chance(0.05) && !oppAA) return { dir: 9 };
    return { dir: 6 };
  }

  // 中距离：下段扫踢为主，突进为辅
  if (d > 900) {
    const r = rng.next();
    if (M['2L'] && d < M['2L'].reach && r < 0.42) return press(M['2L']);
    if (M['6SP'] && oppRush && !oppProj && r < 0.52) return press(M['6SP']);
    if (M['6SP'] && !oppRush && r < 0.6) return press(M['6SP']);
    if (M['5SP'] && !oppRush && !oppProj && r < 0.66) return press(M['5SP']);
    if (r < 0.78) return { dir: 1 };
    return { dir: 6 };
  }

  // 近距离：下段、拳、投、突进择（对指令投角色不互投）
  const r = rng.next();
  if (r < 0.14 && d < 700 && !oppGrab) return { dir: 5, buttons: ['G'] };
  if (r < 0.42 && M['5L']) return press(M['5L']);
  if (r < 0.7 && M['2L']) return press(M['2L']);
  if (r < 0.82 && M['6SP']) return press(M['6SP']);
  if (r < 0.86 && M['5H']) return press(M['5H']);
  if (r < 0.94) return { dir: 4 };
  return { dir: 6 };
}
