import { afterEach, describe, it, expect } from 'vitest';
import { runMatch } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { BrainPlayer, brainInputs } from '../src/player';
import { GENERIC_KNOBS, GENERIC_STYLES } from '../src/styles';
import { readGenericBrain } from '../src/node';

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
