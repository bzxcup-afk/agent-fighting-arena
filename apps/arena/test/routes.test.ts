import { describe, it, expect } from 'vitest';
import { navCollapsed, navCurrent, navHtml, NAV, pageTitle, routeOf } from '../src/routes';

const q = (s: string) => new URLSearchParams(s);

describe('routeOf', () => {
  it('不带 mode → 角色首页', () => expect(routeOf(q(''))).toBe('roster'));
  it('新 mode', () => {
    for (const m of ['roster', 'character', 'fight', 'ladder'] as const) expect(routeOf(q(`mode=${m}`))).toBe(m);
  });
  it('旧 mode 都保留，duel 进对战页', () => {
    for (const m of ['board', 'work', 'blind', 'replay', 'preview', 'local', 'cpu', 'watch'] as const) expect(routeOf(q(`mode=${m}`))).toBe(m);
    expect(routeOf(q('mode=duel'))).toBe('fight');
  });
  it('未知 mode 报错并列出可用的', () => expect(() => routeOf(q('mode=xyz'))).toThrow(/未知模式 "xyz".*fight/));
});

describe('导航', () => {
  it('五项，顺序固定', () => expect(NAV.map(n => n.label)).toEqual(['角色', '对战', '赛事', '天梯', '回放']));
  it('子页面高亮所属导航项', () => {
    expect(navCurrent('character')).toBe('roster');
    expect(navCurrent('work')).toBe('board');
    expect(navCurrent('blind')).toBe('board');
    expect(navCurrent('local')).toBe('fight');
    expect(navCurrent('preview')).toBeNull();
  });
  it('navHtml 标出当前项、带标题', () => {
    const h = navHtml('fight');
    expect(h).toContain('Agent 格斗台');
    expect(h).toMatch(/<a class="cur" href="\?mode=fight">对战<\/a>/);
    expect(h.match(/class="cur"/g)).toHaveLength(1);
  });
  it('标签页标题跟着页面走', () => {
    expect(pageTitle('roster')).toBe('角色 · Agent 格斗台');
    expect(pageTitle('fight')).toBe('对战 · Agent 格斗台');
    expect(pageTitle('ladder')).toBe('天梯 · Agent 格斗台');
    expect(pageTitle('work')).toBe('赛事 · Agent 格斗台');
    expect(pageTitle('preview')).toBe('Agent 格斗台');
  });
  it('有对局画面的页面导航收起（不挡 HUD）：回放、实时对局、旧 local/cpu/watch', () => {
    const c = (s: string) => navCollapsed(routeOf(q(s)), q(s));
    expect(c('mode=replay')).toBe(true);
    expect(c('mode=fight&live=1')).toBe(true);
    expect(c('mode=local')).toBe(true);
    expect(c('mode=watch')).toBe(true);
    expect(c('mode=fight')).toBe(false);
    expect(c('')).toBe(false);
    expect(c('mode=board')).toBe(false);
  });
});
