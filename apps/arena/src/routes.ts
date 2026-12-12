import { list, t, withLanguage } from './i18n';
export type Route = 'roster' | 'character' | 'fight' | 'board' | 'work' | 'blind' | 'ladder' | 'replay' | 'preview' | 'local' | 'cpu' | 'watch';
const ROUTES: Route[] = ['roster', 'character', 'fight', 'board', 'work', 'blind', 'ladder', 'replay', 'preview', 'local', 'cpu', 'watch'];

/** 不带 mode 是角色首页；旧的 duel 网址进对战页；其余旧 mode 原样保留 */
export function routeOf(q: URLSearchParams): Route {
  const m = q.get('mode');
  if (!m) return 'roster';
  if (m === 'duel') return 'fight';
  if ((ROUTES as string[]).includes(m)) return m as Route;
  throw new Error(t("未知模式 \"{0}\"：可用 {1}", m, list([...ROUTES, 'duel'])));
}

export const NAV: { route: Route; label: string; href: string }[] = [
  { route: 'roster', label: t("角色"), href: '?mode=roster' },
  { route: 'fight', label: t("对战"), href: '?mode=fight' },
  { route: 'board', label: t("赛事"), href: '?mode=board' },
  { route: 'ladder', label: t("天梯"), href: '?mode=ladder' },
  { route: 'replay', label: t("回放"), href: '?mode=replay' },
];

const PARENT: Partial<Record<Route, Route>> = { character: 'roster', work: 'board', blind: 'board', local: 'fight', cpu: 'fight', watch: 'fight' };

/** 导航里该高亮哪一项：子页面高亮所属的那一项；预览等无归属的页面不高亮 */
export function navCurrent(r: Route): Route | null {
  if (NAV.some(n => n.route === r)) return r;
  return PARENT[r] ?? null;
}

/** 有对局画面的页面一开始就把导航收起成左上角 ☰，不挡 HUD */
export function navCollapsed(r: Route, q: URLSearchParams): boolean {
  return r === 'replay' || r === 'local' || r === 'cpu' || r === 'watch' || (r === 'fight' && q.get('live') === '1');
}

/** 浏览器标签页标题：所属导航项 + 站名 */
export function pageTitle(r: Route): string {
  const n = NAV.find(x => x.route === navCurrent(r));
  return n ? t("{0} · Agent 格斗台", n.label) : t("Agent 格斗台");
}

export function navHtml(cur: Route | null): string {
  const items = NAV.map(n => `<a${n.route === cur ? ' class="cur"' : ''} href="${withLanguage(n.href)}">${n.label}</a>`).join('<span class="dot">·</span>');
  return `<button class="nav-toggle" type="button" title="${t("展开 / 收起导航")}">☰</button><a class="brand" href="${withLanguage('?mode=roster')}">${t("Agent 格斗台")}</a><span class="items">${items}</span>`;
}
