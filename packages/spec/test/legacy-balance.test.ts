import { describe, expect, it } from 'vitest';
import { BAL_3, BAL_4 } from '../src/balance';
import { makeTestPack } from '../src/testing';
import { compileLegacyFighter } from '../src/validate';

describe('compileLegacyFighter 只记来源版本', () => {
  // PACK_MOVES 在 bal-4 下也不超预算：能通过 bal-4 不等于是按 bal-4 做的
  const pack = makeTestPack({}, BAL_3);

  it('来源不明时 balance 留空（rules-0.7 下按旧角色补帧），即使能通过 bal-4', () => {
    expect(compileLegacyFighter('x', pack.moves, pack.frames).balance).toBeUndefined();
  });

  it('给了来源版本就记它', () => {
    expect(compileLegacyFighter('x', pack.moves, pack.frames, 'bal-3').balance).toBe('bal-3');
    const p4 = makeTestPack({}, BAL_4);
    expect(compileLegacyFighter('x', p4.moves, p4.frames, 'bal-4').balance).toBe('bal-4');
  });
});
