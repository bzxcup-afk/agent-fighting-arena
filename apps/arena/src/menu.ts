import { t, withLanguage } from './i18n';
import { populateStageSelect } from './stage-catalog';
import type { FighterEntry } from './load';

export interface MenuState { mode: string; p1: string; p2: string; p1brain: string; p2brain: string; seed: string; stage?: string; /** 战役名：在战役页面里打开菜单时保留，角色从战役目录加载 */ campaign?: string; /** 战役版本：与 campaign 一起保留 */ v?: string }

export function menuUrl(s: MenuState): string {
  const q = new URLSearchParams({ mode: s.mode, p1: s.p1, p2: s.p2 });
  if (s.p1brain && s.p1brain !== 'self') q.set('p1brain', s.p1brain);
  if (s.p2brain && s.p2brain !== 'self') q.set('p2brain', s.p2brain);
  if (s.seed.trim()) q.set('seed', s.seed.trim());
  if (s.stage) q.set('stage', s.stage);
  if (s.campaign) {
    q.set('campaign', s.campaign);
    if (s.v) q.set('v', s.v);
  }
  return withLanguage(`?${q.toString()}`);
}

const MODES = [['local', t("本地双人")], ['cpu', t("人机对战")], ['watch', t("AI 观战")], ['duel', t("对战台（选角色，直接生成并回放）")], ['replay', t("回放")]] as const;
const BRAINS = ['self', 'generic:balanced', 'generic:pressure', 'generic:zoner', 'generic:counter'];

/** Esc 打开 / 关闭菜单 */
export function mountMenu(index: FighterEntry[], q: URLSearchParams): void {
  const el = document.getElementById('menu')!;
  const opt = (v: string, t = v) => `<option value="${v}">${t}</option>`;
  const fighters = index.map(f => opt(f.id)).join('');
  el.innerHTML = `
    <h2>${t("Agent 格斗台")}</h2>
    <label>${t("模式")} <select name="mode">${MODES.map(([v, t]) => opt(v, t)).join('')}</select></label>
    <label>P1 <select name="p1">${fighters}</select> <select name="p1brain">${BRAINS.map(b => opt(b, b === 'self' ? t("自带 AI") : b)).join('')}</select></label>
    <label>P2 <select name="p2">${fighters}</select> <select name="p2brain">${BRAINS.map(b => opt(b, b === 'self' ? t("自带 AI") : b)).join('')}</select></label>
    <label>${t("场景")} <select name="stage"></select></label>
    <label>${t("种子")} <input name="seed" placeholder="${t("留空随机")}"></label>
    <button>${t("开始")}</button>
    <p>${t("键盘一方的 AI 选项不生效；回放模式请把记录文件拖进页面。")}</p>`;
  const field = (n: string) => el.querySelector(`[name="${n}"]`) as HTMLInputElement | HTMLSelectElement;
  for (const n of ['mode', 'p1', 'p2', 'p1brain', 'p2brain', 'seed']) {
    const v = q.get(n) ?? (n === 'mode' ? 'local' : n === 'p1' ? index[0]!.id : n === 'p2' ? (index[1] ?? index[0]!).id : n.endsWith('brain') ? 'self' : '');
    field(n).value = v;
  }
  populateStageSelect(el.querySelector<HTMLSelectElement>('select[name="stage"]')!, q.get('stage'));
  el.querySelector('button')!.addEventListener('click', () => {
    const s = Object.fromEntries(['mode', 'p1', 'p2', 'p1brain', 'p2brain', 'seed', 'stage'].map(n => [n, field(n).value])) as unknown as MenuState;
    const campaign = q.get('campaign');
    const v = q.get('v');
    location.search = menuUrl(campaign ? { ...s, campaign, ...(v ? { v } : {}) } : s);
  });
  addEventListener('keydown', e => { if (e.code === 'Escape') el.hidden = !el.hidden; });
}
