import type { ArtResult, Overall, OverallRow, ScoreKey } from '@arena/eval';
import { fmtScore, OVERALL_VIEWS, SCORE_LABEL, segments, sortRows, type OverallView } from './overall-model';

export type OverallSource = 'combined' | 'human' | 'ai';
const SOURCE_LABEL: Record<OverallSource, string> = { combined: '综合（AI + 人工）', human: '仅人工', ai: '仅 AI' };

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function tip(row: OverallRow): string {
  const keys: ScoreKey[] = ['total', 'battle', 'looks', 'action', 'read', 'appeal', 'smooth'];
  const def = new Set<string>(row.meta?.defaulted ?? []);
  const lines = keys.map(k => {
    const tag = (k === 'action' && def.size === 3) || def.has(k) ? '（默认，待人评修正）' : '';
    const ci = row.ci[k] ? `（${row.ci[k]![0].toFixed(1)}–${row.ci[k]![1].toFixed(1)}）` : '';
    return `${SCORE_LABEL[k]} ${fmtScore(row.scores[k])}${ci}${tag}`;
  });
  if (row.meta) {
    lines.push(`外形票数：人工 ${row.meta.humanLooks} · AI ${row.meta.aiLooks}；动作人评：${row.meta.humanAction} 题次`);
  }
  return lines.join('\n');
}

/** 一行横向柱：各段 + 区间误差线 + 锚点参考线 */
function bar(row: OverallRow, o: Overall, view: OverallView): string {
  const def = new Set<string>(row.meta?.defaulted ?? []);
  const segs = segments(row, o, view).map(s => {
    if (s.value === null) return `<i class="seg pending" style="width:${s.width}%">待评</i>`;
    const isDef = def.has(s.key);
    const title = `${SCORE_LABEL[s.key]} ${fmtScore(s.value)}${isDef ? '（默认，待人评修正）' : ''}`;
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
  if (row.meta.humanLooks === 0 && row.meta.aiLooks > 0) tags.push('<em class="obadge ai" title="外形由 AI 初评，等待人工盲评修正">AI初评</em>');
  if (row.meta.defaulted.length > 0 && row.scores.total !== null) tags.push('<em class="obadge def" title="动作项暂按默认 50 分计入，人工盲评后自动修正">默认动作</em>');
  return tags.length ? ` ${tags.join('')}` : '';
}

export function overallChart(o: Overall, view: OverallView, hrefOf: (row: OverallRow) => string | null): string {
  const rows = sortRows(o.models, view).map((r, i) => {
    const v = r.scores[view];
    const href = hrefOf(r);
    const name = href ? `<a href="${href}">${esc(r.name)}</a>` : esc(r.name);
    return `<div class="orow${v === null ? ' missing' : ''}" title="${esc(tip(r))}">
      <span class="rank">${v === null ? '' : `#${i + 1}`}</span><span class="oname">${name}${badges(r)}</span>${bar(r, o, view)}
      <b class="oval">${v === null ? '暂缺' : v.toFixed(1)}</b><span class="oci">${r.ci[view] ? `${r.ci[view]![0].toFixed(1)}–${r.ci[view]![1].toFixed(1)}` : ''}</span>
    </div>`;
  }).join('');
  const legend = view === 'total' ? ['battle', 'looks', 'read', 'appeal', 'smooth'] : view === 'action' ? ['read', 'appeal', 'smooth'] : [view];
  const hasAnchor = o.anchorMean?.[view] !== null && o.anchorMean?.[view] !== undefined;
  const hasDefault = o.models.some(m => (m.meta?.defaulted.length ?? 0) > 0);
  return `<div class="overall-chart">${rows}</div>
    <div class="olegend">${legend.map(k => `<span><i class="seg s-${k}"></i>${SCORE_LABEL[k as ScoreKey]}</span>`).join('')}${hasDefault ? '<span><i class="seg s-read is-default"></i>动作默认 50</span>' : ''}<span><i class="seg pending"></i>待评</span>${hasAnchor ? '<span><i class="anchor-key"></i>锚点平均</span>' : ''}<span><i class="err-key"></i>95% 区间</span></div>`;
}

function sourceNote(art: ArtResult, boardVersion: number, campaign: string): string {
  const s = art.sources;
  const ver = `战斗分取自 v${art.boardVersion}${art.boardVersion !== boardVersion ? `（当前看的是 v${boardVersion}）` : ''}`;
  const blindLink = `<a href="?${new URLSearchParams({ mode: 'blind', campaign })}">去盲评修正</a>`;
  if (!s) {
    return `${ver}；盲评 ${art.votes} 票，单人评审，锚点不参加盲评。缺项的模型不排名次，标“暂缺”。${blindLink}`;
  }
  const parts: string[] = [];
  if (s.humanVotes) parts.push(`人工 ${s.humanVotes} 票`);
  if (s.aiVotes) parts.push(`AI 外形初评 ${s.aiVotes} 票（权重 ${s.aiWeight}）`);
  const act = s.defaultActionScore !== null ? `；未人评动作暂按默认 ${s.defaultActionScore} 分计入，人工盲评后自动修正` : '';
  return `${ver}；${parts.join(' + ') || '暂无盲评票'}${act}；锚点不参加盲评。${blindLink}`;
}

/** 赛季页「总评」一节；art 没有 overall（没跑过 pnpm eval art 或旧结果）时给出提示 */
export function overallSection(art: ArtResult | null, boardVersion: number, campaign: string, hrefOf: (row: OverallRow) => string | null): string {
  const cmd = `pnpm eval art eval/campaigns/${esc(campaign)}.json`;
  if (!art?.overall) return `<p class="note">还没有总评。运行 <code>${cmd}</code> 生成（没有盲评票时只算战斗分）。</p>`;
  const o = art.overall;
  const pctW = (x: number) => `${Math.round(x * 100)}%`;
  const availSources = (['combined', 'human', 'ai'] as const).filter(k => art.overallViews?.[k]);
  const sourceTabs = availSources.length > 1
    ? `<div class="tabs overall-sources">${availSources.map((k, i) => `<a href="#" data-source="${k}"${i === 0 ? ' class="cur"' : ''}>${SOURCE_LABEL[k]}</a>`).join('')}</div>`
    : '';
  return `<div class="overall-bar">${sourceTabs}<div class="tabs overall-tabs">${OVERALL_VIEWS.map(([k, t], i) => `<a href="#" data-view="${k}"${i === 0 ? ' class="cur"' : ''}>${t}</a>`).join('')}</div></div>
    <div id="overall-body">${overallChart(o, 'total', hrefOf)}</div>
    <p class="note">0–100 = 对上平均水平的对手有多大把握胜出。总分 = 战斗 ${pctW(o.weights.battle)} + 外形 ${pctW(o.weights.looks)} + 动作 ${pctW(o.weights.action)}；动作 = 好读 ${pctW(o.actionWeights.read)} + 好看 ${pctW(o.actionWeights.appeal)} + 流畅 ${pctW(o.actionWeights.smooth)}。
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
    return `<div class="wbar"><span>${SCORE_LABEL[k]}</span><div class="track">${v === null ? '<i class="seg pending" style="width:100%">待评</i>' : `<i class="seg s-${k}${isDef ? ' is-default' : ''}" style="width:${v}%" title="${isDef ? '默认分，待人工盲评修正' : ''}"></i>`}</div><b>${fmtScore(v)}</b></div>`;
  };
  return `<div class="work-scores">${keys.map(cell).join('')}<div class="wtotal">总分 <b>${row.scores.total === null ? '暂缺' : row.scores.total.toFixed(1)}</b>${row.kind === 'anchor' ? '<small>锚点不参加盲评</small>' : ''}</div></div>`;
}
