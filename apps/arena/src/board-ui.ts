import type { ArtResult, Board, BoardMode, BoardWork, TournamentProvenance, VersionEntry } from '@arena/eval';
import { artLabel, boardHref, engineLabel, pairCell, pairGames, pct, previewHref, ranked, replayHref, versionOptions, type CampaignRef } from './board-model';
import { campaignList, campaignVersions, loadArt, loadBoard, pickVersion } from './load';
import { workHref } from './work-model';
import { bindOverall, overallSection } from './overall-ui';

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
    <a href="${workHref(ref, w.entryId, set)}">作品页</a> · <a href="${previewHref(ref, w.entryId)}">看外形</a>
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

const short = (h: string | null) => (h ? `<code>${esc(h.replace(/^sha256:/, '').slice(0, 12))}</code>` : '未记录');

function versionBar(board: Board, versions: VersionEntry[], ref: CampaignRef, set: BoardMode): string {
  const s = board.snapshot;
  const t = s.tournament.own;
  const latest = Math.max(...versions.map(e => e.v));
  const opts = versionOptions(versions, ref.v).map(o => `<option value="${o.v}"${o.selected ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
  return `<div class="ver"><label>版本 <select id="ver">${opts}</select></label>
    <span>发布于 ${esc(s.publishedAt.slice(0, 16).replace('T', ' '))} UTC</span>
    <span>规则 ${esc(t.rules)} · 平衡 ${esc(t.balance)} · D = ${t.delay}</span>
    <span>赛果 id ${short(s.id)}</span></div>
    ${ref.v !== latest ? `<p class="old">这是旧版本 v${ref.v}。<a href="${boardHref({ name: ref.name, v: latest }, set)}">看最新的 v${latest}</a></p>` : ''}`;
}

function provenance(board: Board): string {
  const s = board.snapshot;
  const row = (label: string, t: TournamentProvenance | null) => (t
    ? `<tr><td>${label}</td><td>${t.matches}</td><td>${t.startXs.join('、')}</td><td>${t.repeats}</td><td>${t.seed}</td><td>${esc(engineLabel(t.engine))}</td><td>${short(t.replayDigest)}</td></tr>`
    : `<tr><td>${label}</td><td colspan="6">未运行</td></tr>`);
  const works = board.works.map(w => `<tr><td>${esc(w.key)}</td><td>${short(w.hash)}</td><td>${short(w.prov.packHash)}</td><td>${short(w.prov.brainHash)}</td><td>${esc(w.prov.builder ?? '—')}</td><td>${esc(w.prov.image ?? '—')}</td><td>${short(w.prov.imageId)}</td></tr>`).join('');
  return `<table><tr><th>循环赛</th><th>场数</th><th>起始距离</th><th>每组种子数</th><th>种子</th><th>引擎提交</th><th>回放摘要</th></tr>${row('自带 AI', s.tournament.own)}${row('通用 AI', s.tournament.generic)}</table>
    <p class="note">发布时的代码 ${esc(engineLabel(s.publisher))}；区间用自助法 ${s.bootstrap.iterations} 次、种子 ${s.bootstrap.seed}。每个版本的完整记录在仓库的 <code>eval/results/${esc(board.name)}.json</code>，同一份赛果在任何机器上重新发布得到同一个赛果 id。</p>
    <table><tr><th>作品</th><th>报名哈希</th><th>帧表哈希</th><th>AI 哈希</th><th>构建</th><th>镜像</th><th>镜像 id</th></tr>${works}</table>`;
}

/** 盲评各题的表格标题；v1 结果只有前两题 */
const ART_TABLES: [keyof ArtResult['criteria'], string][] = [['looks', '外形更好看'], ['read', '招式更好读'], ['appeal', '招式更好看'], ['smooth', '动作更流畅']];

function artSection(art: ArtResult | null, name: string): string {
  if (!art) return `<p class="note">还没有盲评结果。生成盲评集：<code>pnpm eval blind eval/campaigns/${esc(name)}.json</code>，在 <a href="?${new URLSearchParams({ mode: 'blind', campaign: name })}">盲评页</a> 评完、导出到 <code>eval/art/${esc(name)}.json</code>，再运行 <code>pnpm eval art eval/campaigns/${esc(name)}.json</code>。</p>`;
  const table = (title: string, c: ArtResult['criteria']['looks']) => `<h3>${title}</h3>
    <table><tr><th>作品</th><th>参赛配置</th><th>评分（95% 区间）</th><th>胜 / 负 / 平</th></tr>${c.works.map(w => `<tr><td>${esc(w.name)}</td><td>${w.contestant ? esc(w.contestant) : '锚点'}</td><td>${artLabel(w.rating, w.ci)}</td><td>${w.wins} / ${w.losses} / ${w.ties}</td></tr>`).join('')}</table>
    <table><tr><th>参赛配置</th><th>作品数</th><th>平均评分（95% 区间）</th></tr>${c.models.map(m => `<tr><td>${esc(m.contestant)}</td><td>${m.works}</td><td>${artLabel(m.mean, m.ci)}</td></tr>`).join('')}</table>`;
  const raterDesc = art.sources
    ? `${art.sources.humanVotes ? `人工 ${art.sources.humanVotes} 票` : ''}${art.sources.humanVotes && art.sources.aiVotes ? ' + ' : ''}${art.sources.aiVotes ? `AI 外形初评 ${art.sources.aiVotes} 票（权重 ${art.sources.aiWeight}）` : ''}`
    : `单人盲评，${art.votes} 票`;
  return `<p class="note">${raterDesc}，基于 v${art.boardVersion} 的作品；不计入主分。评分 1000 = 虚拟平均对手，高 400 分约等于 10 倍的"被选中"强度。${art.excluded.length ? `不参加：${art.excluded.map(e => `${esc(e.key)}（${esc(e.reason)}）`).join('、')}。` : ''}<a href="?${new URLSearchParams({ mode: 'blind', campaign: name })}">继续盲评</a></p>
    ${ART_TABLES.filter(([k]) => art.criteria[k]).map(([k, t]) => table(t, art.criteria[k]!)).join('')}`;
}

export async function startBoard(q: URLSearchParams): Promise<void> {
  document.body.dataset.mode = 'board';
  const root = document.getElementById('board')!;
  root.hidden = false;
  let campaign = q.get('campaign');
  if (!campaign) {
    const list = await campaignList();
    if (list.length !== 1) {
      root.innerHTML = `<h1>战役</h1><p class="note">选一个战役看排名、对阵和溯源。正式赛季（s 开头）标金色。</p><div class="cards campaigns">${list.map(n => `<a class="card${/^s\d+-/.test(n) ? ' season' : ''}" href="?${new URLSearchParams({ mode: 'board', campaign: n })}">${esc(n)}</a>`).join('')}</div>`;
      return;
    }
    campaign = list[0]!;
  }
  const versions = await campaignVersions(campaign);
  const ref: CampaignRef = { name: campaign, v: pickVersion(versions, q.get('v')) };
  const [board, art] = await Promise.all([loadBoard(ref), loadArt(ref.name)]);
  const set: BoardMode = q.get('set') === 'generic' ? 'generic' : 'own';
  const tab = (s: BoardMode, label: string) => `<a class="${s === set ? 'cur' : ''}" href="${boardHref(ref, s)}">${label}</a>`;
  // 模型 → 它的第一件作品的作品页
  const hrefOf = (row: { id: string }) => {
    const w = board.works.find(x => x.kind !== 'anchor' && x.contestant === row.id);
    return w ? workHref(ref, w.entryId, 'own') : null;
  };
  root.innerHTML = `<h1>${esc(board.name)}</h1>
    ${versionBar(board, versions, ref, set)}
    <div class="tabs">${tab('own', '自带 AI（主分）')}${tab('generic', '通用 AI（只比招式）')}</div>
    <h2>总评</h2>${overallSection(art, ref.v, ref.name, hrefOf)}
    <h2>主分</h2>${modelTable(board, set)}
    <h2>作品</h2>${cards(board, set, ref)}
    <h2>对阵</h2>${board.matches[set] ? matrix(board, set) : '<p>通用 AI 循环赛未运行。</p>'}
    <h2>分项分</h2>${subTable(board)}
    <h2>美术盲评</h2>${artSection(art, ref.name)}
    <h2>溯源</h2>${provenance(board)}`;
  bindOverall(root, art, hrefOf);
  root.querySelector('#ver')!.addEventListener('change', e => {
    location.search = boardHref({ name: ref.name, v: Number((e.target as HTMLSelectElement).value) }, set);
  });
  root.querySelector('.matrix')?.addEventListener('click', e => {
    const td = (e.target as HTMLElement).closest('td[data-a]') as HTMLElement | null;
    if (!td) return;
    root.querySelector('#pair')!.innerHTML = pairPanel(board, set, ref, td.dataset.a!, td.dataset.b!);
  });
}
