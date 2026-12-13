import { expect, it } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { R09 } from '@arena/sim';
import { gameInfo } from '../src/movelist';

it('rules-0.9 下 AI 看到新的规则调优数值；0.8 不变', () => {
  const a = makeTestFighter('a'), b = makeTestFighter('b');
  const g9 = gameInfo(a, b, 0, 10, 'rules-0.9');
  expect(g9.rules.chipPct).toBe(R09.chip.specialPct);
  expect(g9.defense!.pushblock).toEqual(R09.pushblock);
  expect(g9.rules.tuning).toBeDefined();
  const g8 = gameInfo(a, b, 0, 10, 'rules-0.8');
  expect(g8.rules.chipPct).toBe(10);
  expect(g8.rules.tuning).toBeUndefined();
});
