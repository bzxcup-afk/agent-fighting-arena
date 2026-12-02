// 红幕斗牛士 brain：诱敌挥空，贴身反击。
//
// 核心循环：
//   1. 站在对手最大射程外一步（bait 距离）来回晃，逼他先出手；
//   2. 观察到他起手、且这一招够不到我 → 判定为「必定挥空」，记下他收招结束的帧；
//      等他生效帧过去后立刻用 6SP 披风突刺扑进去（远）或 5H 刺击（近）惩罚；
//   3. 他这一招够得到我：按段位防御（上段/中段立防，下段蹲防），等收招再打；
//   4. 他跳进来就 2SP 扬幕升剑（对空无敌）；
//   5. 贴身三择：他蹲着就用 5SP 高段落刃，他站着就用 2L 下段，再掺投技；
//   6. 飞行道具：远了跳过去（顺便拉近距离），近了挡住。
//
// 注意：obs.opponent 是 D 帧前的快照，所有「现在」的判断都要先把 D 帧的外推加回去。

let SM = {};             // 自己的招式表
let OM = {};             // 对手的招式表
let OPP_REACH = 900;     // 对手非飞行道具招式的最大射程

export function init(info) {
  SM = (info && info.self && info.self.moves) || {};
  OM = (info && info.opponent && info.opponent.moves) || {};
  OPP_REACH = 900;
  for (const k in OM) {
    const m = OM[k];
    if (!m || !m.reach) continue;
    if (m.block === 'projectile') continue;
    if (m.reach > OPP_REACH) OPP_REACH = m.reach;
  }
}

function press(m) { return { dir: m.input.dir, buttons: m.input.buttons }; }
function hold(dir) { return { dir: dir, buttons: [] }; }
const THROW = { dir: 5, buttons: ['G'] };

export function decide(obs, memory, strategy, rng) {
  const mem = memory || {};
  const me = obs.self || {};
  const op = obs.opponent || {};
  const d = obs.distance || 0;
  const D = obs.delay || 10;
  const frame = obs.frame || 0;

  const jab = SM['5L'], heavy = SM['5H'], low = SM['2L'], jumpAtk = SM['j.H'];
  const over = SM['5SP'], rush = SM['6SP'], aa = SM['2SP'], sup = SM['super'];

  // 出招时记下这招大概什么时候收完：投技只能投「可行动/正在出招」的对手，
  // 对手还在我的防御硬直里时投必空，所以要等自己收招后再缓几帧。
  const atk = (m) => { mem.atkEnd = frame + ((m && m.total) || 34); return press(m); };

  // ---------- 0. 自己正在出招 / 受击：先按住后退 ----------
  if (me.phase) return hold(4);

  // 对手的快照是 D 帧前的：外推出他现在大概的位置，判断「身前 / 身后」和距离
  const facing = me.facing || 1;
  const pdx = ((op.x || 0) + (op.vx || 0) * D) - (me.x || 0);
  const pd = Math.abs(pdx);
  const front = pdx * facing > -80;

  // ---------- 0b. 空中 ----------
  if (me.air) {
    // 跳踢 13 帧前摇：要在他头顶上、还有半个滞空时就按，13 帧后腿正好扫到他；
    // 按得太晚会在生效前落地，按得太近会整个人飞过去。
    if (jumpAtk && !op.air && front && (me.vy || 0) < 0 && (me.y || 0) > 650 && pd > 620 && pd < 1450) {
      return press(jumpAtk);
    }
    return hold(5);
  }

  // ---------- 0c. 连段中：继续压 ----------
  if (me.combo && me.combo > 0 && pd < 900 && front) {
    if (jab && frame % 2 === 0) return atk(jab);
    if (low) return atk(low);
  }

  // ---------- 1. 飞行道具：远则跳过、近则挡住 ----------
  const projs = obs.projectiles || [];
  let gapMin = 1e9;
  for (let i = 0; i < projs.length; i++) {
    const p = projs[i];
    if (!p || p.mine) continue;
    const gap = Math.abs(p.x - me.x);
    if (gap < gapMin) gapMin = gap;
  }
  if (gapMin < 1700 && d > 950) {
    if (gapMin > 700) return hold(9);    // 跳过去，顺便把距离压掉
    return hold(4);                      // 太近来不及跳：立防
  }

  // ---------- 2. 对空 ----------
  // 2SP 有 D 帧观察延迟 + 14 帧前摇，所以要在他「还在上升、位置够高」时就出，
  // 等剑到生效帧时他正好落进判定；被击倒浮空的对手高度低，不追。
  if (aa && op.air && front && (op.y || 0) > 450 && (op.vy || 0) > -40 && pd < 950) return atk(aa);

  const opMove = (op.move && OM[op.move]) ? OM[op.move] : null;
  const phaseNow = op.phase ? ((op.phaseFrame || 0) + D) : 0;

  // ---------- 3. 对手出招中 ----------
  if (op.phase && opMove) {
    const opTotal = opMove.total || ((opMove.startup || 0) + (opMove.active || 0) + (opMove.recovery || 0));
    const willReach = d < (opMove.reach || 0) + 280;
    const isProj = opMove.block === 'projectile';

    if (op.phase === 'startup' || op.phase === 'active') {
      if (willReach) {
        // 他的招会打到我：按段位挡（上段/中段立防，下段蹲防）
        return hold(opMove.guard === 'low' ? 1 : 4);
      }
      // 够不到我 —— 这是「注定挥空」：记下他生效帧结束和收招结束的时刻
      if (op.phase === 'startup' && !isProj) {
        const activeEnd = (opMove.startup || 0) + (opMove.active || 0) - phaseNow;
        mem.whiffStart = frame + (activeEnd > 0 ? activeEnd : 0);
        mem.whiffEnd = frame + Math.max(0, opTotal - phaseNow);
      }
    } else if (op.phase === 'recovery') {
      // 10 帧前正在收招：惩罚窗口
      const left = (opMove.recovery || 0) - phaseNow;
      mem.whiffStart = frame;
      mem.whiffEnd = frame + (left > 0 ? left : 0);
    }
  }

  // ---------- 4. 惩罚挥空（本角色的核心） ----------
  if (mem.whiffEnd && frame <= mem.whiffEnd + 2) {
    const started = !mem.whiffStart || frame >= mem.whiffStart;
    if (started && !op.air) {
      if (sup && (me.meter || 0) >= 1000 && d < (sup.reach || 1000) + 200 && rng.chance(0.7)) {
        return atk(sup);
      }
      if (d > 1250 && rush) return atk(rush);        // 远：披风突刺扑进去
      if (heavy && d < 1500) return atk(heavy);      // 近：直接刺
      return hold(6);                                // 再靠近一点
    }
    if (started && op.air) return hold(4);
  }

  // ---------- 5. 贴身三择 ----------
  if (pd < 700 && front) {
    if (op.air) return hold(4);
    const canThrow = frame > ((mem.atkEnd || 0) + 8);
    const r = rng.next();
    if (op.crouching) {
      // 对手蹲着（多半在蹲防）：高段落刃或者投技
      if (r < 0.42 && over) return atk(over);
      if (r < 0.70 && canThrow) return THROW;
      if (jab) return atk(jab);
    } else {
      if (r < 0.20 && canThrow) return THROW;
      if (r < 0.58 && low) return atk(low);
      if (r < 0.78 && over) return atk(over);
      if (jab) return atk(jab);
    }
  }

  // ---------- 6. 中距离：诱敌 ----------
  const bait = OPP_REACH + 430;
  if (obs.wallBack !== undefined && obs.wallBack < 700 && d > 700) return hold(6);
  if (d < bait - 160) return hold(4);              // 退到射程外一步（同时是防御）
  if (d > bait + 380) {
    // 离得太远：偶尔跳进去压一下，其余时候走过去
    if (d > 1800 && rng.chance(0.22)) return hold(9);
    return hold(6);
  }
  // 在诱敌距离上小幅前后晃动，诱他起手
  if (mem.drift === undefined || frame % 24 === 0) mem.drift = rng.next() < 0.6 ? 4 : 6;
  return hold(mem.drift);
}
