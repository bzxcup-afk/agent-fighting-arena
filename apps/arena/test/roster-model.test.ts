import { describe, it, expect } from 'vitest';
import { characterHref, rosterCardsHtml } from '../src/roster-model';
import type { RosterItem } from '../src/duel-roster';

const item = (o: Partial<RosterItem>): RosterItem => ({
  key: 'k', entry: { id: 'k', files: [] }, name: 'N', model: null, group: 'G', label: 'N', source: null, dedupe: false, origId: 'k', campaign: null, ...o,
});

describe('角色首页卡片', () => {
  it('角色链接里的键要编码（战役键带冒号）', () => {
    expect(characterHref('s1-champion:ds-a1')).toBe('?mode=character&key=s1-champion%3Ads-a1');
  });
  it('分组标题、卡片名、模型、出处；本地角色写"本地"；转义', () => {
    const h = rosterCardsHtml([
      { group: 'S1 正式参赛', items: [item({ key: 's1-champion:a', name: '雷虎', model: 'deepseek-v4.1-flash', source: 's1-champion v2 · rules-0.5' })] },
      { group: '参考 · 本地', items: [item({ key: 'crane', name: '<纸鹤>' })] },
    ]);
    expect(h).toContain('<h2>S1 正式参赛</h2>');
    expect(h).toContain('href="?mode=character&amp;key=s1-champion%3Aa"');
    expect(h).toContain('雷虎');
    expect(h).toContain('deepseek-v4.1-flash');
    expect(h).toContain('s1-champion v2 · rules-0.5');
    expect(h).toContain('&lt;纸鹤&gt;');
    expect(h).toMatch(/&lt;纸鹤&gt;[\s\S]*本地/);
  });
  it('没有模型就不显示模型行', () => {
    expect(rosterCardsHtml([{ group: 'G', items: [item({})] }])).not.toContain('class="model"');
  });
});
