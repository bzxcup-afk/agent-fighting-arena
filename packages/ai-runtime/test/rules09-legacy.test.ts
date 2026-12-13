import { expect, it } from 'vitest';
import { BAL_5, type MoveDef } from '@arena/spec';
import { DUMMY_MOVES, makeTestFighter } from '@arena/spec/testing';
import { fighterForRules } from '@arena/sim';
import { gameInfo } from '../src/movelist';

const up = { def: { ...DUMMY_MOVES['2SP'].def, invuln: { kind: 'all', frames: 22 }, antiAir: { rise: 500 } } as MoveDef, geo: { ...DUMMY_MOVES['2SP'].geo, extraStartup: 14 } };

it('AI 看到的是补正后的招式', () => {
  const f = { ...makeTestFighter('old', { '2SP': up }, BAL_5), balance: 'bal-5' };
  const info = gameInfo(f, makeTestFighter('p2'), 0, 10, 'rules-0.9');
  const m = fighterForRules(f, 'rules-0.9').moves['2SP']!;
  expect(info.self.moves['2SP']!.recovery).toBe(m.recovery);
});
