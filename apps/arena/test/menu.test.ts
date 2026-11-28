import { describe, it, expect } from 'vitest';
import { menuUrl } from '../src/menu';

const base = { mode: 'watch', p1: 'a', p2: 'b', p1brain: 'self', p2brain: 'self', seed: '' };

describe('menuUrl', () => {
  it('在战役页面里打开菜单：链接保留 campaign，角色仍从战役目录加载', () => {
    expect(new URLSearchParams(menuUrl({ ...base, campaign: 'p2-first' })).get('campaign')).toBe('p2-first');
  });
  it('普通页面：不带 campaign', () => {
    expect(new URLSearchParams(menuUrl(base)).has('campaign')).toBe(false);
  });
});
