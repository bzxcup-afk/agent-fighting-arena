import { t, withLanguage } from './i18n';
import type { ArtResult, Overall, OverallRow, ScoreKey } from '@arena/eval';
import { fmtScore, OVERALL_VIEWS, SCORE_LABEL, segments, sortRows, type OverallView } from './overall-model';

export type OverallSource = 'combined' | 'human' | 'ai';
const SOURCE_LABEL: Record<OverallSource, string> = { combined: t("综合（AI + 人工）"), human: t("仅人工"), ai: t("仅 AI") };

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function tip(row: OverallRow): string {
  const keys: ScoreKey[] = ['total', 'battle', 'looks', 'action', 'read', 'appeal', 'smooth'];
  const def = new Set<string>(row.meta?.defaulted ?? []);
  const lines = keys.map(k => {
    const tag = (k === 'action' && def.size === 3) || def.has(k) ? t("（默认，待人评修正）") : '';
    const ci = row.ci[k] ? t("（{0}）", `${row.ci[k]![0].toFixed(1)}–${row.ci[k]![1].toFixed(1)}`) : '';
    return `${SCORE_LABEL[k]} ${fmtScore(row.scores[k])}${ci}${tag}`;
  });
  if (row.meta) {
    lines.push(t("外形票数：人工 {0} · AI {1}；动作人评：{2} 题次", row.meta.humanLooks, row.meta.aiLooks, row.meta.humanAction));
  }
  return lines.join('\n');
}

/** 一行横向柱：各段 + 区间误差线 + 锚点参考线 */
function bar(row: OverallRow, o: Overall, view: OverallView): string {
  const def = new Set<string>(row.meta?.defaulted ?? []);
  const segs = segments(row, o, view).map(s => {
    if (s.value === null) return `<i class="seg pending" style="width:${s.width}%">${t("待评")}</i>`;
    const isDef = def.has(s.key);
    const title = `${SCORE_LABEL[s.key]} ${fmtScore(s.value)}${isDef ? t("（默认，待人评修正）") : ''}`;
    return `<i class="seg s-${s.key}${isDef ? ' is-default' : ''}" style="width:${s.width}%" title="${title}"></i>`;
  }).join('');
  const ci = row.ci[view];
  const err = ci ? `<span class="err" style="left:${ci[0]}%;width:${ci[1] - ci[0]}%"></span>` : '';
  const ref = o.anchorMean?.[view];
  const anchor = ref !== null && ref !== undefined ? `<span class="anchor" style="left:${ref}%"></span>` : '';
  return `<div class="track">${segs}${err}${anchor}</div>`;
}

function badges(row: OverallRow): string {
  if (!row.meta) return '';
  const tags: string[] = [];
  if (row.meta.humanLooks === 0 && row.meta.aiLooks > 0) tags.push(`<em class="obadge ai" title="${t("外形由 AI 初评，等待人工盲评修正")}">${t("AI初评")}</em>`);
  if (row.meta.defaulted.length > 0 && row.scores.total !== null) tags.push(`<em class="obadge def" title="${t("动作项暂按默认 50 分计入，人工盲评后自动修正")}">${t("默认动作")}</em>`);
  return tags.length ? ` ${tags.join('')}` : '';
}

export function overallChart(o: Overall, view: OverallView, hrefOf: (row: OverallRow) => string | null): string {
  const rows = sortRows(o.models, view).map((r, i) => {
    const v = r.scores[view];
    const href = hrefOf(r);
    const name = href ? `<a href="${href}">${esc(r.name)}</a>` : esc(r.name);
    return `<div class="orow${v === null ? ' missing' : ''}" title="${esc(tip(r))}">
      <span class="rank">${v === null ? '' : `#${i + 1}`}</span><span class="oname">${name}${badges(r)}</span>${bar(r, o, view)}
      <b class="oval">${v === null ? t("暂缺") : v.toFixed(1)}</b><span class="oci">${r.ci[view] ? `${r.ci[view]![0].toFixed(1)}–${r.ci[view]![1].toFixed(1)}` : ''}</span>
    </div>`;
  }).join('');
  const legend = view === 'total' ? ['battle', 'looks', 'read', 'appeal', 'smooth'] : view === 'action' ? ['read', 'appeal', 'smooth'] : [view];
  const hasAnchor = o.anchorMean?.[view] !== null && o.anchorMean?.[view] !== undefined;
  const hasDefault = o.models.some(m => (m.meta?.defaulted.length ?? 0) > 0);
  return `<div class="overall-chart">${rows}</div>
    <div class="olegend">${legend.map(k => `<span><i class="seg s-${k}"></i>${SCORE_LABEL[k as ScoreKey]}</span>`).join('')}${hasDefault ? `<span><i class="seg s-read is-default"></i>${t("动作默认 50")}</span>` : ''}<span><i class="seg pending"></i>${t("待评")}</span>${hasAnchor ? `<span><i class="anchor-key"></i>${t("锚点平均")}</span>` : ''}<span><i class="err-key"></i>${t("95% 区间")}</span></div>`;
}

function sourceNote(art: ArtResult, boardVersion: number, campaign: string): string {
  const s = art.sources;
  const ver = t("战斗分取自 v{0}{1}", art.boardVersion, art.boardVersion !== boardVersion ? t("（当前看的是 v{0}）", boardVersion) : '');
  const blindLink = `<a href="${withLanguage(`?${new URLSearchParams({ mode: 'blind', campaign })}`)}">${t("去盲评修正")}</a>`;
  if (!s) {
    return t("{0}；盲评 {1} 票，单人评审，锚点不参加盲评。缺项的模型不排名次，标“暂缺”。{2}", ver, art.votes, blindLink);
  }
  const parts: string[] = [];
  if (s.humanVotes) parts.push(t("人工 {0} 票", s.humanVotes));
  if (s.aiVotes) parts.push(t("AI 外形初评 {0} 票（权重 {1}）", s.aiVotes, s.aiWeight));
  const act = s.defaultActionScore !== null ? t("；未人评动作暂按默认 {0} 分计入，人工盲评后自动修正", s.defaultActionScore) : '';
  return t("{0}；{1}{2}；锚点不参加盲评。{3}", ver, parts.join(' + ') || t("暂无盲评票"), act, blindLink);
}

/** 赛季页「总评」一节；art 没有 overall（没跑过 pnpm eval art 或旧结果）时给出提示 */
export function overallSection(art: ArtResult | null, boardVersion: number, campaign: string, hrefOf: (row: OverallRow) => string | null): string {
  const cmd = `pnpm eval art eval/campaigns/${esc(campaign)}.json`;
  if (!art?.overall) return `<p class="note">${t("还没有总评。运行 {0} 生成（没有盲评票时只算战斗分）。", `<code>${cmd}</code>`)}</p>`;
  const o = art.overall;
  const pctW = (x: number) => `${Math.round(x * 100)}%`;
  const availSources = (['combined', 'human', 'ai'] as const).filter(k => art.overallViews?.[k]);
  const sourceTabs = availSources.length > 1
    ? `<div class="tabs overall-sources">${availSources.map((k, i) => `<a href="#" data-source="${k}"${i === 0 ? ' class="cur"' : ''}>${SOURCE_LABEL[k]}</a>`).join('')}</div>`
    : '';
  return `<div class="overall-bar">${sourceTabs}<div class="tabs overall-tabs">${OVERALL_VIEWS.map(([k, t], i) => `<a href="#" data-view="${k}"${i === 0 ? ' class="cur"' : ''}>${t}</a>`).join('')}</div></div>
    <div id="overall-body">${overallChart(o, 'total', hrefOf)}</div>
    <p class="note">${t("0–100 = 对上平均水平的对手有多大把握胜出。总分 = 战斗 {0} + 外形 {1} + 动作 {2}；动作 = 好读 {3} + 好看 {4} + 流畅 {5}。", pctW(o.weights.battle), pctW(o.weights.looks), pctW(o.weights.action), pctW(o.actionWeights.read), pctW(o.actionWeights.appeal), pctW(o.actionWeights.smooth))}
    ${sourceNote(art, boardVersion, campaign)}</p>`;
}

/** 给总评一节的视图与来源切换按钮挂事件 */
export function bindOverall(root: HTMLElement, art: ArtResult | null, hrefOf: (row: OverallRow) => string | null): void {
  if (!art?.overall) return;
  let curView: OverallView = 'total';
  let curSource: OverallSource = 'combined';
  const render = () => {
    const o = art.overallViews?.[curSource] ?? art.overall!;
    root.querySelector('#overall-body')!.innerHTML = overallChart(o, curView, hrefOf);
  };
  root.querySelector('.overall-tabs')?.addEventListener('click', e => {
    const a = (e.target as HTMLElement).closest('a[data-view]') as HTMLAnchorElement | null;
    if (!a) return;
    e.preventDefault();
    curView = a.dataset.view as OverallView;
    root.querySelectorAll('.overall-tabs a').forEach(x => x.classList.toggle('cur', x === a));
    render();
  });
  root.querySelector('.overall-sources')?.addEventListener('click', e => {
    const a = (e.target as HTMLElement).closest('a[data-source]') as HTMLAnchorElement | null;
    if (!a) return;
    e.preventDefault();
    curSource = a.dataset.source as OverallSource;
    root.querySelectorAll('.overall-sources a').forEach(x => x.classList.toggle('cur', x === a));
    render();
  });
}

/** 作品页：五项小条 + 总分 */
export function workScoreBars(row: OverallRow | undefined): string {
  if (!row) return '';
  const keys: ScoreKey[] = ['battle', 'looks', 'read', 'appeal', 'smooth'];
  const def = new Set<string>(row.meta?.defaulted ?? []);
  const cell = (k: ScoreKey) => {
    const v = row.scores[k];
    const isDef = def.has(k);
    return `<div class="wbar"><span>${SCORE_LABEL[k]}</span><div class="track">${v === null ? `<i class="seg pending" style="width:100%">${t("待评")}</i>` : `<i class="seg s-${k}${isDef ? ' is-default' : ''}" style="width:${v}%" title="${isDef ? t("默认分，待人工盲评修正") : ''}"></i>`}</div><b>${fmtScore(v)}</b></div>`;
  };
  return `<div class="work-scores">${keys.map(cell).join('')}<div class="wtotal">${t("总分")} <b>${row.scores.total === null ? t("暂缺") : row.scores.total.toFixed(1)}</b>${row.kind === 'anchor' ? `<small>${t("锚点不参加盲评")}</small>` : ''}</div></div>`;
}
