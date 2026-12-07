import { t, withLanguage, groupLabel } from './i18n';
import { modelFamily, type RosterItem } from './duel-roster';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const characterHref = (key: string) => withLanguage(`?${new URLSearchParams({ mode: 'character', key }).toString()}`);

/** 常见作者模型家族的固定色相；其余按名字散列，同一家族的卡片颜色一致 */
const FAMILY_HUE: Record<string, number> = { claude: 22, GPT: 158, grok: 268, deepseek: 218 };
export function cardHue(i: Pick<RosterItem, 'model' | 'group'>): number {
  const fam = i.model ? modelFamily(i.model) : i.group;
  if (fam in FAMILY_HUE) return FAMILY_HUE[fam]!;
  let h = 0;
  for (const c of fam.toLowerCase().split(/[\s·-]/)[0]!) h = (h * 31 + c.codePointAt(0)!) % 360;
  return h;
}

/** 卡片左侧的字标：名字第一个字（拉丁字母转大写） */
export const monogram = (name: string) => (Array.from(name.trim())[0] ?? '?').toUpperCase();

/** 角色首页：按分组列卡片（字标、名字、作者模型、出处），整张卡链到角色页；正式赛季分组加 season 类 */
export function rosterCardsHtml(groups: { group: string; items: RosterItem[] }[]): string {
  return groups.map(g => `<section class="roster-group${/正式参赛$/.test(g.group) ? ' season' : ''}"><div class="group-head"><h2>${esc(groupLabel(g.group))}</h2><span class="count">${g.items.length}</span></div><div class="cards">${g.items.map(i => `
    <a class="card char-card" href="${esc(characterHref(i.key))}" style="--h:${cardHue(i)}">
      <span class="mono" aria-hidden="true">${esc(monogram(i.name))}</span>
      <span class="body">
        <b>${esc(i.name)}</b>
        ${i.model ? `<span class="model">${esc(i.model)}</span>` : ''}
        <small>${esc(i.source ?? t("本地"))}</small>
      </span>
    </a>`).join('')}</div></section>`).join('');
}
