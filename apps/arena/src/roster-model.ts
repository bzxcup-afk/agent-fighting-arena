import type { RosterItem } from './duel-roster';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const characterHref = (key: string) => `?${new URLSearchParams({ mode: 'character', key }).toString()}`;

/** 角色首页：按分组列文字卡片（名字、作者模型、出处），整张卡链到角色页 */
export function rosterCardsHtml(groups: { group: string; items: RosterItem[] }[]): string {
  return groups.map(g => `<section class="roster-group"><h2>${esc(g.group)}</h2><div class="cards">${g.items.map(i => `
    <a class="card char-card" href="${esc(characterHref(i.key))}">
      <b>${esc(i.name)}</b>
      ${i.model ? `<span class="model">${esc(i.model)}</span>` : ''}
      <small>${esc(i.source ?? '本地')}</small>
    </a>`).join('')}</div></section>`).join('');
}
