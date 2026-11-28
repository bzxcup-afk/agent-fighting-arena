import { describe, it, expect } from 'vitest';
import { makeTestPack } from '@arena/spec/testing';
import { keyFrames, overlayAt } from '../src/overlay';

const b = makeTestPack().frames.moves['5L']!;

describe('预览叠加圆', () => {
  it('前摇最后一帧只有受击延伸；第一个生效帧有攻击圆', () => {
    expect(overlayAt(b, b.startup).every(c => c.kind === 'hurtExt')).toBe(true);
    const a = overlayAt(b, b.startup + 1);
    expect(a.filter(c => c.kind === 'hit')).toEqual(b.hit[0]!.map(c => ({ kind: 'hit', ...c })));
  });
  it('收招段没有攻击圆', () => {
    expect(overlayAt(b, b.startup + b.active + 1).some(c => c.kind === 'hit')).toBe(false);
  });
  it('关键帧：前摇末、生效首、生效末、收招中段，且在范围内', () => {
    const total = b.startup + b.active + b.recovery;
    const k = keyFrames(b);
    expect(k[0]).toBe(b.startup);
    expect(k[1]).toBe(b.startup + 1);
    expect(k.every(f => f >= 1 && f <= total)).toBe(true);
    expect(new Set(k).size).toBe(k.length);
  });
});
