import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { runMatch, playReplay, hashWorld, type InputSource, type FrameInput } from '../src/index';
import { duel } from './helpers';

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
}
function randomSource(seed: number): InputSource {
  const r = lcg(seed);
  const one = (): FrameInput => {
    const v = r();
    return { dir: 1 + (v % 9), buttons: (v >>> 8) % 100 < 15 ? (v >>> 16) & 15 : 0 };
  };
  return () => [one(), one()];
}
const P1 = makeTestFighter('p1');
const P2 = makeTestFighter('p2');

describe('确定性', () => {
  it('同一输入跑两次，每个检查点的哈希都一致', () => {
    const a = runMatch(P1, P2, randomSource(7), { maxFrames: 3000 });
    const b = runMatch(P1, P2, randomSource(7), { maxFrames: 3000 });
    expect(a.replay.checkpoints).toEqual(b.replay.checkpoints);
    expect(a.replay.checkpoints.length).toBeGreaterThan(1);
  });
  it('不同输入得到不同的结果', () => {
    const a = runMatch(P1, P2, randomSource(7), { maxFrames: 3000 });
    const b = runMatch(P1, P2, randomSource(8), { maxFrames: 3000 });
    expect(a.replay.checkpoints.at(-1)).not.toBe(b.replay.checkpoints.at(-1));
  });
  it('回放能逐个检查点复现原对局', () => {
    const a = runMatch(P1, P2, randomSource(11), { maxFrames: 3000 });
    const r = playReplay(P1, P2, JSON.parse(JSON.stringify(a.replay)));
    expect(r.checkpoints).toEqual(a.replay.checkpoints);
  });
  it('随机对局在帧数上限内能正常结束', () => {
    const a = runMatch(P1, P2, randomSource(3), { maxFrames: 40000 });
    expect(a.world.phase).toBe('matchEnd');
  });
  it('回放的角色 id 不一致时拒绝回放', () => {
    const a = runMatch(P1, P2, randomSource(1), { maxFrames: 60 });
    expect(() => playReplay(P2, P1, a.replay)).toThrow(/角色/);
  });
  it('哈希会随状态变化', () => {
    const w = duel();
    const h = hashWorld(w);
    w.fighters[0].x += 1;
    expect(hashWorld(w)).not.toBe(h);
  });
  it('金样回放：规则改动导致结果变化时，这个快照会报警', () => {
    const a = runMatch(P1, P2, randomSource(42), { maxFrames: 1200 });
    expect(a.replay.checkpoints).toMatchSnapshot();
  });
});
