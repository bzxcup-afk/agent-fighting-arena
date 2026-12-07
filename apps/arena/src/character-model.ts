import { t, withLanguage } from './i18n';
import type { BoardWork } from '@arena/eval';
import type { RosterItem } from './duel-roster';
import { workHref } from './work-model';

/** 角色页动作下拉：待机、存在的招式槽、其余公共动作（value 是动画组名） */
export function actionOptions(lengths: Record<string, number>, slots: string[]): { value: string; label: string }[] {
  const out = [{ value: 'idle', label: t("待机") }];
  for (const s of slots) if (lengths[`move_${s}`]) out.push({ value: `move_${s}`, label: s });
  for (const g of Object.keys(lengths)) if (g !== 'idle' && !g.startsWith('move_')) out.push({ value: g, label: g });
  return out;
}

export interface CharacterHeader { name: string; model: string | null; host: string | null; source: string; rate: number | null; cost: string | null; workHref: string | null }

export function characterHeader(item: RosterItem, work: BoardWork | null): CharacterHeader {
  return {
    name: item.name,
    // 对战台条目里的模型名已按参赛配置校正；本地角色两者一样
    model: item.model ?? work?.author?.model ?? null,
    host: work?.author?.host ?? null,
    source: item.source ?? t("本地"),
    rate: work?.own?.rate ?? null,
    cost: work?.cost ? `${work.cost.total} / ${work.cost.budget}` : null,
    workHref: item.campaign && work ? workHref(item.campaign, item.origId) : null,
  };
}

/** 需求单正文：去掉 frontmatter、HTML 注释（模板提示）和没填内容的节，用于角色页「委托要求」 */
export function orderBody(md: string): string {
  const body = md.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n?/, '').replace(/<!--[\s\S]*?-->/g, '');
  const [pre, ...parts] = body.split(/^(?=## )/m);
  const kept = parts.filter(p => p.slice(p.indexOf('\n') + 1).trim() !== '' && p.includes('\n'));
  return [pre!, ...kept].join('').replace(/\n{3,}/g, '\n\n').trim();
}

export const fightHref = (key: string) => withLanguage(`?${new URLSearchParams({ mode: 'fight', p1: key }).toString()}`);
