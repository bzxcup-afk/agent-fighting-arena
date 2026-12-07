import { list, t, withLanguage } from './i18n';
import type { ArtResult, Board, BoardMode, BoardWork, TournamentProvenance, VersionEntry } from '@arena/eval';
import { artLabel, boardHref, engineLabel, pairCell, pairGames, pct, previewHref, ranked, replayHref, versionOptions, type CampaignRef } from './board-model';
import { campaignList, campaignVersions, loadArt, loadBoard, pickVersion } from './load';
import { workHref } from './work-model';
import { bindOverall, overallSection } from './overall-ui';

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const heat = (r: number) => `hsl(${Math.round(r * 120)}, 55%, 55%)`;
const who = (w: BoardWork) => (w.kind === 'anchor' ? t("锚点") : esc(w.contestant ?? ''));
const signed = (x: number | null) => (x === null ? '—' : t("{0}{1} 个百分点", x >= 0 ? '+' : '', (x * 100).toFixed(1)));

function modelTable(board: Board, set: BoardMode): string {
  const rows = board.models[set];
  if (!rows) return `<p>${t("通用 AI 循环赛未运行。")}</p>`;
  const info = new Map(board.contestants.map(c => [c.id, `${c.host} / ${c.model}${c.effort ? t("（{0}）", c.effort) : ''}`]));
  return `<table><tr><th>${t("参赛配置")}</th><th>${t("宿主 / 模型")}</th><th>${t("作品数")}</th><th>${t("平均得分率")}</th><th>${t("95% 区间")}</th><th>${t("仅跨模型")}</th></tr>${rows.map(m => `<tr><td>${esc(m.contestant)}</td><td>${esc(info.get(m.contestant) ?? '')}</td><td>${m.works}</td><td><b>${pct(m.mean)}</b></td><td>${m.ci ? `${pct(m.ci[0])} – ${pct(m.ci[1])}` : '—'}</td><td>${pct(m.crossModelMean)}</td></tr>`).join('')}</table><p class="note">${t("区间以作品为单位重抽（两层自助法）；作品数少时区间很宽，这是如实反映。")}</p>`;
}

function cards(board: Board, set: BoardMode, ref: CampaignRef): string {
  return `<div class="cards">${ranked(board, set).map((w, i) => `<div class="card">
    <div><span class="rank">#${i + 1}</span><b>${esc(w.name)}</b></div>
    <div class="key">${esc(w.key)}</div>
    <div>${who(w)}${w.attempt ? " " + t("· 第 {0} 次", w.attempt) : ''}</div>
    <div>${t("自带 AI {0} · 通用 AI {1}", set === 'own' ? `<b>${pct(w.own.rate)}</b>` : pct(w.own.rate), set === 'generic' ? `<b>${pct(w.generic?.rate)}</b>` : pct(w.generic?.rate))}</div>
    <div class="hash">${w.hash ? t("哈希 {0}", esc(w.hash.slice(0, 12))) : ''}</div>
    <a href="${workHref(ref, w.entryId, set)}">${t("作品页")}</a> · <a href="${previewHref(ref, w.entryId)}">${t("看外形")}</a>
  </div>`).join('')}</div>`;
}

function matrix(board: Board, set: BoardMode): string {
  const ws = ranked(board, set);
  const head = `<tr><th></th>${ws.map(w => `<th class="col">${esc(w.name)}</th>`).join('')}</tr>`;
  const body = ws.map(a => `<tr><th>${esc(a.name)}</th>${ws.map(b => {
    if (a.key === b.key) return '<td class="self"></td>';
    const c = pairCell(board, set, a.key, b.key);
    const r = c.played ? c.score / c.played : 0;
    return `<td data-a="${esc(a.key)}" data-b="${esc(b.key)}" style="background:${heat(r)}" title="${t("{0} 对 {1}：{2}/{3}", esc(a.name), esc(b.name), c.score, c.played)}">${c.played ? Math.round(r * 100) : ''}</td>`;
  }).join('')}</tr>`).join('');
  return `<table class="matrix">${head}${body}</table><p class="note">${t("格子 = 行作品对列作品的得分率（两边各打，胜 1、平 0.5）。点格子看换边对局。")}</p><div id="pair"></div>`;
}

function pairPanel(board: Board, set: BoardMode, ref: CampaignRef, a: string, b: string): string {
  const name = (k: string) => board.works.find(w => w.key === k)?.name ?? k;
  const g = pairGames(board, set, a, b);
  const games = (ms: typeof g.aAsP1) => `<table><tr><th>${t("起始距离")}</th><th>${t("种子")}</th><th>${t("胜者")}</th><th>${t("局分")}</th><th></th></tr>${ms.map(m =>
    `<tr><td>${m.startX}</td><td>${m.seed}</td><td>${m.winner === null ? t("平局") : esc(name(m.winner === 0 ? m.p1 : m.p2))}</td><td>${m.wins[0]} : ${m.wins[1]}</td><td><a href="${replayHref(ref, set, m.index)}">${t("看回放")}</a></td></tr>`).join('')}</table>`;
  return `<h2>${esc(name(a))} vs ${esc(name(b))}</h2><div class="pair"><div><h3>${t("{0} 当 P1", esc(name(a)))}</h3>${games(g.aAsP1)}</div><div><h3>${t("{0} 当 P1", esc(name(b)))}</h3>${games(g.bAsP1)}</div></div>`;
}

function subTable(board: Board): string {
  return `<table><tr><th>${t("参赛配置")}</th><th>${t("尝试")}</th><th>${t("报名")}</th><th>${t("有效报名率")}</th><th>${t("默认人偶")}</th><th>${t("失败构建")}</th><th>${t("输入 token")}</th><th>${t("输出 token")}</th><th>${t("成本")}</th><th>${t("调参增益")}</th></tr>${board.sub.map(s => `<tr><td>${esc(s.contestant)}</td><td>${s.attempts}</td><td>${s.submitted}</td><td>${pct(s.validRate)}</td><td>${pct(s.defaultBodyRate)}</td><td>${s.failedBuilds}</td><td>${s.tokens.input}</td><td>${s.tokens.output}</td><td>${s.costUsd === null ? (board.pricingSource ? '—' : t("无价目表")) : `$${s.costUsd.toFixed(2)}`}</td><td>${signed(s.tuningGain)}</td></tr>`).join('')}</table>`;
}

const short = (h: string | null) => (h ? `<code>${esc(h.replace(/^sha256:/, '').slice(0, 12))}</code>` : t("未记录"));

function versionBar(board: Board, versions: VersionEntry[], ref: CampaignRef, set: BoardMode): string {
  const s = board.snapshot;
  const tournament = s.tournament.own;
  const latest = Math.max(...versions.map(e => e.v));
  const opts = versionOptions(versions, ref.v).map(o => `<option value="${o.v}"${o.selected ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
  return `<div class="ver"><label>${t("版本")} <select id="ver">${opts}</select></label>
    <span>${t("发布于 {0} UTC", esc(s.publishedAt.slice(0, 16).replace('T', ' ')))}</span>
    <span>${t("规则 {0} · 平衡 {1} · D = {2}", esc(tournament.rules), esc(tournament.balance), tournament.delay)}</span>
    <span>${t("赛果 id {0}", short(s.id))}</span></div>
    ${ref.v !== latest ? `<p class="old">${t("这是旧版本 v{0}。", ref.v)}<a href="${boardHref({ name: ref.name, v: latest }, set)}">${t("看最新的 v{0}", latest)}</a></p>` : ''}`;
}

function provenance(board: Board): string {
  const s = board.snapshot;
  const row = (label: string, tournament: TournamentProvenance | null) => (tournament
    ? `<tr><td>${label}</td><td>${tournament.matches}</td><td>${list(tournament.startXs)}</td><td>${tournament.repeats}</td><td>${tournament.seed}</td><td>${esc(engineLabel(tournament.engine))}</td><td>${short(tournament.replayDigest)}</td></tr>`
    : `<tr><td>${label}</td><td colspan="6">${t("未运行")}</td></tr>`);
  const works = board.works.map(w => `<tr><td>${esc(w.key)}</td><td>${short(w.hash)}</td><td>${short(w.prov.packHash)}</td><td>${short(w.prov.brainHash)}</td><td>${esc(w.prov.builder ?? '—')}</td><td>${esc(w.prov.image ?? '—')}</td><td>${short(w.prov.imageId)}</td></tr>`).join('');
  return `<table><tr><th>${t("循环赛")}</th><th>${t("场数")}</th><th>${t("起始距离")}</th><th>${t("每组种子数")}</th><th>${t("种子")}</th><th>${t("引擎提交")}</th><th>${t("回放摘要")}</th></tr>${row(t("自带 AI"), s.tournament.own)}${row(t("通用 AI"), s.tournament.generic)}</table>
    <p class="note">${t("发布时的代码 {0}；区间用自助法 {1} 次、种子 {2}。每个版本的完整记录在仓库的 {3}，同一份赛果在任何机器上重新发布得到同一个赛果 id。", esc(engineLabel(s.publisher)), s.bootstrap.iterations, s.bootstrap.seed, `<code>eval/results/${esc(board.name)}.json</code>`)}</p>
    <table><tr><th>${t("作品")}</th><th>${t("报名哈希")}</th><th>${t("帧表哈希")}</th><th>${t("AI 哈希")}</th><th>${t("构建")}</th><th>${t("镜像")}</th><th>${t("镜像 id")}</th></tr>${works}</table>`;
}

/** 盲评各题的表格标题；v1 结果只有前两题 */
const ART_TABLES: [keyof ArtResult['criteria'], string][] = [['looks', t("外形更好看")], ['read', t("招式更好读")], ['appeal', t("招式更好看")], ['smooth', t("动作更流畅")]];

function artSection(art: ArtResult | null, name: string): string {
  if (!art) {
    const blindLink = `<a href="${withLanguage(`?${new URLSearchParams({ mode: 'blind', campaign: name })}`)}">${t("盲评页")}</a>`;
    return `<p class="note">${t("还没有盲评结果。生成盲评集：{0}，在 {1} 评完、导出到 {2}，再运行 {3}。",
      `<code>pnpm eval blind eval/campaigns/${esc(name)}.json</code>`, blindLink,
      `<code>eval/art/${esc(name)}.json</code>`, `<code>pnpm eval art eval/campaigns/${esc(name)}.json</code>`)}</p>`;
  }
  const table = (title: string, c: ArtResult['criteria']['looks']) => `<h3>${title}</h3>
    <table><tr><th>${t("作品")}</th><th>${t("参赛配置")}</th><th>${t("评分（95% 区间）")}</th><th>${t("胜 / 负 / 平")}</th></tr>${c.works.map(w => `<tr><td>${esc(w.name)}</td><td>${w.contestant ? esc(w.contestant) : t("锚点")}</td><td>${artLabel(w.rating, w.ci)}</td><td>${w.wins} / ${w.losses} / ${w.ties}</td></tr>`).join('')}</table>
    <table><tr><th>${t("参赛配置")}</th><th>${t("作品数")}</th><th>${t("平均评分（95% 区间）")}</th></tr>${c.models.map(m => `<tr><td>${esc(m.contestant)}</td><td>${m.works}</td><td>${artLabel(m.mean, m.ci)}</td></tr>`).join('')}</table>`;
  const raterDesc = art.sources
    ? `${art.sources.humanVotes ? t("人工 {0} 票", art.sources.humanVotes) : ''}${art.sources.humanVotes && art.sources.aiVotes ? ' + ' : ''}${art.sources.aiVotes ? t("AI 外形初评 {0} 票（权重 {1}）", art.sources.aiVotes, art.sources.aiWeight) : ''}`
    : t("单人盲评，{0} 票", art.votes);
  return `<p class="note">${t("{0}，基于 v{1} 的作品；不计入主分。评分 1000 = 虚拟平均对手，高 400 分约等于 10 倍的\"被选中\"强度。{2}", raterDesc, art.boardVersion, art.excluded.length ? t("不参加：{0}。", list(art.excluded.map(e => t("{0}（{1}）", esc(e.key), esc(e.reason))))) : '')}<a href="${withLanguage(`?${new URLSearchParams({ mode: 'blind', campaign: name })}`)}">${t("继续盲评")}</a></p>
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
      root.innerHTML = `<h1>${t("战役")}</h1><p class="note">${t("选一个战役看排名、对阵和溯源。正式赛季（s 开头）标金色。")}</p><div class="cards campaigns">${list.map(n => `<a class="card${/^s\d+-/.test(n) ? ' season' : ''}" href="${withLanguage(`?${new URLSearchParams({ mode: 'board', campaign: n })}`)}">${esc(n)}</a>`).join('')}</div>`;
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
    <div class="tabs">${tab('own', t("自带 AI（主分）"))}${tab('generic', t("通用 AI（只比招式）"))}</div>
    <h2>${t("总评")}</h2>${overallSection(art, ref.v, ref.name, hrefOf)}
    <h2>${t("主分")}</h2>${modelTable(board, set)}
    <h2>${t("作品")}</h2>${cards(board, set, ref)}
    <h2>${t("对阵")}</h2>${board.matches[set] ? matrix(board, set) : `<p>${t("通用 AI 循环赛未运行。")}</p>`}
    <h2>${t("分项分")}</h2>${subTable(board)}
    <h2>${t("美术盲评")}</h2>${artSection(art, ref.name)}
    <h2>${t("溯源")}</h2>${provenance(board)}`;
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
