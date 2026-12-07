import { makeTestFighter } from '@arena/spec/testing';
import type { CompiledFighter } from '@arena/spec';
import { BTN, type Button, type FrameInput } from '../src/input';
import { createWorld } from '../src/world';
import { step } from '../src/step';
import type { World } from '../src/types';

/** 构造一帧输入：dir 是屏幕绝对方向（P1 朝右，所以 P1 的"后"是 4；P2 朝左，P2 的"后"是 6） */
export const IN = (dir = 5, ...btns: Button[]): FrameInput => ({ dir, buttons: btns.reduce((m, b) => m | BTN[b], 0) });
export const N = IN();

export const duel = (startX = 1500, p1: CompiledFighter = makeTestFighter('p1'), p2: CompiledFighter = makeTestFighter('p2')): World =>
  createWorld(p1, p2, { startX });

export function run(w: World, n: number, p1: FrameInput = N, p2: FrameInput = N): void {
  for (let k = 0; k < n; k++) step(w, [p1, p2]);
}

export function until(w: World, pred: (w: World) => boolean, p1: FrameInput = N, p2: FrameInput = N, limit = 600): number {
  for (let k = 1; k <= limit; k++) {
    step(w, [p1, p2]);
    if (pred(w)) return k;
  }
  throw new Error('until: 条件在限制帧数内没有满足');
}

export const hitEvent = (w: World) => w.events.some(e => e.type === 'hit');
export const blockEvent = (w: World) => w.events.some(e => e.type === 'block');

export const duel6 = (startX = 1500, p1: CompiledFighter = makeTestFighter('p1'), p2: CompiledFighter = makeTestFighter('p2')): World =>
  createWorld(p1, p2, { startX, rules: 'rules-0.6' });
