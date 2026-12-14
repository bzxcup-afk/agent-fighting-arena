import { expect, it } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { createWorld, R091 } from '@arena/sim';
import { gameInfo } from '../src/movelist';
import { fighterObs } from '../src/observe';

it('rules-0.9.1 下 AI 拿到起身保护帧数；0.9 没有这个字段', () => {
  const a = makeTestFighter('a'), b = makeTestFighter('b');
  expect(gameInfo(a, b, 0, 10, 'rules-0.9.1').defense!.wakeGuard).toBe(R091.wakeGuard);
  expect(gameInfo(a, b, 0, 10, 'rules-0.9').defense).not.toHaveProperty('wakeGuard');
});

it('观测里的 wakeGuard 只在 rules-0.9.1 出现，是剩余保护帧数', () => {
  const w = createWorld(makeTestFighter('a'), makeTestFighter('b'), { rules: 'rules-0.9.1' });
  w.fighters[0].wakeLeft = 7;
  expect(fighterObs(w.fighters[0]).wakeGuard).toBe(7);
  expect(fighterObs(w.fighters[1]).wakeGuard).toBe(0);
  const old = createWorld(makeTestFighter('a'), makeTestFighter('b'), { rules: 'rules-0.9' });
  expect(fighterObs(old.fighters[0])).not.toHaveProperty('wakeGuard');
});
