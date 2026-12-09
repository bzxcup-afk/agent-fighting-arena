import { t, groupLabel } from './i18n';
import GENERIC from '@arena/ai-runtime/brains/generic.js?raw';
import type { MatchRecord } from '@arena/harness';
import { duelSeedFromQuery, runDuel, type DuelSide } from './duel-model';
import { groupRoster } from './duel-roster';
import { CTL_LABEL, CTLS, FIGHT_RULES, fightUrl, humanSides, isLive, parseFight, pickKey, rulesLabel, type FightState } from './fight-model';
import type { RulesId } from '@arena/sim';
import { P1_KEYS, P2_KEYS } from '@arena/render';
import { playBgm } from './audio';
import { controlsTableHtml } from './controls';
import { setNavCollapsed } from './nav';
import { startPlay } from './play';
import { loadRoster } from './roster-load';
import { loadFighter, ownStrategy, type LoadedFighter } from './load';
import { startReplay } from './replay-ui';
import { fxQuality, populateStageSelect } from './stage-catalog';

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const sideOf = (f: LoadedFighter): DuelSide => ({ id: f.id, packHash: f.packHash, def: f.def, brainSource: f.brainSource, strategy: ownStrategy(f) });

/**
 * 对战页：选两个角色和每边控制方式。
 * 有玩家一方 → 整页跳到 live=1 网址实时开打（Esc 回选人）；
 * 两边都是 AI → 网页里跑完整场（无界面，几秒）→ 自动进回放并开播。
 */
export async function startFight(q: URLSearchParams): Promise<void> {
  document.body.dataset.duel = '';
  const { roster, warnings } = await loadRoster();
  if (!roster.length) throw new Error(t("没有可选的角色：fighters/ 为空，也没有已发布的战役"));
  const byKey = new Map(roster.map(i => [i.key, i]));
  const keys = new Set(byKey.keys());
  const groups = groupRoster(roster);
  const first = (groups[0]?.group.endsWith('正式参赛') ? groups[0]!.items[0]!.key : null) ?? roster.find(i => i.key === 'iron-tide')?.key ?? roster[0]!.key;  // 有正式赛季时默认选赛季第一位
  const init = parseFight(q);
  init.p1 = pickKey(init.p1, keys, first);
  init.p2 = pickKey(init.p2, keys, roster.find(i => i.key !== init.p1)?.key ?? first);

  if (q.get('live') === '1' && isLive(init)) {
    delete document.body.dataset.duel;
    document.body.dataset.mode = 'fight-live';
    setNavCollapsed(true);
    const brain = (c: string) => (c === 'human' ? undefined : c);
    return startPlay({
      entries: [byKey.get(init.p1)!.entry, byKey.get(init.p2)!.entry],
      human: humanSides(init),
      brains: [brain(init.p1ctl), brain(init.p2ctl)],
      seed: init.seed.trim() ? duelSeedFromQuery(init.seed) : null,
      delay: null, stage: init.stage, rules: init.rules,
      fxLow: fxQuality(q) === 'low',
      onExit: () => location.assign(fightUrl(init, false, q) + location.hash),
    });
  }

  const replayQ = new URLSearchParams();
  if (q.has('stage')) replayQ.set('stage', q.get('stage')!);
  if (q.has('fx')) replayQ.set('fx', q.get('fx')!);
  const replay = await startReplay(replayQ, roster.map(i => i.entry), null);
  playBgm('lobby');
  const loaded = new Map<string, Promise<LoadedFighter>>();
  const getFighter = (key: string) => {
    if (!loaded.has(key)) loaded.set(key, loadFighter(byKey.get(key)!.entry));
    return loaded.get(key)!;
  };

  const panel = $('duel');
  const bar = $('duel-bar');
  const opt = (v: string, t: string) => `<option value="${esc(v)}">${esc(t)}</option>`;
  const fighters = groups
    .map(g => `<optgroup label="${esc(groupLabel(g.group))}">${g.items.map(i => opt(i.key, i.source ? t("{0}　〔{1}〕", i.label, i.source) : i.label)).join('')}</optgroup>`).join('');
  const ctls = CTLS.map(c => opt(c, CTL_LABEL[c]!)).join('');
  const rulesOpts = FIGHT_RULES.map(r => opt(r, rulesLabel(r))).join('');
  panel.innerHTML = `
    <h2>${t("对战")}</h2>
    <div class="side"><b>P1</b><select name="p1">${fighters}</select><select name="p1ctl">${ctls}</select></div>
    <div class="side"><b>P2</b><select name="p2">${fighters}</select><select name="p2ctl">${ctls}</select></div>
    <div class="row"><label>${t("场景")} <select name="stage"></select></label><label>${t("规则")} <select name="rules">${rulesOpts}</select></label><label>${t("种子")} <input name="seed" placeholder="${t("留空随机")}" size="12"></label><button data-act="go">${t("开打")}</button><button data-act="swap">${t("互换 P1 / P2")}</button></div>
    <div class="status"></div>
    <details class="keys" open><summary>${t("操作说明（对局中 Esc 返回选人）")}</summary>${controlsTableHtml(P1_KEYS, P2_KEYS)}</details>
    <p>${t("有玩家一方时实时开打；两边都是 AI 时网页里直接打完整场，打完自动回放（空格播放 / 暂停，←/→ 逐帧，A 分析面板）。同样的种子和选择得到同样的结果。共 {0} 个角色；所有角色都按所选规则重打（缺省最新规则），结果可能与当年榜上不同。", roster.length)}</p>`;
  const field = (n: string) => panel.querySelector(`[name="${n}"]`) as HTMLInputElement | HTMLSelectElement;
  const status = panel.querySelector('.status') as HTMLElement;
  const go = panel.querySelector('[data-act="go"]') as HTMLButtonElement;
  const swap = panel.querySelector('[data-act="swap"]') as HTMLButtonElement;
  // 面板里的按键不要冒泡到回放页的快捷键（空格 / 方向键 / A）
  for (const t of ['keydown', 'keyup'] as const) panel.addEventListener(t, e => e.stopPropagation());

  for (const n of ['p1', 'p2', 'p1ctl', 'p2ctl', 'seed', 'rules'] as const) field(n).value = init[n];
  const stageSelect = panel.querySelector<HTMLSelectElement>('select[name="stage"]')!;
  populateStageSelect(stageSelect, init.stage);

  const state = (): FightState => ({ p1: field('p1').value, p2: field('p2').value, p1ctl: field('p1ctl').value, p2ctl: field('p2ctl').value, seed: field('seed').value, stage: stageSelect.value, rules: field('rules').value as RulesId });
  const syncUrl = () => history.replaceState(null, '', fightUrl(state(), false, q) + location.hash);
  syncUrl();
  for (const n of ['p1', 'p2', 'p1ctl', 'p2ctl', 'seed', 'stage', 'rules']) field(n).addEventListener('change', syncUrl);

  const setStatus = (msg: string, bad = false) => {
    status.textContent = msg;
    status.classList.toggle('bad', bad);
    if (panel.hidden && msg) { bar.hidden = false; bar.textContent = msg; } // 面板收起时（再来一场）进度显示在顶栏
  };
  const busy = (b: boolean) => { go.disabled = b; swap.disabled = b; stageSelect.disabled = b; field('rules').disabled = b; };
  let last: MatchRecord | null = null;
  if (warnings.length) setStatus(warnings.join('\n'), true);

  const showBar = (rec: MatchRecord) => {
    const w = rec.result.winner;
    const names = [byKey.get(rec.p1.id)?.label ?? rec.p1.id, byKey.get(rec.p2.id)?.label ?? rec.p2.id];
    const verdict = w === null ? t("平局") : t("{0} 获胜", names[w]);
    bar.innerHTML = `<button data-act="again">${t("再来一场（换种子）")}</button><button data-act="change">${t("返回选人")}</button><span>${esc(t("{0} vs {1} · {2}-{3} · {4} · 种子 {5}", names[0], names[1], rec.result.wins[0], rec.result.wins[1], verdict, rec.seed))}</span><button data-act="save">${t("导出记录")}</button>`;
    bar.hidden = false;
  };

  async function fight(seedText: string): Promise<void> {
    busy(true);
    setStatus(t("读取角色…"));
    try {
      const s = state();
      const seed = duelSeedFromQuery(seedText);
      const [a, b] = await Promise.all([getFighter(s.p1), getFighter(s.p2)]);
      const rec = await runDuel({
        sides: [sideOf(a), sideOf(b)], brains: [s.p1ctl, s.p2ctl], seed, generic: GENERIC, rules: s.rules,
        onProgress: f => setStatus(t("对战中… 已模拟 {0} 帧", f)),
      });
      if (!rec.replay) throw new Error(t("这场没有生成回放"));
      last = rec;
      field('seed').value = String(seed);
      syncUrl();
      await replay.load(rec, s.stage);
      panel.hidden = true;
      setNavCollapsed(true);
      showBar(rec);
      replay.play();
      setStatus('');
    } catch (e) {
      panel.hidden = false;
      setNavCollapsed(false);
      if (last) showBar(last); else bar.hidden = true;
      setStatus((e as Error).message, true);
    } finally {
      busy(false);
    }
  }

  go.addEventListener('click', () => {
    const s = state();
    if (isLive(s)) { location.assign(fightUrl(s, true, q) + location.hash); return; }
    void fight(field('seed').value);
  });
  swap.addEventListener('click', () => {
    for (const [a, b] of [['p1', 'p2'], ['p1ctl', 'p2ctl']] as const) { const t = field(a).value; field(a).value = field(b).value; field(b).value = t; }
    syncUrl();
  });
  bar.addEventListener('click', e => {
    const act = (e.target as HTMLElement).dataset.act;
    if (act === 'again') { panel.hidden = true; void fight(''); }
    else if (act === 'change') { panel.hidden = false; setNavCollapsed(false); }
    else if (act === 'save' && last) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(last)], { type: 'application/json' }));
      a.download = `arena-${last.p1.id.replace(/[^\w.-]+/g, '_')}-vs-${last.p2.id.replace(/[^\w.-]+/g, '_')}-${last.seed}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });

  // 回放中 Esc 回到选人（选择保留）
  addEventListener('keydown', e => {
    if (e.code === 'Escape' && panel.hidden) { e.preventDefault(); panel.hidden = false; setNavCollapsed(false); }
  });

  panel.hidden = false;
  (window as unknown as { __duel: unknown }).__duel = { fight, state, roster, get last() { return last; } };
}
