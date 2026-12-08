import { afterEach, describe, it, expect } from 'vitest';
import { createWorld, runMatch, type RulesId } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { BrainPlayer, brainInputs } from '../src/player';
import { ObsHistory } from '../src/observe';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
const live: BrainPlayer[] = [];
afterEach(() => { while (live.length) live.pop()!.dispose(); });
async function player(src: string, side: 0 | 1, seed = 1, rules?: RulesId) {
  const p = await BrainPlayer.create(src, { side, seed });
  live.push(p);
  expect(p.init(side === 0 ? A : B, side === 0 ? B : A, 10, {}, rules)).toEqual({ ok: true });
  return p;
}

describe('BrainPlayer', () => {
  it('相对方向按自己的朝向换算成屏幕方向', async () => {
    const fwd = `export function decide(){ return { dir: 6 }; }`;
    const p1 = await player(fwd, 0);
    const p2 = await player(fwd, 1);
    const w = createWorld(A, B);
    const h = new ObsHistory(10);
    h.push(w);
    expect(p1.input(w, h).dir).toBe(6); // P1 朝右：前 = 屏幕右
    expect(p2.input(w, h).dir).toBe(4); // P2 朝左：前 = 屏幕左
  });
  it('init 收到自己的侧别和双方招式表', async () => {
    const p = await player(`let ok = false; export function init(i){ ok = i.side === 1 && i.self.id === 'b' && i.opponent.id === 'a' && !!i.self.moves['5L']; }
      export function decide(){ return { dir: ok ? 6 : 4 }; }`, 1);
    const w = createWorld(A, B);
    const h = new ObsHistory(10);
    h.push(w);
    expect(p.input(w, h).dir).toBe(4); // 相对 6 → P2 朝左 → 屏幕 4
  });
  it('新招式数据能穿过沙箱，只有 rules-0.6 提供中跳', async () => {
    const script = `let dir = 5;
      export function init(i) {
        if (i.jumps.jump.air.length !== 40 || !i.opponent.moves['5SP'].projectile.evade.jump || !i.opponent.moves['2SP'].zone.length) return;
        if (i.rulesVersion === 'rules-0.5' && i.jumps.hop === null) dir = 4;
        if (i.rulesVersion === 'rules-0.6' && i.jumps.hop.air.length === 28) dir = 6;
      }
      export function decide() { return {dir}; }`;
    const w = createWorld(A, B);
    const hist = new ObsHistory(10);
    hist.push(w);
    const p5 = await player(script, 0);
    const p6 = await player(script, 0, 1, 'rules-0.6');
    expect(p5.input(w, hist).dir).toBe(4);
    expect(p6.input(w, hist).dir).toBe(6);
  });
  it('同一份源码的两个实例各有各的 memory 和随机数', async () => {
    const src = `export function decide(o, mem, st, rng){ mem.n = (mem.n || 0) + 1; return { dir: mem.n === 1 ? 1 + rng.int(9) : 5 }; }`;
    const a = await player(src, 0, 42);
    const b = await player(src, 1, 42);
    const w = createWorld(A, B);
    const h = new ObsHistory(10);
    h.push(w);
    const da = a.input(w, h).dir;
    a.input(w, h);
    const db = b.input(w, h).dir; // b 的第一帧：不受 a 已经调用两次的影响
    expect(db).not.toBe(5);
    expect(a.stats.frames).toBe(2);
    expect(b.stats.frames).toBe(1);
    // 两侧种子不同（mixSeed(seed, side+1)），首帧方向一般不同；至少要能各自独立给出
    expect([da, db].every(d => d >= 1 && d <= 9)).toBe(true);
  });
});

describe('brainInputs', () => {
  it('驱动 runMatch：一方一直前进，最终两人相遇', async () => {
    const p1 = await player(`export function decide(){ return { dir: 6 }; }`, 0);
    const p2 = await player(`export function decide(){ return { dir: 5 }; }`, 1);
    const { source } = brainInputs([p1, p2], 10);
    const { world } = runMatch(A, B, source, { maxFrames: 200 });
    expect(world.fighters[0].x).toBeGreaterThan(-1500 + 1000);
  });
  it('同样的 AI 和种子跑两遍，回放完全一致', async () => {
    const src = `export function decide(o, m, s, rng){ return { dir: 1 + rng.int(9), buttons: rng.chance(0.1) ? ['L'] : [] }; }`;
    const once = async () => {
      const ps = [await player(src, 0, 9), await player(src, 1, 9)] as const;
      return runMatch(A, B, brainInputs(ps, 10).source, { maxFrames: 600 }).replay;
    };
    const r1 = await once();
    const r2 = await once();
    expect(r2.inputs).toEqual(r1.inputs);
    expect(r2.checkpoints).toEqual(r1.checkpoints);
  });
});
