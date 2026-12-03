import { createWorld, moveOf, type SimEvent, type World } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';

const fresh = (): World => createWorld(makeTestFighter('a'), makeTestFighter('b'));

/** 带指定事件的世界（直接写 w.events，不跑模拟） */
export function worldWithEvents(events: SimEvent[]): World {
  const w = fresh();
  w.events = events;
  return w;
}

/** P1 在大招第 1 帧 */
export function superStartWorld(): World {
  const w = fresh();
  const a = w.fighters[0];
  a.mode = 'attack'; a.move = 'super'; a.mf = 1;
  return w;
}

/** P1 处于该招式第一个生效帧（mf = startup + 1），非顿帧 */
export function activeStartWorld(slot: string): World {
  const w = fresh();
  const a = w.fighters[0];
  a.mode = 'attack'; a.move = slot as typeof a.move; a.mf = 1;
  a.mf = moveOf(a)!.startup + 1;
  w.hitstop = 0;
  return w;
}
