import { afterEach, describe, it, expect } from 'vitest';
import { runMatch } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { BrainPlayer, brainInputs } from '../src/player';
import { GENERIC_KNOBS, GENERIC_STYLES } from '../src/styles';
import { readGenericBrain } from '../src/node';
import { bodyStats, toBody } from '@arena/spec';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
const GENERIC = readGenericBrain();
const PASSIVE = `export function decide(){ return { dir: 5 }; }`;
const live: BrainPlayer[] = [];
afterEach(() => { while (live.length) live.pop()!.dispose(); });

async function play(src1: string, st1: Record<string, number>, src2: string, st2: Record<string, number>, seed: number) {
  const p1 = await BrainPlayer.create(src1, { side: 0, seed });
  const p2 = await BrainPlayer.create(src2, { side: 1, seed });
  live.push(p1, p2);
  expect(p1.init(A, B, 10, st1)).toEqual({ ok: true });
  expect(p2.init(B, A, 10, st2)).toEqual({ ok: true });
  const { world } = runMatch(A, B, brainInputs([p1, p2], 10).source);
  return { world, s1: p1.stats, s2: p2.stats };
}

describe('风格定义', () => {
  it('每种风格都给出全部旋钮，且都在范围内', () => {
    for (const [name, st] of Object.entries(GENERIC_STYLES)) {
      expect(Object.keys(st).sort(), name).toEqual(Object.keys(GENERIC_KNOBS).sort());
      for (const [k, v] of Object.entries(st)) {
        expect(v, `${name}.${k}`).toBeGreaterThanOrEqual(GENERIC_KNOBS[k]!.min);
        expect(v, `${name}.${k}`).toBeLessThanOrEqual(GENERIC_KNOBS[k]!.max);
      }
    }
  });
});

describe('通用陪练 AI', () => {
  it('打不还手的对手：每种风格都能赢下比赛，并且全程没有超时、异常和非法输出', async () => {
    for (const [name, st] of Object.entries(GENERIC_STYLES)) {
      const { world, s1 } = await play(GENERIC, st, PASSIVE, {}, 3);
      expect(world.phase, name).toBe('matchEnd');
      expect(world.result?.winner, name).toBe(0);
      expect(s1, name).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    }
  }, 60_000);
  it('站在 P2 一侧也能赢（相对方向正确）', async () => {
    const { world } = await play(PASSIVE, {}, GENERIC, GENERIC_STYLES.pressure, 4);
    expect(world.result?.winner).toBe(1);
  }, 30_000);
  it('通用 AI 互打：整场无错误，同种子结果可复现', async () => {
    const a = await play(GENERIC, GENERIC_STYLES.pressure, GENERIC, GENERIC_STYLES.zoner, 5);
    const b = await play(GENERIC, GENERIC_STYLES.pressure, GENERIC, GENERIC_STYLES.zoner, 5);
    expect(a.world.phase).toBe('matchEnd');
    expect(a.s1).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    expect(a.s2).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
    expect(b.world.frame).toBe(a.world.frame);
    expect(b.world.wins).toEqual(a.world.wins);
  }, 60_000);
});

describe('通用 AI：当身的使用时机', () => {
  it('对手在近处放飞行道具时不用当身（当身接不住飞行道具），改为防御', async () => {
    const { createWorld } = await import('@arena/sim');
    const { EXTRA_MOVES } = await import('@arena/spec/testing');
    const { ObsHistory } = await import('../src/observe');
    const me = makeTestFighter('ctr', { '5SP': EXTRA_MOVES.counter });
    const p = await BrainPlayer.create(GENERIC, { side: 0, seed: 1 });
    live.push(p);
    expect(p.init(me, B, 0, { ...GENERIC_STYLES.counter, block: 1 })).toEqual({ ok: true });
    const w = createWorld(me, B, { startX: 500 });
    Object.assign(w.fighters[1], { mode: 'attack', move: '5SP', mf: 2 }); // 对手飞行道具前摇，距离 1000
    const h = new ObsHistory(0);
    const outs = [];
    for (let k = 0; k < 40; k++) { h.push(w); outs.push(p.input(w, h)); }
    expect(outs.some(o => o.buttons !== 0)).toBe(false);
    expect(outs.every(o => o.dir === 4)).toBe(true);
  });
});

import { BrainSandbox } from '../src/sandbox';
import { gameInfo } from '../src/movelist';
import { EXTRA_MOVES } from '@arena/spec/testing';

const STD_BODY = { height: 1000, arm: 1000, leg: 1000, wings: false, tail: false, hurtW: 600, hurtH: 1700, walkF: 40, throwRange: 900 };
/** 构造一帧观测（AI 单元测试共用） */
const base = (o: Record<string, unknown> = {}) => ({
  frame: 0, round: 1, timeLeft: 3000, delay: 10, distance: 2500, wallFront: 3000, wallBack: 3000, projectiles: [],
  self: { body: STD_BODY, x: -1250, y: 0, vx: 0, vy: 0, facing: 1, hp: 1000, meter: 0, mode: 'stand', move: null, phase: null, phaseFrame: 0, air: false, crouching: false, combo: 0, buff: null },
  opponent: { x: 1250, y: 0, vx: 0, vy: 0, facing: -1, hp: 1000, meter: 0, mode: 'stand', move: null, phase: null, phaseFrame: 0, air: false, crouching: false, combo: 0, buff: null },
  ...o,
});

describe('通用 AI：接近与指令投节奏', () => {
  async function sb(self = A, style: keyof typeof GENERIC_STYLES = 'pressure') {
    const s = await BrainSandbox.create(GENERIC, { seed: 3 });
    expect(s.init(gameInfo(self, B, 0, 10), GENERIC_STYLES[style])).toEqual({ ok: true });
    return s;
  }

  it('远处迎面的飞行道具不让 AI 停下防御', async () => {
    const s = await sb();
    const proj = [{ mine: false, x: 300, y: 1200, vx: -55, r: 140 }]; // 距自己 1550 u，约 28 帧后才到
    const dirs = Array.from({ length: 40 }, (_, k) => s.decide(base({ frame: k, projectiles: proj })).out.dir);
    expect(dirs.filter(d => d === 4)).toEqual([]);
    s.dispose();
  });
  it('快撞上的飞行道具仍会防御', async () => {
    const s = await sb();
    const proj = [{ mine: false, x: -950, y: 1200, vx: -55, r: 140 }]; // 距自己 300 u
    const dirs = Array.from({ length: 40 }, (_, k) => s.decide(base({ frame: k, projectiles: proj })).out.dir);
    expect(dirs.filter(d => d === 4).length).toBeGreaterThan(0);
    s.dispose();
  });
  it('远距离会用"5 6 5 6"冲刺接近', async () => {
    const s = await sb();
    const dirs = Array.from({ length: 300 }, (_, k) => s.decide(base({ frame: k, distance: 3500 })).out.dir).join('');
    expect(dirs).toContain('5656');
    s.dispose();
  });
  it('指令投两次尝试之间至少隔 90 帧', async () => {
    const s = await sb(makeTestFighter('g', { '2SP': EXTRA_MOVES.cgrab }));
    const frames: number[] = [];
    for (let k = 0; k < 300; k++) {
      const o = s.decide(base({ frame: k, distance: 600 }));
      if (o.out.dir === 2 && o.out.buttons === 4) frames.push(k);
    }
    expect(frames.length).toBeGreaterThan(0);
    for (let i = 1; i < frames.length; i++) expect(frames[i]! - frames[i - 1]!).toBeGreaterThanOrEqual(90);
    s.dispose();
  });
});

describe('陪练 AI 的针对性调整', () => {
  const LONG = makeTestFighter('long', {
    '5L': { def: { block: 'strike', attackParts: [{ from: 'foreArm_R', to: 'hand_R', radius: 100 }], damage: 40, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1 }, geo: { reach: 1500, y: 1250, r: 100, active: 3 } },
  });
  async function vs(opp: typeof A, style: keyof typeof GENERIC_STYLES = 'counter') {
    const s = await BrainSandbox.create(GENERIC, { seed: 9 });
    expect(s.init(gameInfo(A, opp, 0, 10), GENERIC_STYLES[style])).toEqual({ ok: true });
    return s;
  }
  const run = (s: Awaited<ReturnType<typeof vs>>, n: number, o: (k: number) => Record<string, unknown>) =>
    Array.from({ length: n }, (_, k) => s.decide(base({ frame: k, ...o(k) })).out);

  it('射程被压制时主动贴近（counter 风格原本在 1300 u 停住）', async () => {
    const s = await vs(LONG);
    const outs = run(s, 60, () => ({ distance: 1300 }));
    expect(outs.filter(o => o.dir === 6).length).toBeGreaterThan(30);
    s.dispose();
  });
  it('对手有当身时更常投', async () => {
    const withCtr = await vs(makeTestFighter('c', { '5SP': EXTRA_MOVES.counter }), 'pressure');
    const plain = await vs(makeTestFighter('p', { '5SP': null }), 'pressure');
    const g = (s: typeof withCtr) => run(s, 2000, () => ({ distance: 600 })).filter(o => o.buttons === 8).length; // 每帧投的概率 0.035 → 0.05，样本要够大
    expect(g(withCtr)).toBeGreaterThan(g(plain));
    withCtr.dispose(); plain.dispose();
  });
  it('对手有全身无敌技时，对手倒地期间只防不攻', async () => {
    const s = await vs(B, 'pressure'); // 测试角色的超必杀带全身无敌
    const down = { mode: 'knockdown', move: null, phase: null, phaseFrame: 5, air: false };
    const outs = run(s, 30, () => ({ distance: 800, opponent: { ...(base().opponent as object), ...down } }));
    expect(outs.every(o => o.dir === 4 && o.buttons === 0)).toBe(true);
    s.dispose();
  });
  it('在够不着的距离连续挨打后进入贴近模式', async () => {
    const s = await vs(B);
    const hp = (k: number) => (k < 5 ? 1000 : k < 10 ? 900 : 800);
    run(s, 15, k => ({ distance: 1800, self: { ...(base().self as object), hp: hp(k) } }));
    const outs = run(s, 60, k => ({ frame: 20 + k, distance: 1300, self: { ...(base().self as object), hp: 800 } }));
    expect(outs.filter(o => o.dir === 6).length).toBeGreaterThan(30);
    s.dispose();
  });
});

describe('通用 AI（rules-0.5）：按体型投、用下段扫腿', () => {
  const KNOBS = { ...GENERIC_STYLES.pressure, throwRate: 1, aggression: 1, block: 0, antiAir: 0, zoning: 0, jump: 0 };
  async function outputs(me: ReturnType<typeof makeTestFighter>, startX: number, opp?: Record<string, unknown>, knobs: Record<string, number> = KNOBS) {
    const { createWorld } = await import('@arena/sim');
    const { ObsHistory } = await import('../src/observe');
    const p = await BrainPlayer.create(GENERIC, { side: 0, seed: 7 });
    live.push(p);
    expect(p.init(me, B, 0, knobs)).toEqual({ ok: true });
    const w = createWorld(me, B, { startX });
    if (opp) Object.assign(w.fighters[1], opp);
    const h = new ObsHistory(0);
    const outs = [];
    for (let k = 0; k < 400; k++) { h.push(w); outs.push(p.input(w, h)); }
    return outs;
  }
  const sized = (o: { height?: number; arm?: number }) => {
    const body = toBody(o);
    return { ...makeTestFighter('sized'), body, stats: bodyStats(body) };
  };
  const G = 8, SP = 4;

  it('大个子长手臂（投技距离 1242）在 1000 处就会投；标准体型在同一距离不投', async () => {
    const big = await outputs(sized({ height: 1.2, arm: 1.15 }), 500);
    const std = await outputs(makeTestFighter('std'), 500);
    expect(big.some(o => (o.buttons & G) !== 0)).toBe(true);
    expect(std.some(o => (o.buttons & G) !== 0)).toBe(false);
  });
  it('小个子短手臂（投技距离 688）在 700 处不投（旧版用统一的 900 会投）', async () => {
    const small = await outputs(sized({ height: 0.85, arm: 0.9 }), 350);
    expect(small.some(o => (o.buttons & G) !== 0)).toBe(false);
  });

  const SWEEP = { def: { block: 'strike', attackParts: [{ from: 'shin_R', to: 'foot_R', r: 100 }], damage: 60, hitstun: 20, blockstun: 16, guard: 'low', knockdown: 'hard', pushback: 500, juggle: 1 }, geo: { reach: 1100, y: 150, r: 100, active: 3 } } as never;
  const NO_THROW = { ...KNOBS, throwRate: 0 };
  it('有下段击倒技 6SP 时，对手站着、在它的射程内，会出扫腿（前 + SP）', async () => {
    const me = makeTestFighter('sw', { '6SP': SWEEP });
    const outs = await outputs(me, 500, undefined, NO_THROW);
    expect(outs.some(o => o.dir === 6 && o.buttons === SP)).toBe(true);
  });
  it('对手蹲着时不出扫腿', async () => {
    const me = makeTestFighter('sw', { '6SP': SWEEP });
    const outs = await outputs(me, 500, { mode: 'crouch' }, NO_THROW);
    expect(outs.some(o => o.buttons === SP)).toBe(false);
  });
  it('标准的 6SP（突进）不被当作牵制招', async () => {
    const outs = await outputs(makeTestFighter('std'), 500, undefined, NO_THROW);
    expect(outs.some(o => o.dir === 6 && o.buttons === SP)).toBe(false);
  });
});
