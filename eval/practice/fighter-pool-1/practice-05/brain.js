// 盘蛇武者 AI：尾巴控近身，毒涎控远距，对空用升尾。
let I;
export function init(info) { I = info; }

const press = m => ({ dir: m.input.dir, buttons: m.input.buttons });

export function decide(obs, memory, strategy, rng) {
  const M = I.self.moves;
  const s = obs.self;
  const o = obs.opponent;
  const d = obs.distance;

  // 正在出招时不做新输入（保留已排队的取消输入）
  if (s.mode === 'attack') return { dir: 5, buttons: [] };

  // 被击倒/受击时不做动作
  if (s.mode === 'knockdown' || s.mode === 'hitstun' || s.mode === 'thrown') {
    return { dir: 5, buttons: [] };
  }

  const oppMove = o.move ? I.opponent.moves[o.move] : null;

  // 对空：对手确实还在空中且高度足够时才升尾，避免落地后空挥
  if (o.air && o.y > 250 && d < 1350) {
    if (M.super && s.meter >= 1000) return press(M.super);
    if (M['2SP'] && d < 1200) return press(M['2SP']);
  }

  // 防反：对手在出招前摇/生效，且在攻击距离附近
  if (o.mode === 'attack' && o.phase !== 'recovery' && d < 1250) {
    if (oppMove && oppMove.guard === 'low') return { dir: 1, buttons: [] };
    return { dir: 4, buttons: [] };
  }

  // 应对飞来的道具：防住
  const incoming = obs.projectiles.some(p => !p.mine);
  if (incoming && d > 900 && rng.chance(0.5)) return { dir: 4, buttons: [] };

  // 满能量：近距离/对手浮空时放超必杀
  if (M.super && s.meter >= 1000 && d < 1100) return press(M.super);

  // 远距离：毒涎牵制，没道具时再吐
  if (d > 1500) {
    if (M['5SP'] && !obs.projectiles.some(p => p.mine) && rng.chance(0.55)) {
      return press(M['5SP']);
    }
    return { dir: 6, buttons: [] };
  }

  // 中距离：毒尾突刺切入，或继续吐毒
  if (d > 900) {
    if (M['6SP'] && rng.chance(0.5)) return press(M['6SP']);
    if (M['5SP'] && !obs.projectiles.some(p => p.mine) && rng.chance(0.55)) {
      return press(M['5SP']);
    }
    return { dir: 6, buttons: [] };
  }

  // 近距离：尾巴重鞭 / 低扫 / 短拳 三择
  if (d < 950) {
    const roll = rng.next();
    if (roll < 0.36 && M['5H']) return press(M['5H']);
    if (roll < 0.66 && M['2L']) return press(M['2L']);
    if (roll < 0.86 && M['5L']) return press(M['5L']);
    if (M['6SP'] && rng.chance(0.25)) return press(M['6SP']);
    return { dir: 4, buttons: [] };
  }

  return { dir: 6, buttons: [] };
}
