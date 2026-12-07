import { describe, expect, it } from 'vitest';
import { shotUrl } from '../src/blind-shots';

describe('shotUrl', () => {
  it('不传 look 时地址与以前相同', () => {
    expect(shotUrl('http://x', 's2', 'a/b', 'hero')).toBe('http://x/?mode=preview&blind=s2&p1=a%2Fb&view=hero&clean=1');
  });
  it('传 look 时追加 &look=', () => {
    expect(shotUrl('http://x', 's2', 'a', 'hero', 'pbr')).toMatch(/&look=pbr$/);
  });
});
