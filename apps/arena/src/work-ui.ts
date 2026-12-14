import { t } from './i18n';
import type { BoardMode, BoardWork } from '@arena/eval';
import { boardHref, pct, previewHref, replayHref, type CampaignRef } from './board-model';
import { campaignIndex, campaignVersions, fighterBase, loadArt, loadBoard, loadFighter, pickVersion } from './load';
import { workScoreBars } from './overall-ui';
import { mdToHtml } from './md';
import { esc, moveTable, num } from './move-table';
import { moveRows, opponents, usageSummary, workHref } from './work-model';

export async function startWork(q: URLSearchParams): Promise<void> {
  document.body.dataset.mode = 'work';
  const root = document.getElementById('board')!;
  root.hidden = false;
  const name = q.get('campaign');
  const entry = q.get('entry');
  if (!name || !entry) throw new Error(t("作品页需要 campaign 和 entry 参数"));
  const versions = await campaignVersions(name);
  const ref: CampaignRef = { name, v: pickVersion(versions, q.get('v')) };
  const [board, index, art] = await Promise.all([loadBoard(ref), campaignIndex(ref), loadArt(name)]);
  const w: BoardWork | undefined = board.works.find(x => x.entryId === entry);
  const e = index.find(x => x.id === entry);
  if (!w || !e) throw new Error(t("战役 {0} v{1} 里没有作品 \"{2}\"", name, ref.v, entry));
  const set: BoardMode = q.get('set') === 'generic' ? 'generic' : 'own';
  const fighter = await loadFighter(e);
  const design = e.files.includes('DESIGN.md') ? await (await fetch(fighterBase(e) + 'DESIGN.md')).text() : null;
  const usage = w.usage ? (set === 'own' ? w.usage.own : w.usage.generic) : null;
  const rows = moveRows(fighter.def, w.cost, usage);
  const tab = (s: BoardMode, label: string) => `<a class="${s === set ? 'cur' : ''}" href="${workHref(ref, entry, s)}">${label}</a>`;
  const sum = usage ? usageSummary(usage) : null;
  const opp = opponents(board, set, w.key);
  const score = set === 'own' ? w.own : w.generic;

  root.innerHTML = `<p><a href="${boardHref(ref, set)}">${t("← 返回 {0} v{1} 排名", esc(board.name), ref.v)}</a></p>
    <h1>${esc(w.name)}</h1>
    <div class="work-meta">
      <span>${esc(w.key)}</span>
      <span>${w.kind === 'anchor' ? t("锚点") : t("{0} · 第 {1} 次", esc(w.contestant ?? ''), w.attempt)}</span>
      ${w.author ? `<span>${esc(w.author.model)} / ${esc(w.author.host)}</span>` : ''}
      <span>${t("得分率")} <b>${pct(score?.rate)}</b></span>
      ${w.cost ? `<span>${t("成本 {0} / {1}", w.cost.total, w.cost.budget)}</span>` : ''}
      ${w.defaultBody ? `<span class="flag">${t("默认人偶")}</span>` : ''}
      <span>${t("看外形：{0}", ['side', 'front', 'back'].map(v => `<a href="${previewHref(ref, entry).replace('view=side', `view=${v}`)}">${{ side: t("侧面"), front: t("正面"), back: t("背面") }[v]}</a>`).join(' · '))}</span>
    </div>
    ${art?.overall && art.boardVersion === ref.v ? workScoreBars(art.overall.works.find(x => x.id === w.key)) : ''}
    <div class="tabs">${tab('own', t("自带 AI"))}${tab('generic', t("通用 AI"))}</div>
    <div class="work-cols">
      <section class="design"><h2>${t("设计说明")}</h2>${design !== null ? mdToHtml(design) : `<p class="note">${w.usage ? t("没有提交设计说明（DESIGN.md）。") : t("此版本（P3b 之前发布）没有附带设计说明。")}</p>`}</section>
      <section class="actual"><h2>${t("实际打法")}</h2>
        ${sum ? `<p>${t("{0} 场、{1} 局；每局造成伤害 {2}、承受 {3}；每场在收招中被打 {4} 次。", sum.matches, sum.rounds, num(sum.dealtPerRound), num(sum.takenPerRound), num(sum.punishedPerMatch, 1))}</p>`
          : `<p class="note">${w.usage ? t("通用 AI 循环赛未运行。") : t("此版本（P3b 之前发布）没有使用统计，只显示帧数据。")}</p>`}
        ${moveTable(rows, !!usage)}
        <p class="note">${t("帧数优势按第一个生效帧命中 / 被防计算（与 AI 读到的招式表同口径）；\"常挥空\"要求至少 {0} 次使用、挥空率 ≥ 40%。", 10)}</p>
      </section>
    </div>
    <h2>${t("对手")}</h2>
    ${opp.length ? `<table><tr><th>${t("对手")}</th><th>${t("场数")}</th><th>${t("得分")}</th><th>${t("得分率")}</th><th></th></tr>${opp.map(o => `<tr><td>${esc(o.name)}</td><td>${o.played}</td><td>${o.score}</td><td>${pct(o.rate)}</td><td>${([[o.win, t("看胜局")], [o.loss, t("看负局")], [o.draw, t("看平局")]] as const).filter(([i]) => i !== null).map(([i, label]) => `<a href="${replayHref(ref, set, i!)}">${label}</a>`).join(' · ')}</td></tr>`).join('')}</table><p class="note">${t("每种结果打开编号最小的一场。")}</p>` : `<p>${t("该模式没有对局。")}</p>`}`;
}
