import { describe, expect, it } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { BrainSandbox } from '../src/sandbox';
import { gameInfo } from '../src/movelist';
import { readGenericBrain } from '../src/node';
import { GENERIC_STYLES } from '../src/styles';
import type { RulesId } from '@arena/sim';
import type { GameInfo } from '../src/index';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
const GENERIC = readGenericBrain();
const L = 1, H = 2;

const STD_BODY = { height: 1000, arm: 1000, leg: 1000, wings: false, tail: false, hurtW: 600, hurtH: 1700, walkF: 40, throwRange: 900 };
const fighter = (o: Record<string, unknown> = {}) => ({
  body: STD_BODY, x: 0, y: 0, vx: 0, vy: 0, facing: 1, hp: 1000, meter: 500, mode: 'stand', move: null, phase: null, phaseFrame: 0,
  air: false, crouching: false, combo: 0, buff: null, left: 0, knockdown: null, rollDir: 0, blockChain: 0, pushblock: false, ...o,
});
/** 自己在 x 处朝右，对手在 x + distance 处朝左（对手字段可覆盖） */
const obs = (frame: number, o: { self?: Record<string, unknown>; opponent?: Record<string, unknown>; distance?: number; wallBack?: number; projectiles?: unknown[] } = {}) => {
  const distance = o.distance ?? 1000;
  const self = fighter({ x: -500, ...o.self });
  const wallBack = o.wallBack ?? 2500;
  return {
    frame, round: 1, timeLeft: 3000, delay: 10, distance, wallFront: 6000 - wallBack, wallBack, projectiles: o.projectiles ?? [], events: [],
    self, opponent: fighter({ x: (self.x as number) + distance, facing: -1, ...o.opponent }),
  };
};

async function brain(rules: RulesId, style: Record<string, number>, info?: GameInfo, seed = 1) {
  const s = await BrainSandbox.create(GENERIC, { seed });
  expect(s.init(info ?? gameInfo(A, B, 0, 10, rules), style)).toEqual({ ok: true });
  return s;
}

/** 模拟 n 次软 / 硬倒地的最后 6 帧，返回每次倒地结束前的输出 */
function knockdowns(s: BrainSandbox, n: number, o: { kind: 'soft' | 'hard'; distance: number; wallBack: number }) {
  const runs: { dir: number; buttons: number }[][] = [];
  for (let i = 0; i < n; i++) {
    const outs = [];
    for (let left = 6; left >= 1; left--) {
      const frame = i * 100 + (6 - left);
      outs.push(s.decide(obs(frame, { self: { mode: 'knockdown', knockdown: o.kind, left }, distance: o.distance, wallBack: o.wallBack })).out);
    }
    runs.push(outs);
  }
  return runs;
}

describe('通用 AI（rules-0.6）：起身选择', () => {
  it('对手贴近、背后有空间：一部分倒地会后滚（按住后，剩 3 帧时按一次 L），其余原地起', async () => {
    const s = await brain('rules-0.6', { ...GENERIC_STYLES.counter, aggression: 0 });
    const runs = knockdowns(s, 40, { kind: 'soft', distance: 800, wallBack: 2500 });
    const rolled = runs.filter(r => r.some(o => o.buttons & L));
    expect(rolled.length).toBeGreaterThan(10);
    expect(rolled.length).toBeLessThan(40);
    for (const r of rolled) {
      expect(r.filter(o => o.buttons & L)).toHaveLength(1);
      expect(r.slice(3).every(o => o.dir === 4)).toBe(true); // 决定后一直按住后
    }
    s.dispose();
  });
  it('背后靠墙、对手贴近：会前滚穿过去', async () => {
    const s = await brain('rules-0.6', GENERIC_STYLES.counter);
    const runs = knockdowns(s, 20, { kind: 'soft', distance: 800, wallBack: 500 });
    const fwd = runs.filter(r => r.some(o => (o.buttons & L) && o.dir === 6));
    expect(fwd.length).toBeGreaterThan(5);
    expect(runs.some(r => r.some(o => o.dir === 4 && (o.buttons & L)))).toBe(false);
    s.dispose();
  });
  it('硬倒地、对手很远、rules-0.5：都不按 L', async () => {
    const hard = await brain('rules-0.6', GENERIC_STYLES.counter);
    expect(knockdowns(hard, 20, { kind: 'hard', distance: 800, wallBack: 2500 }).flat().some(o => o.buttons)).toBe(false);
    const far = await brain('rules-0.6', GENERIC_STYLES.counter);
    expect(knockdowns(far, 20, { kind: 'soft', distance: 2500, wallBack: 2500 }).flat().some(o => o.buttons)).toBe(false);
    const old = await brain('rules-0.5', GENERIC_STYLES.counter);
    expect(knockdowns(old, 20, { kind: 'soft', distance: 800, wallBack: 2500 }).flat().some(o => o.buttons)).toBe(false);
    hard.dispose(); far.dispose(); old.dispose();
  });
});

describe('通用 AI（rules-0.6）：推防', () => {
  const stun = (frame: number, chain: number, pushblock = true) =>
    obs(frame, { self: { mode: 'blockstun', left: 8, blockChain: chain, pushblock }, opponent: { mode: 'attack', move: '5L', phase: 'active', phaseFrame: 1 }, distance: 600 });
  it('连防时会按 L+H，同一下被防只决定一次', async () => {
    const s = await brain('rules-0.6', GENERIC_STYLES.counter);
    let pushes = 0;
    for (let i = 0; i < 40; i++) {
      const outs = [0, 1, 2].map(k => s.decide(stun(i * 100 + k, 2)).out);
      const lh = outs.filter(o => (o.buttons & (L | H)) === (L | H));
      expect(lh.length).toBeLessThanOrEqual(1);
      pushes += lh.length;
      s.decide(obs(i * 100 + 50)); // 离开防御硬直
    }
    expect(pushes).toBeGreaterThan(10);
    s.dispose();
  });
  it('不能推防（能量不够、已推过、挡飞行道具）或 rules-0.5 时只防御，不按键', async () => {
    const s = await brain('rules-0.6', GENERIC_STYLES.counter);
    const old = await brain('rules-0.5', GENERIC_STYLES.counter);
    for (let i = 0; i < 40; i++) {
      expect(s.decide(stun(i * 100, 2, false)).out.buttons).toBe(0);
      expect(old.decide(stun(i * 100, 2)).out.buttons).toBe(0);
      s.decide(obs(i * 100 + 50)); old.decide(obs(i * 100 + 50));
    }
    s.dispose(); old.dispose();
  });
});

describe('通用 AI（rules-0.6）：对手滚动与飞行道具', () => {
  it('对手前滚穿到身后：不往前走，转身方向追或直接出招', async () => {
    const s = await brain('rules-0.6', GENERIC_STYLES.pressure);
    // 对手在 800 外朝左前滚 1000，落点在自己身后 200
    const o = s.decide(obs(0, { distance: 800, opponent: { mode: 'roll', rollDir: -1, phaseFrame: 0, left: 24 } })).out;
    expect(o.dir === 4 || o.buttons !== 0).toBe(true);
    s.dispose();
  });
  it('能蹲躲的飞行道具快到时蹲下，而不是站防', async () => {
    const info = gameInfo(A, B, 0, 10, 'rules-0.6');
    const proj = info.opponent.moves['5SP']!.projectile!;
    proj.evade = { hitsStanding: true, crouch: true, hop: false, jump: false };
    const s = await brain('rules-0.6', { ...GENERIC_STYLES.counter, block: 1 }, info);
    const shot = { mine: false, x: -500 + 300 + proj.speed * 10, y: proj.y, vx: -proj.speed, r: proj.radius }; // 补上 10 帧延迟后离自己 300
    const dirs = Array.from({ length: 10 }, (_, k) => s.decide(obs(k, { distance: 2500, projectiles: [shot] })).out.dir);
    expect(dirs.every(d => d === 1)).toBe(true);
    s.dispose();
  });
});
