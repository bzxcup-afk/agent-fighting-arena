import type { BoardMode, BoardWork } from '@arena/eval';
import { boardHref, pct, previewHref, replayHref, type CampaignRef } from './board-model';
import { campaignIndex, campaignVersions, fighterBase, loadBoard, loadFighter, pickVersion } from './load';
import { mdToHtml } from './md';
import { moveRows, opponents, usageSummary, workHref, type MoveRow } from './work-model';

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = (x: number | null, d = 0) => (x === null ? '—' : x.toFixed(d));
const signed = (x: number | null) => (x === null ? '—' : `${x >= 0 ? '+' : ''}${x}`);

function moveTable(rows: MoveRow[], hasUsage: boolean): string {
  const head = `<tr><th>招式</th><th>积木</th><th>前摇</th><th>生效</th><th>收招</th><th>伤害</th><th>命中优势</th><th>被防优势</th><th>射程</th><th>成本</th>${
    hasUsage ? '<th>使用</th><th>命中</th><th>被挡</th><th>挥空</th><th>伤害占比</th><th></th>' : ''}</tr>`;
  const body = rows.map(r => `<tr class="${r.flags.includes('没用过') ? 'unused' : ''}"><td>${esc(r.slot)}</td><td>${esc(r.block)}</td><td>${num(r.startup)}</td><td>${num(r.active)}</td><td>${num(r.recovery)}</td><td>${num(r.damage)}</td><td>${signed(r.onHit)}</td><td>${signed(r.onBlock)}</td><td>${num(r.reach)}</td><td>${num(r.cost)}</td>${
    hasUsage ? `<td>${num(r.uses)}</td><td>${pct(r.hitRate)}</td><td>${pct(r.blockRate)}</td><td>${pct(r.whiffRate)}</td><td>${pct(r.damageShare)}</td><td>${r.flags.map(f => `<span class="flag">${esc(f)}</span>`).join('')}</td>` : ''}</tr>`).join('');
  return `<table class="moves">${head}${body}</table>`;
}

export async function startWork(q: URLSearchParams): Promise<void> {
  document.body.dataset.mode = 'work';
  const root = document.getElementById('board')!;
  root.hidden = false;
  const name = q.get('campaign');
  const entry = q.get('entry');
  if (!name || !entry) throw new Error('作品页需要 campaign 和 entry 参数');
  const versions = await campaignVersions(name);
  const ref: CampaignRef = { name, v: pickVersion(versions, q.get('v')) };
  const [board, index] = await Promise.all([loadBoard(ref), campaignIndex(ref)]);
  const w: BoardWork | undefined = board.works.find(x => x.entryId === entry);
  const e = index.find(x => x.id === entry);
  if (!w || !e) throw new Error(`战役 ${name} v${ref.v} 里没有作品 "${entry}"`);
  const set: BoardMode = q.get('set') === 'generic' ? 'generic' : 'own';
  const fighter = await loadFighter(e);
  const design = e.files.includes('DESIGN.md') ? await (await fetch(fighterBase(e) + 'DESIGN.md')).text() : null;
  const usage = w.usage ? (set === 'own' ? w.usage.own : w.usage.generic) : null;
  const rows = moveRows(fighter.def, w.cost, usage);
  const tab = (s: BoardMode, label: string) => `<a class="${s === set ? 'cur' : ''}" href="${workHref(ref, entry, s)}">${label}</a>`;
  const sum = usage ? usageSummary(usage) : null;
  const opp = opponents(board, set, w.key);
  const score = set === 'own' ? w.own : w.generic;

  root.innerHTML = `<p><a href="${boardHref(ref, set)}">← 返回 ${esc(board.name)} v${ref.v} 排名</a></p>
    <h1>${esc(w.name)}</h1>
    <div class="work-meta">
      <span>${esc(w.key)}</span>
      <span>${w.kind === 'anchor' ? '锚点' : `${esc(w.contestant ?? '')} · 第 ${w.attempt} 次`}</span>
      ${w.author ? `<span>${esc(w.author.model)} / ${esc(w.author.host)}</span>` : ''}
      <span>得分率 <b>${pct(score?.rate)}</b></span>
      ${w.cost ? `<span>成本 ${w.cost.total} / ${w.cost.budget}</span>` : ''}
      ${w.defaultBody ? '<span class="flag">默认人偶</span>' : ''}
      <span>看外形：${['side', 'front', 'back'].map(v => `<a href="${previewHref(ref, entry).replace('view=side', `view=${v}`)}">${{ side: '侧面', front: '正面', back: '背面' }[v]}</a>`).join(' · ')}</span>
    </div>
    <div class="tabs">${tab('own', '自带 AI')}${tab('generic', '通用 AI')}</div>
    <div class="work-cols">
      <section class="design"><h2>设计说明</h2>${design !== null ? mdToHtml(design) : `<p class="note">${w.usage ? '没有提交设计说明（DESIGN.md）。' : '此版本（P3b 之前发布）没有附带设计说明。'}</p>`}</section>
      <section class="actual"><h2>实际打法</h2>
        ${sum ? `<p>${sum.matches} 场、${sum.rounds} 局；每局造成伤害 ${num(sum.dealtPerRound)}、承受 ${num(sum.takenPerRound)}；每场在收招中被打 ${num(sum.punishedPerMatch, 1)} 次。</p>`
          : `<p class="note">${w.usage ? '通用 AI 循环赛未运行。' : '此版本（P3b 之前发布）没有使用统计，只显示帧数据。'}</p>`}
        ${moveTable(rows, !!usage)}
        <p class="note">帧数优势按第一个生效帧命中 / 被防计算（与 AI 读到的招式表同口径）；"常挥空"要求至少 ${10} 次使用、挥空率 ≥ 40%。</p>
      </section>
    </div>
    <h2>对手</h2>
    ${opp.length ? `<table><tr><th>对手</th><th>场数</th><th>得分</th><th>得分率</th><th></th></tr>${opp.map(o => `<tr><td>${esc(o.name)}</td><td>${o.played}</td><td>${o.score}</td><td>${pct(o.rate)}</td><td>${o.replay === null ? '' : `<a href="${replayHref(ref, set, o.replay)}">看一场</a>`}</td></tr>`).join('')}</table><p class="note">"看一场"优先打开输掉的那场。</p>` : '<p>该模式没有对局。</p>'}`;
}
