import { describe, it, expect } from 'vitest';
import { campaignBase, fighterBase, pickVersion } from '../src/load';

describe('fighterBase', () => {
  it('普通角色在 /fighters/<id>/；战役作品用条目里的 base', () => {
    expect(fighterBase({ id: 'paper-crane', files: [] })).toBe('/fighters/paper-crane/');
    expect(fighterBase({ id: 'anchor-silk-fox', files: [], base: '/campaigns/p2-first/v1/fighters/anchor-silk-fox/' })).toBe('/campaigns/p2-first/v1/fighters/anchor-silk-fox/');
  });
});

describe('战役版本', () => {
  const vs = [1, 3, 2].map(v => ({ v, id: `id${v}`, publishedAt: '2026-11-29T00:00:00.000Z', publisher: null }));
  it('campaignBase：/campaigns/<名>/v<N>/', () => {
    expect(campaignBase({ name: 'p2-first', v: 3 })).toBe('/campaigns/p2-first/v3/');
  });
  it('pickVersion：不指定取最新；接受 "2" 和 "v2"', () => {
    expect(pickVersion(vs, null)).toBe(3);
    expect(pickVersion(vs, '')).toBe(3);
    expect(pickVersion(vs, '2')).toBe(2);
    expect(pickVersion(vs, 'v2')).toBe(2);
  });
  it('pickVersion：版本不存在时报错并列出现有版本；一个版本都没有时也报错', () => {
    expect(() => pickVersion(vs, '9')).toThrow(/没有版本 9（现有 v1、v2、v3）/);
    expect(() => pickVersion([], null)).toThrow(/还没有发布/);
  });
});
