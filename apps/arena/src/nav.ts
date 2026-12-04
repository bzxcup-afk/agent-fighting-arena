import { navCurrent, navHtml, type Route } from './routes';

/**
 * 顶部导航。preview（截图用）和 hidenav=1 完全不显示；
 * collapsed（实时对局、旧 local/cpu/watch、回放播放中）只剩左上角 ☰，点开再展开。
 */
export function mountNav(route: Route, q: URLSearchParams, opts: { collapsed?: boolean } = {}): void {
  const nav = document.getElementById('nav')!;
  if (route === 'preview' || q.get('hidenav') === '1') { nav.hidden = true; return; }
  nav.innerHTML = navHtml(navCurrent(route));
  nav.hidden = false;
  document.body.dataset.nav = opts.collapsed ? 'collapsed' : 'open';
  nav.querySelector('.nav-toggle')!.addEventListener('click', () => {
    document.body.dataset.nav = document.body.dataset.nav === 'collapsed' ? 'open' : 'collapsed';
  });
}

/** 页面运行中切换收起状态（对战页：开打收起，回到选人展开）；导航没挂上时不动 */
export const setNavCollapsed = (c: boolean) => {
  if (document.body.dataset.nav) document.body.dataset.nav = c ? 'collapsed' : 'open';
};
