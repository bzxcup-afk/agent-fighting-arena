import { describe, it, expect } from 'vitest';
import { buildRoster, campaignItems, customItems, G_CUSTOM, groupRoster, localItems, modelFamily, type CampaignWork } from '../src/duel-roster';
import { duelUrl } from '../src/duel-model';

const entry = (id: string, base?: string) => ({ id, files: ['manifest.json', 'brain.js'], ...(base ? { base } : {}) });
const work = (o: Partial<CampaignWork> & { entryId: string }): CampaignWork => ({ kind: 'entry', name: '角色', author: { model: 'm', host: 'h' }, attempt: 1, contestant: 'm@h', ...o });

describe('本地角色', () => {
  const items = localItems(
    [entry('paper-crane'), entry('spar-zoner'), entry('iron-tide')],
    new Map([['spar-zoner', { name: '灯笼术士' }], ['iron-tide', { name: '铁潮 · 黑濑', author: { model: 'GPT-6', host: 'Codex' } }]]),
  );
  it('有作者模型的按模型分组；陪练、公共角色各一组；没有清单的用 id 当名字', () => {
    expect(items.map(i => [i.key, i.group, i.name])).toEqual([
      ['paper-crane', '公共角色', 'paper-crane'], ['spar-zoner', '陪练', '灯笼术士'], ['iron-tide', 'GPT', '铁潮 · 黑濑'],
    ]);
  });
  it('本地角色的键就是 id，加载条目不变', () => {
    expect(items[0]!.entry).toEqual(entry('paper-crane'));
  });
});

describe('战役作品', () => {
  const es = [entry('deepseek-x-a1', '/c/deepseek-x-a1/'), entry('anchor-fox', '/c/anchor-fox/'), entry('baseline-zoner', '/c/baseline-zoner/')];
  const ws = [
    work({ entryId: 'deepseek-x-a1', name: '天牙', author: { model: 'deepseek-v4.1-flash', host: 'opencode' }, attempt: 1 }),
    work({ entryId: 'anchor-fox', kind: 'anchor', name: '银狐', author: { model: 'claude', host: 'x' }, attempt: null, contestant: null }),
    work({ entryId: 'baseline-zoner', kind: 'anchor', name: '纸鹤', author: null, attempt: null, contestant: null }),
  ];
  const items = campaignItems('r05-fighter', 1, 'rules-0.5', es, ws);
  it('键带战役名，避免不同战役里的同名条目混在一起；加载条目的 id 用这个键，base 不变', () => {
    expect(items[0]!.key).toBe('r05-fighter:deepseek-x-a1');
    expect(items[0]!.entry).toEqual({ ...es[0]!, id: 'r05-fighter:deepseek-x-a1' });
  });
  it('给了循环赛的平衡版本：只记到参赛作品上，锚点、基线来源不明', () => {
    const b = campaignItems('s3', 1, 'rules-0.6', es, ws, [], 'bal-3');
    expect(b.map(i => i.entry.balance)).toEqual(['bal-3', undefined, undefined]);
    expect(items.map(i => i.entry.balance)).toEqual([undefined, undefined, undefined]);
  });
  it('分组：参赛作品按作者模型，锚点一组，基线一组', () => {
    expect(items.map(i => i.group)).toEqual(['deepseek', '锚点', '基线（通用 AI 驾驶公共角色）']);
  });
  it('标签：角色名 · 模型 #第几次；出处作为尾注', () => {
    expect(items[0]!.label).toBe('天牙 · deepseek-v4.1-flash #1');
    expect(items[0]!.source).toBe('r05-fighter v1 · rules-0.5');
  });
  it('榜上没有对应条目的文件夹：仍然列出，名字退回 id（不因为数据不全而丢角色）', () => {
    const extra = campaignItems('c', 2, null, [entry('orphan')], []);
    expect(extra[0]).toMatchObject({ name: 'orphan', group: '其他' });
    expect(extra[0]!.source).toBe('c v2');
  });
});

describe('战役作品的模型名以参赛配置为准', () => {
  const es = [entry('cx-a1'), entry('anchor-fox')];
  const ws = [
    work({ entryId: 'cx-a1', name: '断潮', author: { model: 'GPT-6', host: 'Codex' }, contestant: 'gpt-6.1-terra-xhigh@codex' }),
    work({ entryId: 'anchor-fox', kind: 'anchor', name: '银狐', author: { model: 'claude', host: 'x' }, attempt: null, contestant: null }),
  ];
  const cs = [{ id: 'gpt-6.1-terra-xhigh@codex', host: 'codex', model: 'gpt-6.1-terra', effort: 'xhigh' }];
  it('角色清单里自报的模型名（GPT-6）换成配置里的具体型号和推理强度', () => {
    const items = campaignItems('s2-champion', 3, 'rules-0.5', es, ws, cs);
    expect(items[0]!.model).toBe('gpt-6.1-terra · xhigh');
    expect(items[0]!.label).toBe('断潮 · gpt-6.1-terra · xhigh #1');
  });
  it('型号前面的路由前缀（opencode-go/）不显示', () => {
    const c = [{ id: 'gpt-6.1-terra-xhigh@codex', host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' }];
    expect(campaignItems('c', 1, null, es, ws, c)[0]!.model).toBe('deepseek-v4.1-flash · max');
  });
  it('没有推理强度只写型号；配置里找不到或锚点：仍用角色清单里的作者模型', () => {
    expect(campaignItems('c', 1, null, es, ws, [{ id: 'gpt-6.1-terra-xhigh@codex', host: 'codex', model: 'gpt-6.1-terra' }])[0]!.model).toBe('gpt-6.1-terra');
    expect(campaignItems('c', 1, null, es, ws, [])[0]!.model).toBe('GPT-6');
    expect(campaignItems('c', 1, null, es, ws, cs)[1]!.model).toBe('claude');
  });
});

describe('作者模型归类', () => {
  it('同一家的不同写法和版本放进同一组；认不出的保持原样', () => {
    expect(['Grok 4.6', 'grok-4.6'].map(modelFamily)).toEqual(['grok', 'grok']);
    expect(['deepseek-v4.1-flash', 'deepseek-claude'].map(modelFamily)).toEqual(['deepseek', 'deepseek']);
    expect([modelFamily('GPT-6'), modelFamily('claude-opus'), modelFamily('foo-1')]).toEqual(['GPT', 'claude', 'foo-1']);
  });
  it('没有作者的锚点（例如空蝉）仍是锚点，只有 baseline- 开头的才是基线', () => {
    const r = campaignItems('c', 1, null, [entry('anchor-utsusemi'), entry('baseline-balanced')], [work({ entryId: 'anchor-utsusemi', kind: 'anchor', author: null, attempt: null, contestant: null }), work({ entryId: 'baseline-balanced', kind: 'anchor', author: null, attempt: null, contestant: null })]);
    expect(r.map(i => i.group)).toEqual(['锚点', '基线（通用 AI 驾驶公共角色）']);
  });
});

describe('合并与分组', () => {
  const mk = (c: string, id: string, kind: 'entry' | 'anchor' = 'anchor') => campaignItems(c, 1, null, [entry(id, `/${c}/${id}/`)], [work({ entryId: id, kind, name: id, author: kind === 'anchor' && id.startsWith('baseline') ? null : { model: kind === 'anchor' ? 'claude' : 'm', host: 'h' } })]);
  it('不同战役里内容相同的锚点和基线只留一份（取先给的那个）；参赛作品各自保留', () => {
    const a = [...mk('r05-fighter', 'anchor-fox'), ...mk('r05-fighter', 'm-a1', 'entry')];
    const b = [...mk('p2-first', 'anchor-fox'), ...mk('p2-first', 'm-a1', 'entry')];
    const r = buildRoster([], [a, b]);
    expect(r.map(i => i.key)).toEqual(['r05-fighter:anchor-fox', 'r05-fighter:m-a1', 'p2-first:m-a1']);
  });
  it('分组顺序：公共角色、陪练、各模型、锚点、基线、其他；组内保持原顺序', () => {
    const local = localItems([entry('spar-a'), entry('crane'), entry('it')], new Map([['it', { name: 'x', author: { model: 'GPT-6', host: 'h' } }]]));
    const camp = [...mk('c', 'anchor-1'), ...mk('c', 'baseline-1'), ...campaignItems('c', 1, null, [entry('e1'), entry('e2')], [work({ entryId: 'e1', author: { model: 'grok-4.6', host: 'x' } }), work({ entryId: 'e2', author: { model: 'deepseek-v4', host: 'x' } })])];
    const g = groupRoster(buildRoster(local, [camp]));
    expect(g.map(x => x.group)).toEqual(['公共角色', '陪练', 'GPT', 'deepseek', 'grok', '锚点', '基线（通用 AI 驾驶公共角色）']);
  });
});

describe('正式赛季（战役名 s<N>- 开头）', () => {
  const season = campaignItems('s1-champion', 2, 'rules-0.5', [entry('ds-a1'), entry('anchor-fox')], [
    work({ entryId: 'ds-a1', name: '烈拳', author: { model: 'deepseek-v4.1-flash', host: 'opencode' } }),
    work({ entryId: 'anchor-fox', kind: 'anchor', name: '白狐', author: { model: 'claude', host: 'h' } }),
  ]);
  const old = campaignItems('r05-fighter', 1, null, [entry('g-a1')], [work({ entryId: 'g-a1', author: { model: 'grok-4.6', host: 'x' } })]);
  const local = localItems([entry('crane')], new Map());
  it('赛季参赛作品单独一组“S1 正式参赛”；赛季里的锚点仍归锚点', () => {
    expect(season.map(i => i.group)).toEqual(['S1 正式参赛', '锚点']);
  });
  it('有正式赛季时：赛季组排最前，其余各组标成“参考 · …”', () => {
    const g = groupRoster(buildRoster(local, [season, old]));
    expect(g.map(x => x.group)).toEqual(['S1 正式参赛', '参考 · 公共角色', '参考 · grok', '参考 · 锚点']);
  });
  it('多个赛季：新赛季在前', () => {
    const s2 = campaignItems('s2-x', 1, null, [entry('e')], [work({ entryId: 'e' })]);
    expect(groupRoster(buildRoster([], [season, s2])).map(x => x.group).slice(0, 2)).toEqual(['S2 正式参赛', 'S1 正式参赛']);
  });
});

describe('对战台网址（选的是角色，不带战役）', () => {
  it('p1 / p2 是角色键；自带 AI 和空种子不写', () => {
    const q = new URLSearchParams(duelUrl({ p1: 'r05-fighter:a', p2: 'iron-tide', p1brain: 'self', p2brain: 'generic:zoner', seed: '' }));
    expect([q.get('mode'), q.get('p1'), q.get('p2'), q.get('p2brain')]).toEqual(['duel', 'r05-fighter:a', 'iron-tide', 'generic:zoner']);
    expect([q.has('p1brain'), q.has('seed'), q.has('campaign')]).toEqual([false, false, false]);
  });
});

describe('RosterItem.campaign（出处，角色页用来找排名和成本）', () => {
  it('战役作品带战役名和版本，本地角色是 null', () => {
    const [c] = campaignItems('s1-champion', 2, 'rules-0.5', [entry('ds-a1')], [work({ entryId: 'ds-a1' })]);
    expect(c!.campaign).toEqual({ name: 's1-champion', v: 2 });
    const [l] = localItems([entry('crane')], new Map());
    expect(l!.campaign).toBeNull();
  });
});

describe('定制角色', () => {
  const items = customItems([{ id: 'thunder-monk', files: ['manifest.json', 'order.md'], name: '雷霆武僧', host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' }]);
  it('键、加载条目、标签、出处', () => {
    expect(items[0]).toMatchObject({
      key: 'custom:thunder-monk', group: G_CUSTOM, name: '雷霆武僧', model: 'deepseek-v4.1-flash · max',
      label: '雷霆武僧 · deepseek-v4.1-flash · max · 定制', source: '定制 · opencode', campaign: null, dedupe: false,
    });
    expect(items[0]!.entry).toEqual({ id: 'custom:thunder-monk', files: ['manifest.json', 'order.md'], base: '/custom/thunder-monk/' });
  });
  it('分组顺序：正式赛季 → 定制角色 → 参考；定制组不加“参考 ·”前缀', () => {
    const season = campaignItems('s2-champion', 1, null, [entry('x-a1', '/c/x/')], [work({ entryId: 'x-a1' })]);
    const local = localItems([entry('paper-crane')], new Map());
    const g = groupRoster(buildRoster(local, [season], items)).map(x => x.group);
    expect(g).toEqual(['S2 正式参赛', '定制角色', '参考 · 公共角色']);
  });
  it('没有正式赛季时定制角色排第一', () => {
    const local = localItems([entry('paper-crane')], new Map());
    expect(groupRoster(buildRoster(local, [], items)).map(x => x.group)).toEqual(['定制角色', '公共角色']);
  });
});
