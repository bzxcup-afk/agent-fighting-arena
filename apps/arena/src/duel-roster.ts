import { t } from './i18n';
import type { CampaignRef } from './board-model';
import type { FighterEntry } from './load';

/** 对战台里的一个角色：选的是角色本身，战役只是出处 */
export interface RosterItem {
  /** 在下拉框和地址栏里的唯一键：本地角色是 id，战役作品是 "<战役>:<条目 id>" */
  key: string;
  /** 加载用的条目（id = key，base 指向产物目录） */
  entry: FighterEntry;
  name: string;
  model: string | null;
  group: string;
  /** 下拉框里显示的文字 */
  label: string;
  /** 出处（战役 + 版本 + 规则版本）；本地角色为 null */
  source: string | null;
  /** 锚点 / 基线内容固定，不同战役里出现多次时只留一份 */
  dedupe: boolean;
  origId: string;
  /** 出处战役（找排名、成本、作品页用）；本地角色为 null */
  campaign: CampaignRef | null;
}

export interface Meta { name?: string; author?: { model: string; host?: string } | null }
/** 榜上一件作品里对战台用得到的字段（Board.works 的子集） */
export interface CampaignWork { entryId: string; kind: 'entry' | 'anchor'; name: string; author: { model: string; host: string } | null; attempt: number | null; contestant: string | null }

const G_PUBLIC = '公共角色', G_SPAR = '陪练', G_ANCHOR = '锚点', G_BASELINE = '基线（通用 AI 驾驶公共角色）', G_OTHER = '其他';

/** 作者模型归到同一家：'Grok 4.6' 和 'grok-4.6'、各版本的 deepseek 放进同一组（标签里仍显示原始模型名） */
export function modelFamily(model: string): string {
  const m = model.toLowerCase();
  if (m.includes('grok')) return 'grok';
  if (m.includes('deepseek')) return 'deepseek';
  if (m.includes('gpt')) return 'GPT';
  if (m.includes('claude')) return 'claude';
  return model;
}

/** 正式赛季：战役名 s<N>- 开头（如 s1-champion），参赛作品单独成组、排最前；其余角色都是参考 */
const SEASON = /^s(\d+)-/;
const seasonGroup = (campaign: string) => { const m = SEASON.exec(campaign); return m ? `S${m[1]} 正式参赛` : null; };
const SEASON_GROUP = /^S(\d+) 正式参赛$/;

const withModel = (name: string, model: string | null) => (model ? `${name} · ${model}` : name);

/** 本地 fighters/ 目录里的角色；meta 是各自 manifest.json 里的名字和作者（没有清单的不给） */
export function localItems(index: FighterEntry[], meta: Map<string, Meta | null>): RosterItem[] {
  return index.map(e => {
    const m = meta.get(e.id) ?? null;
    const model = m?.author?.model ?? null;
    const name = m?.name ?? e.id;
    return {
      key: e.id, entry: e, name, model, origId: e.id, dedupe: false, source: null, campaign: null,
      group: model ? modelFamily(model) : e.id.startsWith('spar-') ? G_SPAR : G_PUBLIC,
      label: withModel(name, model),
    };
  });
}

/** 参赛配置（board.json 的 contestants）：模型名以它为准，角色清单里的作者模型是模型自己填的，可能只写到大版本 */
export interface ContestantInfo { id: string; host: string; model: string; effort?: string }
const contestantModel = (c: ContestantInfo) => {
  const m = c.model.slice(c.model.lastIndexOf('/') + 1); // 去掉路由前缀，如 opencode-go/
  return c.effort ? `${m} · ${c.effort}` : m;
};

/** public/custom/index.json 的一条（由 arena:prepare 从 custom/<id>/custom.json 生成） */
export interface CustomEntry { id: string; files: string[]; name: string; model: string; host: string; effort?: string }
export const G_CUSTOM = '定制角色';

/** 定制角色（custom/，见 docs/specs/2026-12-06-custom-fighters-design.md）：不参加正式赛 */
export function customItems(list: CustomEntry[]): RosterItem[] {
  return list.map(c => {
    const key = `custom:${c.id}`;
    const model = contestantModel({ id: c.id, host: c.host, model: c.model, effort: c.effort });
    return {
      key, entry: { id: key, files: c.files, base: `/custom/${encodeURIComponent(c.id)}/` },
      name: c.name, model, group: G_CUSTOM, label: t('{0} · 定制', withModel(c.name, model)),
      source: t('定制 · {0}', c.host), dedupe: false, origId: c.id, campaign: null,
    };
  });
}

/** 一个已发布战役版本里的作品；works、contestants 来自它的 board.json */
/** balance：循环赛记录的参赛作品平衡版本；只给参赛作品，锚点和基线是更早冻结的角色，来源不明时按旧角色处理 */
export function campaignItems(campaign: string, v: number, rules: string | null, entries: FighterEntry[], works: CampaignWork[], contestants: ContestantInfo[] = [], balance: string | null = null): RosterItem[] {
  const by = new Map(works.map(w => [w.entryId, w]));
  const cfg = new Map(contestants.map(c => [c.id, c]));
  const source = `${campaign} v${v}${rules ? ` · ${rules}` : ''}`;
  return entries.map(e => {
    const w = by.get(e.id);
    const key = `${campaign}:${e.id}`;
    const base = { key, entry: { ...e, id: key }, source, origId: e.id, campaign: { name: campaign, v } };
    if (!w) return { ...base, name: e.id, model: null, group: G_OTHER, label: e.id, dedupe: false };
    const c = w.kind === 'entry' && w.contestant ? cfg.get(w.contestant) : undefined;
    const model = c ? contestantModel(c) : w.author?.model ?? null;
    if (w.kind === 'anchor') {
      const baseline = e.id.startsWith('baseline-');
      return {
        ...base, name: w.name, model, dedupe: true,
        group: baseline ? G_BASELINE : G_ANCHOR,
        label: baseline ? `${w.name} · ${e.id}` : withModel(w.name, model),
      };
    }
    return {
      ...base, ...(balance ? { entry: { ...base.entry, balance } } : {}), name: w.name, model, dedupe: false,
      group: seasonGroup(campaign) ?? (model ? modelFamily(model) : w.contestant ?? G_OTHER),
      label: withModel(w.name, model) + (w.attempt !== null ? ` #${w.attempt}` : ''),
    };
  });
}

/** 合并：本地在前，定制角色在最后；锚点 / 基线在多个战役里重复时只留先出现的 */
export function buildRoster(local: RosterItem[], campaigns: RosterItem[][], custom: RosterItem[] = []): RosterItem[] {
  const seen = new Set<string>();
  const out = [...local];
  for (const it of campaigns.flat()) {
    if (it.dedupe) {
      if (seen.has(it.origId)) continue;
      seen.add(it.origId);
    }
    out.push(it);
  }
  return [...out, ...custom];
}

const FIXED_HEAD = [G_PUBLIC, G_SPAR];
const FIXED_TAIL = [G_ANCHOR, G_BASELINE, G_OTHER];

/** 按分组整理下拉框：正式赛季（新赛季在前）、定制角色、公共角色、陪练、各作者模型（字典序）、锚点、基线、其他；组内保持原顺序。
 * 有正式赛季时，除定制角色外的其余各组都标成“参考 · …” */
export function groupRoster(items: RosterItem[]): { group: string; items: RosterItem[] }[] {
  const groups = new Map<string, RosterItem[]>();
  for (const it of items) groups.set(it.group, [...(groups.get(it.group) ?? []), it]);
  const season = [...groups.keys()].filter(g => SEASON_GROUP.test(g)).sort((a, b) => Number(SEASON_GROUP.exec(b)![1]) - Number(SEASON_GROUP.exec(a)![1]));
  const models = [...groups.keys()].filter(g => g !== G_CUSTOM && !season.includes(g) && !FIXED_HEAD.includes(g) && !FIXED_TAIL.includes(g)).sort();
  const rest = [...FIXED_HEAD, ...models, ...FIXED_TAIL].filter(g => groups.has(g)).map(g => ({ group: season.length ? `参考 · ${g}` : g, items: groups.get(g)! }));
  const custom = groups.has(G_CUSTOM) ? [{ group: G_CUSTOM, items: groups.get(G_CUSTOM)! }] : [];
  return [...season.map(g => ({ group: g, items: groups.get(g)! })), ...custom, ...rest];
}
