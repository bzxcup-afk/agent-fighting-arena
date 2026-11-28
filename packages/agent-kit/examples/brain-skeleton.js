// 最小 brain.js 骨架：能直接用，也能当起点改。
// 规则：init 收到双方的招式表（info.self.moves / info.opponent.moves，字段见 MoveInfo）；
// decide 每帧调用，返回 { dir, buttons }。dir 是小键盘方向，按自己的朝向算：6 = 向前，4 = 向后（也是防御），2 = 下蹲，8 = 跳。
// rng 是对象，不是函数：rng.next() 返回 [0, 1)，rng.int(n) 返回 0..n-1，rng.chance(p) 以概率 p 返回 true。
// obs.opponent 是 D 帧之前的快照（obs.delay），obs.self 是当前帧。
let I;
export function init(info) { I = info; }

const press = m => ({ dir: m.input.dir, buttons: m.input.buttons });

export function decide(obs, memory, strategy, rng) {
  const moves = I.self.moves;
  const d = obs.distance;
  // 对手在空中且离得近：有对空招就用
  const aa = moves['2SP'];
  if (obs.opponent.air && aa && aa.block === 'anti_air' && d < 1500) return press(aa);
  // 进入 5L 射程：七成出招，三成后退防御
  const jab = moves['5L'];
  if (jab && d <= jab.reach) return rng.chance(0.7) ? press(jab) : { dir: 4 };
  // 否则前进
  return { dir: 6 };
}
