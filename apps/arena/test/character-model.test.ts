import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { actionOptions, characterHeader, fightHref, orderBody } from '../src/character-model';
import type { RosterItem } from '../src/duel-roster';
import { moveRows } from '../src/work-model';

const item = (o: Partial<RosterItem>): RosterItem => ({
  key: 'k', entry: { id: 'k', files: [] }, name: 'N', model: null, group: 'G', label: 'N', source: null, dedupe: false, origId: 'k', campaign: null, ...o,
});

describe('角色页', () => {
  it('动作列表：待机在前，只列存在的招式槽，再列其他公共动作', () => {
    const lengths = { idle: 40, walk_f: 30, move_5L: 20, move_5H: 28, hit: 12 };
    expect(actionOptions(lengths, ['5L', '5H', '2L'])).toEqual([
      { value: 'idle', label: '待机' },
      { value: 'move_5L', label: '5L' },
      { value: 'move_5H', label: '5H' },
      { value: 'walk_f', label: 'walk_f' },
      { value: 'hit', label: 'hit' },
    ]);
  });
  it('本地角色头部：出处"本地"，没有得分和作品页链接', () => {
    expect(characterHeader(item({ name: '纸鹤' }), null)).toEqual({ name: '纸鹤', model: null, host: null, source: '本地', rate: null, cost: null, workHref: null });
  });
  it('战役作品头部：得分率、成本、作品页链接', () => {
    const work = { name: '雷虎', author: { model: 'deepseek-v4.1-flash', host: 'opencode' }, own: { rate: 0.5 }, cost: { total: 98, budget: 100 } } as never;
    const h = characterHeader(item({ name: '雷虎', source: 's1-champion v2', campaign: { name: 's1-champion', v: 2 }, origId: 'ds-a1' }), work);
    expect(h).toMatchObject({ model: 'deepseek-v4.1-flash', host: 'opencode', source: 's1-champion v2', rate: 0.5, cost: '98 / 100' });
    expect(h.workHref).toContain('campaign=s1-champion');
    expect(h.workHref).toContain('entry=ds-a1');
  });
  it('战役作品头部的模型名用对战台条目里的（参赛配置），不用角色自报的', () => {
    const work = { name: '断潮', author: { model: 'GPT-6', host: 'Codex' }, own: { rate: 0.7 }, cost: null } as never;
    const h = characterHeader(item({ name: '断潮', model: 'gpt-6.1-terra · xhigh', campaign: { name: 's2-champion', v: 3 }, origId: 'cx-a1' }), work);
    expect(h.model).toBe('gpt-6.1-terra · xhigh');
  });
  it('"用它对战"链接', () => expect(fightHref('c:a')).toBe('?mode=fight&p1=c%3Aa'));
  it('没有使用统计、没有成本（本地角色）时招式表只出帧数据', () => {
    const def = makeTestFighter('t');
    const rows = moveRows(def, null, null);
    expect(rows.length).toBe(Object.keys(def.moves).length + 1);
    expect(rows.every(r => r.uses === null && r.cost === null && r.flags.length === 0)).toBe(true);
  });
});

describe('orderBody', () => {
  it('去掉 frontmatter 与 HTML 注释，CRLF 也行', () => {
    expect(orderBody('---\r\nid: a\r\n---\r\n## 招式\r\n<!-- 提示 -->\r\n- 掌心雷\r\n')).toBe('## 招式\n\n- 掌心雷');
  });
  it('没填内容的节（只剩标题）不显示，与任务说明一致', () => {
    expect(orderBody('## 招式\n- 上勾拳\n\n## 外形\n<!-- 提示 -->\n\n## 其他\n')).toBe('## 招式\n- 上勾拳');
  });
  it('UTF-8 BOM 也能去掉 frontmatter', () => {
    expect(orderBody('\uFEFF---\nid: a\n---\n## 招式\n- 掌心雷\n')).toBe('## 招式\n- 掌心雷');
  });
  it('没有 frontmatter 时原样（去注释、修剪）', () => {
    expect(orderBody('  ## 外形\n瘦高 ')).toBe('## 外形\n瘦高');
  });
});

