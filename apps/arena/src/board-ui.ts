import type { Board, BoardMode, BoardWork } from '@arena/eval';
import { boardHref, pairCell, pairGames, pct, previewHref, ranked, replayHref, type CampaignRef } from './board-model';
import { campaignList, loadBoard, resolveCampaign } from './load';

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const heat = (r: number) => `hsl(${Math.round(r * 120)}, 55%, 55%)`;
const who = (w: BoardWork) => (w.kind === 'anchor' ? '锚点' : esc(w.contestant ?? ''));
const signed = (x: number | null) => (x === null ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)} 个百分点`);

function modelTable(board: Board, set: BoardMode): string {
  const rows = board.models[set];
  if (!rows) return '<p>通用 AI 循环赛未运行。</p>';
  const info = new Map(board.contestants.map(c => [c.id, `${c.host} / ${c.model}${c.effort ? `（${c.effort}）` : ''}`]));
  return `<table><tr><th>参赛配置</th><th>宿主 / 模型</th><th>作品数</th><th>平均得分率</th><th>95% 区间</th><th>仅跨模型</th></tr>${
    rows.map(m => `<tr><td>${esc(m.contestant)}</td><td>${esc(info.get(m.contestant) ?? '')}</td><td>${m.works}</td><td><b>${pct(m.mean)}</b></td><td>${m.ci ? `${pct(m.ci[0])} – ${pct(m.ci[1])}` : '—'}</td><td>${pct(m.crossModelMean)}</td></tr>`).join('')
  }</table><p class="note">区间以作品为单位重抽（两层自助法）；作品数少时区间很宽，这是如实反映。</p>`;
}

function cards(board: Board, set: BoardMode, ref: CampaignRef): string {
  return `<div class="cards">${ranked(board, set).map((w, i) => `<div class="card">
    <div><span class="rank">#${i + 1}</span><b>${esc(w.name)}</b></div>
    <div class="key">${esc(w.key)}</div>
    <div>${who(w)}${w.attempt ? ` · 第 ${w.attempt} 次` : ''}</div>
    <div>自带 AI ${set === 'own' ? `<b>${pct(w.own.rate)}</b>` : pct(w.own.rate)} · 通用 AI ${set === 'generic' ? `<b>${pct(w.generic?.rate)}</b>` : pct(w.generic?.rate)}</div>
    <div class="hash">${w.hash ? `哈希 ${esc(w.hash.slice(0, 12))}` : ''}</div>
    <a href="${previewHref(ref, w.entryId)}">看外形</a>
  </div>`).join('')}</div>`;
}

function matrix(board: Board, set: BoardMode): string {
  const ws = ranked(board, set);
  const head = `<tr><th></th>${ws.map(w => `<th class="col">${esc(w.name)}</th>`).join('')}</tr>`;
  const body = ws.map(a => `<tr><th>${esc(a.name)}</th>${ws.map(b => {
    if (a.key === b.key) return '<td class="self"></td>';
    const c = pairCell(board, set, a.key, b.key);
    const r = c.played ? c.score / c.played : 0;
    return `<td data-a="${esc(a.key)}" data-b="${esc(b.key)}" style="background:${heat(r)}" title="${esc(a.name)} 对 ${esc(b.name)}：${c.score}/${c.played}">${c.played ? Math.round(r * 100) : ''}</td>`;
  }).join('')}</tr>`).join('');
  return `<table class="matrix">${head}${body}</table><p class="note">格子 = 行作品对列作品的得分率（两边各打，胜 1、平 0.5）。点格子看换边对局。</p><div id="pair"></div>`;
}

function pairPanel(board: Board, set: BoardMode, ref: CampaignRef, a: string, b: string): string {
  const name = (k: string) => board.works.find(w => w.key === k)?.name ?? k;
  const g = pairGames(board, set, a, b);
  const list = (ms: typeof g.aAsP1) => `<table><tr><th>起始距离</th><th>种子</th><th>胜者</th><th>局分</th><th></th></tr>${ms.map(m =>
    `<tr><td>${m.startX}</td><td>${m.seed}</td><td>${m.winner === null ? '平局' : esc(name(m.winner === 0 ? m.p1 : m.p2))}</td><td>${m.wins[0]} : ${m.wins[1]}</td><td><a href="${replayHref(ref, set, m.index)}">看回放</a></td></tr>`).join('')}</table>`;
  return `<h2>${esc(name(a))} vs ${esc(name(b))}</h2><div class="pair"><div><h3>${esc(name(a))} 当 P1</h3>${list(g.aAsP1)}</div><div><h3>${esc(name(b))} 当 P1</h3>${list(g.bAsP1)}</div></div>`;
}

function subTable(board: Board): string {
  return `<table><tr><th>参赛配置</th><th>尝试</th><th>报名</th><th>有效报名率</th><th>默认人偶</th><th>失败构建</th><th>输入 token</th><th>输出 token</th><th>成本</th><th>调参增益</th></tr>${
    board.sub.map(s => `<tr><td>${esc(s.contestant)}</td><td>${s.attempts}</td><td>${s.submitted}</td><td>${pct(s.validRate)}</td><td>${pct(s.defaultBodyRate)}</td><td>${s.failedBuilds}</td><td>${s.tokens.input}</td><td>${s.tokens.output}</td><td>${s.costUsd === null ? (board.pricingSource ? '—' : '无价目表') : `$${s.costUsd.toFixed(2)}`}</td><td>${signed(s.tuningGain)}</td></tr>`).join('')
  }</table>`;
}

export async function startBoard(q: URLSearchParams): Promise<void> {
  document.body.dataset.mode = 'board';
  const root = document.getElementById('board')!;
  root.hidden = false;
  let campaign = q.get('campaign');
  if (!campaign) {
    const list = await campaignList();
    if (list.length !== 1) {
      root.innerHTML = `<h1>战役</h1><ul>${list.map(n => `<li><a href="?${new URLSearchParams({ mode: 'board', campaign: n })}">${esc(n)}</a></li>`).join('')}</ul>`;
      return;
    }
    campaign = list[0]!;
  }
  const ref = await resolveCampaign(campaign, q.get('v'));
  const board = await loadBoard(ref);
  const set: BoardMode = q.get('set') === 'generic' ? 'generic' : 'own';
  const tab = (s: BoardMode, label: string) => `<a class="${s === set ? 'cur' : ''}" href="${boardHref(ref, s)}">${label}</a>`;
  root.innerHTML = `<h1>${esc(board.name)}</h1>
    <div class="tabs">${tab('own', '自带 AI（主分）')}${tab('generic', '通用 AI（只比招式）')}</div>
    <h2>主分</h2>${modelTable(board, set)}
    <h2>作品</h2>${cards(board, set, ref)}
    <h2>对阵</h2>${board.matches[set] ? matrix(board, set) : '<p>通用 AI 循环赛未运行。</p>'}
    <h2>分项分</h2>${subTable(board)}`;
  root.querySelector('.matrix')?.addEventListener('click', e => {
    const td = (e.target as HTMLElement).closest('td[data-a]') as HTMLElement | null;
    if (!td) return;
    root.querySelector('#pair')!.innerHTML = pairPanel(board, set, ref, td.dataset.a!, td.dataset.b!);
  });
}
