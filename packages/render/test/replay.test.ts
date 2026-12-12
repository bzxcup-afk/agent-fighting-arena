import { describe, it, expect } from 'vitest';
import { createWorld, hashWorld, runMatch, step, unpackInput, type FrameInput, type InputSource } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { ReplayPlayer } from '../src/replay';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
function randomSource(seed: number): InputSource {
  let s = seed >>> 0;
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
  const one = (): FrameInput => { const v = r(); return { dir: 1 + (v % 9), buttons: (v >>> 8) % 100 < 20 ? (v >>> 16) & 15 : 0 }; };
  return () => [one(), one()];
}
const { replay } = runMatch(A, B, randomSource(9), { maxFrames: 2000 });
function hashAt(n: number): string {
  const w = createWorld(A, B, { startX: replay.startX });
  for (let i = 0; i < n; i++) step(w, [unpackInput(replay.inputs[i]![0]), unpackInput(replay.inputs[i]![1])]);
  return hashWorld(w);
}

describe('ReplayPlayer', () => {
  it('跳转到长硬直的第 55 步仍能静默找回受击事件和终局哈希', () => {
    const a = makeTestFighter('a'), b = makeTestFighter('b');
    a.moves['5L']!.hitstun = 60;
    const { replay: long } = runMatch(a,b,i => [
      {dir:5,buttons:i.frame === 0 ? 1 : 0},{dir:5,buttons:0},
    ],{startX:350,maxFrames:120});
    const player = new ReplayPlayer(a,b,long,10);
    const first = player.timeline.find(e => e.event.type === 'hit')!;
    const target = first.frame + 55;
    player.seek(target);
    expect(player.w.fighters[1].mode).toBe('hitstun');
    const expected = hashWorld(player.w);
    const seen: number[] = [];
    player.seekWithEffects(target, { reset() {}, onStep: (w,silent) => {
      expect(silent).toBe(true);
      if (w.events.some(e => e.type === 'hit')) seen.push(w.frame);
    } });
    expect(seen).toEqual([first.frame]);
    expect(hashWorld(player.w)).toBe(expected);
    expect(player.mismatch).toBeNull();
  });
  it('按记录的 rules-0.6 重放，拖动后保留规则版本', () => {
    const { replay: replay6, world } = runMatch(A, B, randomSource(9), { maxFrames: 400, rules: 'rules-0.6' });
    const player = new ReplayPlayer(A, B, replay6);
    expect(player.mismatch).toBeNull();
    player.seek(player.length);
    expect(player.w.rules).toBe('rules-0.6');
    expect(hashWorld(player.w)).toBe(hashWorld(world));
  });
  it('核对检查点：一致时 mismatch 为 null', () => {
    const p = new ReplayPlayer(A, B, replay, 300);
    expect(p.mismatch).toBeNull();
    expect(p.length).toBe(replay.inputs.length);
    expect(p.pos).toBe(0);
  });
  it('任意位置 seek 的状态，等于从头播到该帧（含往回拖、快照边界）', () => {
    const p = new ReplayPlayer(A, B, replay, 300);
    for (const n of [0, 1, 299, 300, 301, 1234, 600, 5, replay.inputs.length]) {
      p.seek(n);
      expect(p.pos, `seek ${n}`).toBe(n);
      expect(hashWorld(p.w), `seek ${n}`).toBe(hashAt(n));
    }
  });
  it('拖动之后接着逐帧播放也一致；快照没有被播放改动', () => {
    const p = new ReplayPlayer(A, B, replay, 300);
    p.seek(600);
    for (let k = 0; k < 50; k++) p.stepForward();
    expect(hashWorld(p.w)).toBe(hashAt(650));
    p.seek(600);
    expect(hashWorld(p.w)).toBe(hashAt(600));
  });
  it('到末尾时 stepForward 返回 false', () => {
    const p = new ReplayPlayer(A, B, replay);
    p.seek(p.length);
    expect(p.stepForward()).toBe(false);
  });
  it('时间线按帧排序，能找到上一个 / 下一个事件', () => {
    const p = new ReplayPlayer(A, B, replay);
    const hits = p.timeline.filter(t => t.event.type === 'hit' || t.event.type === 'block');
    expect(hits.length).toBeGreaterThan(0);
    expect(p.timeline.map(t => t.frame)).toEqual([...p.timeline.map(t => t.frame)].sort((x, y) => x - y));
    const first = hits[0]!.frame;
    expect(p.nextEventFrame(0, ['hit', 'block'])).toBe(first);
    expect(p.prevEventFrame(first, ['hit', 'block'])).toBeNull();
    expect(p.eventsUpTo(first, ['hit', 'block']).at(-1)!.frame).toBe(first);
  });
  it('检查点被篡改：报出第一个不一致的下标', () => {
    const bad = { ...replay, checkpoints: replay.checkpoints.map((c, i) => (i === 3 ? 'deadbeef' : c)) };
    expect(new ReplayPlayer(A, B, bad).mismatch).toBe(3);
  });
  it('记下每帧双方血量与每局结束的帧号', () => {
    const p = new ReplayPlayer(A, B, replay);
    expect(p.hp).toHaveLength(p.length);
    p.seek(p.length);
    expect(p.hp.at(-1)).toEqual([p.w.fighters[0].hp, p.w.fighters[1].hp]);
    p.seek(1);
    expect(p.hp[0]).toEqual([p.w.fighters[0].hp, p.w.fighters[1].hp]);
    expect(p.roundEnds).toEqual(p.timeline.filter(t => t.event.type === 'round_end').map(t => t.frame));
  });
});
