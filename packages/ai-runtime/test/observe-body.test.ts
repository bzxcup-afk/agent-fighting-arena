// packages/ai-runtime/test/observe-body.test.ts
import { describe, it, expect } from 'vitest';
import { bodyStats, toBody } from '@arena/spec';
import { createWorld } from '@arena/sim';
import { ObsHistory } from '../src/observe';
import { makeTestFighter as testFighter } from '@arena/spec/testing';

describe('观测里的体型', () => {
  it('双方都带体型与推出的关键属性（对手的体型不受延迟影响也无妨：体型不变）', () => {
    const body = toBody({ height: 1.2, tail: true });
    const big = { ...testFighter('big'), body, stats: bodyStats(body) };
    const w = createWorld(big, testFighter('std'));
    const o = new ObsHistory(10);
    o.push(w);
    const obs = o.observe(w, 1);
    expect(obs.opponent.body).toEqual({ height: 1200, arm: 1000, leg: 1000, wings: false, tail: true, hurtW: 720, hurtH: 2040, walkF: 33, throwRange: 1080 });
    expect(obs.self.body.height).toBe(1000);
  });
});
