// 纸鹤镜像对局 AI：控距 + 对空/防跳 + 下段择 + 收招反击。
// obs.opponent 有 D 帧延迟：距离用对手 vx 预测到当前，避免按过期距离出招。
let I, M, O;

const press = m => (m ? { dir: m.input.dir, buttons: m.input.buttons.slice() } : { dir: 5 });

function canAct(s) {
  if (s.move !== null) return false;
  const m = s.mode;
  return m !== 'hitstun' && m !== 'knockdown' && m !== 'wakeup' &&
         m !== 'thrown' && m !== 'win' && m !== 'throw';
}

function remainingRecovery(o) {
  if (!o.move || o.phase !== 'recovery') return 0;
  const mv = O[o.move];
  if (!mv) return 0;
  return mv.recovery - o.phaseFrame;
}

function knob(strategy, name, def) {
  if (strategy && typeof strategy[name] === 'number') return strategy[name];
  return def;
}

export function init(info) {
  I = info;
  M = info.self.moves;
  O = info.opponent.moves;
}

export function decide(obs, memory, strategy, rng) {
  const s = obs.self, o = obs.opponent, d = obs.distance;
  const facing = s.facing || 1;
  // 对手快照延迟 D 帧：用其速度外推当前位置/高度
  const dNow = Math.max(0, d + facing * (o.vx || 0) * obs.delay);
  const oyNow = (o.y || 0) + (o.vy || 0) * obs.delay;

  const jab = M['5L'], low = M['2L'], heavy = M['5H'], proj = M['5SP'];
  const sweep = M['6SP'], aa = M['2SP'], sup = M.super, jh = M['j.H'];
  const jr = jab ? jab.reach : 800;
  const hr = heavy ? heavy.reach : jr;
  const lr = low ? low.reach : jr;
  const ar = aa ? aa.reach : jr;
  const aggression = knob(strategy, 'aggression', 0.62);
  const zoning = knob(strategy, 'zoning', 0.7);

  if (s.air) {
    if (jh && dNow <= jh.reach + 120) return press(jh);
    return { dir: 5 };
  }
  if (!canAct(s)) return { dir: 5 };

  const oppAttacking = o.move !== null && (o.phase === 'startup' || o.phase === 'active');
  const oppRecovery = o.move !== null && o.phase === 'recovery';
  const oppDown = o.mode === 'knockdown' || o.mode === 'wakeup';
  const blocking = o.mode === 'walk_b' || o.mode === 'block_stand' || o.mode === 'block_crouch';
  const retreating = facing * (o.vx || 0) > 40;
  const myProj = obs.projectiles.some(p => p.mine);

  // 敌方飞行道具：用延迟外推位置，判断是否朝自己飞来
  let incoming = false;
  for (const p of obs.projectiles) {
    if (p.mine) continue;
    const px = p.x + p.vx * obs.delay;
    const dx = px - s.x;
    if (Math.abs(dx) < 1500 && dx * p.vx < 0) { incoming = true; break; }
  }

  // 1) 满能量：确认对手收招时用超必杀惩罚（不用反应型空放）
  if (sup && s.meter >= 1000 && oppRecovery) {
    const rem = remainingRecovery(o) - obs.delay;
    if (rem >= 15 && dNow <= sup.reach + 80) return press(sup);
  }

  // 2) 对空：延迟大，只在对手低空贴近时升鹤，否则立防跳入
  if (o.air) {
    if (aa && dNow <= ar + 100 && oyNow < 1000 && rng.chance(0.6)) return press(aa);
    if (dNow < 1400) return { dir: 4 };
  }

  // 3) 防御：对手出招或纸鹤逼近
  if (oppAttacking && dNow <= 1550) {
    if (o.move === 'j.H') return { dir: 4 };
    return { dir: 1 };
  }
  if (incoming) return { dir: 1 };

  // 4) 惩罚收招：剩余收招扣掉延迟，够快才抢；够久优先升鹤（伤害高 + 硬倒地）
  if (oppRecovery) {
    const rem = remainingRecovery(o) - obs.delay;
    if (rem > 14 && aa && dNow <= ar) return press(aa);
    if (rem > 4 && dNow <= jr + 70) {
      if (heavy && rem > 20 && dNow <= hr) return press(heavy);
      if (jab) return press(jab);
    }
  }

  // 5) 对手倒地：靠近压制，远距离补纸鹤
  if (oppDown) {
    if (proj && dNow > 1250 && !myProj && rng.chance(0.5 * zoning + 0.15)) return press(proj);
    if (dNow > jr) return { dir: 6 };
    return { dir: 1 };
  }

  // 6) 对手硬直：补一下
  if (o.mode === 'hitstun') {
    if (dNow <= jr + 50) {
      if (low && rng.chance(0.5)) return press(low);
      if (jab) return press(jab);
    }
    return { dir: 6 };
  }

  // 7) 近身
  if (dNow <= jr) {
    if (blocking) {
      if (s.body && !retreating && dNow <= s.body.throwRange - 200 &&
          rng.chance(0.25 + 0.35 * aggression)) {
        return { dir: 5, buttons: ['G'] };
      }
      if (low && rng.chance(0.6)) return press(low);
      if (jab) return press(jab);
      if (sweep) return press(sweep);
    }
    const r = rng.next();
    if (r < 0.18) return { dir: 1 };
    if (r < 0.18 + 0.42 * aggression + 0.10 && jab) return press(jab);
    if (r < 0.84 && low) return press(low);
    if (r < 0.94 && sweep) return press(sweep);
    if (s.body && !retreating && dNow <= s.body.throwRange - 200) return { dir: 5, buttons: ['G'] };
    return { dir: 1 };
  }

  // 8) 中距离：谨慎靠近，偶尔下段探，不行就蹲防
  if (dNow <= jr + 280) {
    if (low && dNow <= lr + 20 && rng.chance(0.32)) return press(low);
    if (rng.chance(0.45)) return { dir: 1 };
    return { dir: 6 };
  }

  // 9) 远距离：纸鹤牵制；场上已有己方纸鹤则推进
  if (proj && !myProj && !o.air && dNow > jr + 320 && rng.chance(zoning)) return press(proj);
  return { dir: 6 };
}
