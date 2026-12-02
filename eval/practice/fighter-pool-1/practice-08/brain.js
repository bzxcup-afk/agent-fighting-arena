// 天翼猎手 Skyfang 的战斗 AI
// 中远距离用羽刃牵制；对手跳入用升翼对空；
// 近身用高段翼击与下段刃尾做上下择；能量满用天翼俯冲强攻。
let I = null;

export function init(info) { I = info; }

const NEUTRAL = { dir: 5, buttons: [] };
const press = m => ({ dir: m.input.dir, buttons: m.input.buttons.slice() });
const rev = { dir: 4, buttons: [] };
const crouchBlock = { dir: 1, buttons: [] };

export function decide(obs, memory, strategy, rng) {
  const me = obs.self, op = obs.opponent;
  const moves = I.self.moves;
  const d = obs.distance;

  if (memory.cd === undefined) memory.cd = 0;
  if (memory.cd > 0) memory.cd--;

  const busy = me.mode === 'attack' || me.mode === 'hitstun' ||
    me.mode === 'blockstun' || me.mode === 'knockdown' ||
    me.mode === 'thrown' || me.mode === 'wakeup';
  if (busy) return NEUTRAL;

  const aggr = (strategy && strategy.aggression !== undefined ? strategy.aggression : 60) / 100;

  // 敌对飞行道具靠近：蹲防
  for (let i = 0; i < obs.projectiles.length; i++) {
    const p = obs.projectiles[i];
    if (!p.mine && Math.abs(p.x - me.x) < 1700) return crouchBlock;
  }

  // 对手出招且离得近：防守
  if (op.mode === 'attack' && d < 1150) {
    return op.air ? rev : crouchBlock;
  }

  // 对空：对手确实在空中、有一定高度
  const aa = moves['2SP'];
  if (aa && op.air && op.y > 600 && d < 1150) return press(aa);

  // 超必杀：对手站姿或空中时俯冲；蹲姿会从头顶掠过，不用
  const sup = moves.super;
  if (sup && me.meter >= 1000 && d < 1800 && (op.air || !op.crouching) &&
      (d < 1200 || rng.chance(0.30 + 0.30 * aggr))) {
    return press(sup);
  }

  // 惩罚收招
  if (op.mode === 'attack' && op.phase === 'recovery' && d < 1050) {
    const h = moves['5H'], l = moves['5L'];
    if (h && d < h.reach + 300) return press(h);
    if (l) return press(l);
  }

  // 羽刃牵制：场上没有自己的羽刃才放
  const proj = moves['5SP'];
  let mineOut = false;
  for (let i = 0; i < obs.projectiles.length; i++) if (obs.projectiles[i].mine) mineOut = true;
  if (proj && !mineOut && d > 1300 && memory.cd <= 0 && rng.chance(0.20 + 0.15 * aggr)) {
    memory.cd = 45;
    return press(proj);
  }

  const low = moves['2L'], heavy = moves['6SP'], wing = moves['5H'], jab = moves['5L'];

  // 蹲姿：中距离用高段翼击（越过蹲防），贴身用下段
  if (op.crouching) {
    if (memory.cd <= 0) {
      const r = rng.next();
      if (d <= 640) {
        if (wing && r < 0.32) { memory.cd = 22; return press(wing); }
        if (low && r < 0.60) { memory.cd = 9; return press(low); }
        if (heavy && r < 0.80) { memory.cd = 20; return press(heavy); }
        if (jab) { memory.cd = 7; return press(jab); }
      }
      if (wing && d < wing.reach + 320 && r < 0.55) { memory.cd = 24; return press(wing); }
    }
    if (d > 900) return { dir: 6 };
    return rng.chance(0.5) ? { dir: 6 } : NEUTRAL;
  }

  // 站姿：翼击与快拳交替
  if (d <= 1150 && memory.cd <= 0) {
    const r = rng.next();
    if (wing && d > 620 && d < wing.reach + 320 && r < 0.34) { memory.cd = 22; return press(wing); }
    if (heavy && d <= 640 && r < 0.46) { memory.cd = 20; return press(heavy); }
    if (low && d <= 640 && r < 0.58) { memory.cd = 9; return press(low); }
    if (jab) { memory.cd = 8; return press(jab); }
  }

  // 贴身偶尔投
  if (d < 650 && memory.cd <= 0 && rng.chance(0.06)) {
    memory.cd = 45;
    return { dir: 5, buttons: ['G'] };
  }

  // 走位
  if (d > 1600) return { dir: 6 };
  if (d > 1100) return rng.chance(0.8) ? { dir: 6 } : rev;
  return rng.chance(0.5 + 0.25 * aggr) ? { dir: 6 } : rev;
}
