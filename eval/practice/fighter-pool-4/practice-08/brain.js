// 铁山 Tetsuzan 战斗 AI
// 1. 弹幕对刷是陷阱（石浪 78 帧收招）：对手放波时只推进+防，不放波
// 2. 中距离在对手攻击距离边缘晃动（1150-1650），等挥空再 5H 惩罚；2SP 只在 900 内对空（够不着就别挥）
// 3. 近身 5L / 2L / 投（G）择；G 同时是拆投键；默认蹲防（挡中下段，空中交给对空）
// 4. 指令投抓不到空中：贴身无征兆时后跳躲投；投只在 780 内出，减少挥空
// 5. 弹幕：蹲得过就蹲、来得及跳就跳、否则防（观测延迟 10 帧已折算）
// 6. 满能量超必杀惩罚收招（只在突进必中的距离用）
let I;

export function init(info) {
  I = info;
}

const press = (m) => ({ dir: m.input.dir, buttons: m.input.buttons });
const NEUTRAL = { dir: 5, buttons: [] };

export function decide(obs, memory, strategy, rng) {
  const s = obs.self;
  const o = obs.opponent;
  const d = obs.distance;
  const M = I.self.moves;
  const jab = M['5L'];
  const kick = M['5H'];
  const low = M['2L'];
  const airKick = M['j.H'];
  const wave = M['5SP'];
  const dp = M['2SP'];
  const sup = M['super'];

  if (memory.ready !== true) {
    memory.ready = true;
    memory.throwCd = 0;
    memory.waveCd = 0;
    memory.lastEnemyProj = -9999;
  }
  if (memory.throwCd > 0) memory.throwCd = memory.throwCd - 1;
  if (memory.waveCd > 0) memory.waveCd = memory.waveCd - 1;

  let myWaveOut = false;
  let incoming = null;
  let incomingGap = 0;
  const ps = obs.projectiles;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.mine === true) { myWaveOut = true; continue; }
    memory.lastEnemyProj = obs.frame;
    if ((p.x - s.x) * p.vx < 0) {
      const gap = p.x > s.x ? p.x - s.x : s.x - p.x;
      if (incoming === null || gap < incomingGap) { incoming = p; incomingGap = gap; }
    }
  }
  const enemyWaving = obs.frame - memory.lastEnemyProj < 320;

  const oppThreat = o.phase === 'startup' || o.phase === 'active';
  const oppPunish = o.phase === 'recovery' || o.move === 'throw';

  if (s.air === true) {
    if (airKick && s.move === null && o.air !== true && d < 1500) return press(airKick);
    return NEUTRAL;
  }

  const free = s.move === null && s.left === 0 && s.blockChain === 0 && s.knockdown === null;
  if (free !== true) {
    if (s.knockdown === 'soft' && s.left > 0 && s.left <= 4 && d < 1300) {
      return { dir: 4, buttons: ['L'] };
    }
    if (s.blockChain > 0 && s.pushblock === true && d < 1300) {
      return { dir: 5, buttons: ['L', 'H'] };
    }
    if (s.blockChain > 0 && d < 750 && memory.throwCd <= 0 && rng.chance(0.3)) {
      memory.throwCd = 40;
      return { dir: 5, buttons: ['G'] };
    }
    return NEUTRAL;
  }

  if (o.air === true && dp && d < 900 && o.y > 300) {
    return press(dp);
  }

  if (incoming !== null) {
    const sp = incoming.vx > 0 ? incoming.vx : -incoming.vx;
    const eta = sp > 1 ? incomingGap / sp : 99;
    const realEta = eta - obs.delay;
    const bottom = incoming.y - incoming.r;
    const top = incoming.y + incoming.r;
    const crouchTop = s.body.hurtH * 0.65;
    const jumpPeak = I.jumps.jump.peak;
    if (realEta < 12) {
      if (bottom > crouchTop) return { dir: 2, buttons: [] };
      return { dir: 1, buttons: [] };
    }
    if (top < jumpPeak && realEta > 14 && realEta < 30 && incomingGap > 900) {
      return { dir: 9, buttons: [] };
    }
    return { dir: 6, buttons: [] };
  }

  if (sup && s.meter >= 1000 && (oppPunish === true || (o.move !== null && o.phase === 'recovery')) && d < 1600) {
    return press(sup);
  }

  if (oppThreat === true) {
    let guardHigh = false;
    let grabRange = 0;
    let travel = 0;
    if (o.move && I.opponent && I.opponent.moves) {
      const om = I.opponent.moves[o.move];
      if (om) {
        if (om.guard === 'high') guardHigh = true;
        if (om.grabRange > 0) grabRange = om.grabRange;
        if (om.travel > 0) travel = om.travel;
      }
    }
    const threatRange = travel > 0 ? travel + 1200 : 2900;
    if (d < threatRange) {
      if (grabRange > 0 && d < grabRange + 300) return { dir: 7, buttons: [] };
      return { dir: guardHigh ? 4 : 1, buttons: [] };
    }
  }

  const throwRange = 780;
  const kickReach = kick ? kick.reach : 1400;

  if (o.knockdown !== null && o.knockdown !== undefined) {
    if (d > 1050) return { dir: 6, buttons: [] };
    if (o.left > 2 && o.left < 26) return { dir: 5, buttons: [] };
    if (o.left <= 2 && d < throwRange + 150 && jab) return press(jab);
    return { dir: 5, buttons: [] };
  }

  const comboing = s.combo > 0;

  if (d < 950 && oppThreat !== true && comboing !== true && rng.chance(0.22)) {
    return { dir: 7, buttons: [] };
  }

  if (d < throwRange) {
    if (memory.throwCd <= 0 && comboing !== true && rng.chance(0.3)) {
      memory.throwCd = 30;
      return { dir: 5, buttons: ['G'] };
    }
    if (jab && (oppPunish === true || comboing === true || rng.chance(0.65))) return press(jab);
    if (low && rng.chance(0.45)) return press(low);
    return { dir: 6, buttons: [] };
  }

  if (d < kickReach + 350) {
    if (oppPunish === true || comboing === true) {
      if (d <= kickReach + 120 && kick) return press(kick);
      return { dir: 6, buttons: [] };
    }
    if (d < 1150) return { dir: 4, buttons: [] };
    if (kick && d > 1350 && d < kickReach + 120 && enemyWaving !== true && rng.chance(0.32)) return press(kick);
    if (low && d < 1250 && rng.chance(0.15)) return press(low);
    return { dir: rng.chance(0.5) ? 5 : 6, buttons: [] };
  }

  if (enemyWaving !== true && wave && myWaveOut !== true && memory.waveCd <= 0 && d > 1650 && d < 3300) {
    memory.waveCd = 140;
    return press(wave);
  }
  return { dir: 6, buttons: [] };
}
