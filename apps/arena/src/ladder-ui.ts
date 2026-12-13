import { canLadderChallenge, challengeLadder, LADDER_BEST_OF, LADDER_MATCH_PARAMS, type LadderEntry, type LadderGameSide, type LadderMatch } from '../../../packages/eval/src/ladder';
import { pct } from './board-model';
import { createClimbPanel } from './climb-ui';
import { t } from './i18n';
import { playLadderLive } from './ladder-live';
import { ladderGameResult, ladderHistory, ladderReplayHref, LADDER_STORAGE, loadLadderSide, loadOfficialLadder, parseSandbox, rosterKey, runLadderDuel, type GameOptions, type LadderBoard } from './ladder-model';
import { esc } from './move-table';
import { characterHref } from './roster-model';
import { playBgm } from './audio';

type Tab = 'standings' | 'challenge' | 'climb' | 'history';
const TAB_LABEL = { standings: t("天梯总榜"), challenge: t("指定挑战"), climb: t("玩家爬塔"), history: t("战绩日志") };
const tabs: Tab[] = ['standings', 'challenge', 'climb', 'history'];
const $ = (id: string) => document.getElementById(id)!;
const ratio = (wins: number, total: number) => total ? wins / total : null;
const option = (value: string, label: string) => `<option value="${esc(value)}">${esc(label)}</option>`;

export async function startLadder(q: URLSearchParams): Promise<void> {
  const root = $('ladder');
  document.body.dataset.mode = 'ladder';
  root.hidden = false;
  root.innerHTML = `<p class="note">${t("读取天梯…")}</p>`;
  const official = await loadOfficialLadder();
  const readLocal = () => {
    try { return localStorage.getItem(LADDER_STORAGE); } catch { return null; }
  };
  let stored = readLocal();
  let sandbox = parseSandbox(stored);
  let tab: Tab = tabs.find(value => q.get('tab') === value) ?? 'standings';
  const requestedBoard = q.get('board');
  let board: LadderBoard = tab === 'challenge' ? 'local'
    : requestedBoard === 'official' || requestedBoard === 'local' ? requestedBoard : sandbox ? 'local' : 'official';
  let challenger = '';
  let defender = '';
  let seedText = '';
  let season = '';
  let model = '';
  let matchFilter = tab === 'history' ? q.get('round') ?? 'all' : 'all';
  let busy = false;
  const latest = sandbox?.state.matches.at(-1);
  let last = latest && sandbox && latest.seq > sandbox.baseSeq ? latest : null;
  let trial: { name: string; seed: number } | null = null;
  const localState = () => sandbox?.state ?? official.state;
  const view = () => board === 'local' && tab !== 'climb' ? localState() : official.state;

  root.innerHTML = `
    <header class="ladder-head">
      <div><h1>${t("全赛季天梯")}</h1><p class="note" id="ladder-meta"></p></div>
      <div class="ladder-actions" id="ladder-board"></div>
    </header>
    <div class="ladder-tabs" aria-label="${t("天梯")}">${tabs.map(key =>
      `<button type="button" data-tab="${key}">${TAB_LABEL[key]}</button>`).join('')}</div>
    <p id="ladder-status" role="status" aria-live="polite" hidden></p>
    <section id="ladder-panel"></section>`;
  const panel = $('ladder-panel');
  const status = (message: string, error = false) => {
    const node = $('ladder-status');
    node.hidden = !message;
    node.textContent = message;
    node.classList.toggle('bad', error);
  };
  const climb = createClimbPanel(root, official, q.get('stage'), status, render, () => tab === 'climb');
  const syncUrl = () => {
    const url = new URL(location.href);
    url.searchParams.set('tab', tab);
    url.searchParams.set('board', board);
    if (tab === 'history' && matchFilter !== 'all') url.searchParams.set('round', matchFilter);
    else url.searchParams.delete('round');
    history.replaceState(null, '', url);
  };
  const showTab = (next: Tab) => {
    if (next !== tab) status('');
    tab = next;
    if (next === 'challenge') board = 'local';
    syncUrl();
    render();
    if (tab === 'history') {
      void loadOfficialLadder().then(snapshot => {
        if (tab !== 'history' || snapshot.id === official.id) return;
        Object.assign(official, snapshot);
        render();
      }).catch(() => { /* Keep the most recent successfully loaded snapshot. */ });
    }
  };
  const showBoard = (next: LadderBoard) => {
    if (next === board && tab !== 'climb') return;
    board = next;
    matchFilter = 'all';
    if (tab === 'climb' || (tab === 'challenge' && next === 'official')) tab = 'standings';
    status('');
    syncUrl();
    render();
  };

  function render(): void {
    const state = view();
    const locked = busy || climb.busy;
    const historyRecords = tab === 'history' ? ladderHistory(official.state, board === 'local' ? sandbox : null) : [];
    const matchCount = tab === 'history' ? historyRecords.length : state.matches.length;
    $('ladder-meta').textContent = t("{0} 名角色 · {1} 场挑战 · {2}", state.entries.length, matchCount, state.rules);
    $('ladder-board').innerHTML = `
      <div class="ladder-board-switch" role="group" aria-label="${t("切换天梯榜单")}">
        <button type="button" data-board="official" aria-pressed="${tab !== 'climb' && board === 'official'}">${t("官方天梯")}</button>
        <button type="button" data-board="local" aria-pressed="${tab !== 'climb' && board === 'local'}">${t("本地天梯")}</button>
      </div>
      ${board === 'local' && tab !== 'climb' ? `
        <span class="ladder-state local">${sandbox ? (sandbox.baseId === official.id ? t("本地排名独立保存") : t("本地天梯基于旧版官方榜")) : t("首场结算后生成本地排名")}</span>
        ${sandbox ? `<button type="button" data-act="export">${t("导出 JSON")}</button>` : ''}
      ` : ''}`;
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
      button.setAttribute('aria-pressed', String(button.dataset.tab === tab));
      button.disabled = locked;
    }
    if (tab === 'standings') {
      const seasons = [...new Set(state.entries.flatMap(entry => entry.season === null ? [] : [entry.season]))].sort((a, b) => b - a);
      const models = [...new Set(state.entries.flatMap(entry => entry.model ? [entry.model] : []))].sort();
      const highlighted = (entry: LadderEntry) => (!season || String(entry.season) === season) && (!model || entry.model === model);
      panel.innerHTML = `
        <div class="ladder-filters">
          <label>${t("赛季")} <select name="season">${option('', t("全部赛季"))}${seasons.map(n => option(String(n), `S${n}`)).join('')}</select></label>
          <label>${t("模型")} <select name="model">${option('', t("全部模型"))}${models.map(name => option(name, name)).join('')}</select></label>
          <span class="note">${t("突出显示 {0} 名角色", state.entries.filter(highlighted).length)}</span>
          <span class="note">${t("升降以初始名次为基准")}</span>
        </div>
        <div class="ladder-table-wrap" tabindex="0" aria-label="${TAB_LABEL.standings}">
        <table class="ladder-table"><thead><tr>${[
          t("名次"), t("角色"), t("胜 / 负 / 平"), t("胜率"), t("攻擂胜率"), t("守擂胜率"), t("最高名次"),
          ...(board === 'local' ? [TAB_LABEL.challenge] : []),
        ].map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>
        ${state.entries.map(entry => {
          const rate = ratio(entry.wins, entry.wins + entry.losses + entry.draws);
          const hasFilter = season || model;
          const change = entry.initialRank - entry.rank;
          const delta = change ? `<span class="ladder-delta ${change > 0 ? 'up' : 'down'}">${change > 0 ? '↑' : '↓'}${Math.abs(change)}</span>` : '';
          const key = rosterKey(entry.key, entry.resource);
          return `<tr${hasFilter ? ` class="${highlighted(entry) ? 'highlight' : 'unmatched'}"` : ''}>
            <td class="ladder-rank" title="${esc(t("初始第 {0} 名", entry.initialRank))}">#${entry.rank} ${delta}</td>
            <td><div class="ladder-fighter"><span class="ladder-mark" aria-hidden="true">${esc(Array.from(entry.name)[0] ?? '?')}</span>
            <div>${entry.available ? `<a href="${esc(characterHref(key))}">${esc(entry.name)}</a>` : esc(entry.name)}
              <div class="note">${[entry.season === null ? '' : `S${entry.season}`, entry.model ?? '', entry.available ? '' : t("暂不可用")].filter(Boolean).map(esc).join(' · ')}</div>
              ${entry.resource.correction?.length ? `<div class="note">${esc(t("按 bal-6 补正：{0}", entry.resource.correction.join('，')))}</div>` : ''}
            </div></div></td>
            <td>${entry.wins} / ${entry.losses} / ${entry.draws}</td>
            <td>${pct(rate)}${rate === null ? '' : `<meter min="0" max="1" value="${rate}" aria-label="${t("胜率")}"></meter>`}</td>
            <td>${pct(ratio(entry.challengeWins, entry.challengeTotal))}</td><td>${pct(ratio(entry.defenseWins, entry.defenseTotal))}</td>
            <td>#${entry.peakRank}</td>
            ${board === 'local' ? `<td class="ladder-pick"><button ${state.entries.some(item => canLadderChallenge(entry, item)) ? '' : 'disabled'} data-act="challenger" data-key="${esc(entry.key)}">${t("攻擂")}</button>
            <button ${state.entries.some(item => canLadderChallenge(item, entry)) ? '' : 'disabled'} data-act="defender" data-key="${esc(entry.key)}">${t("守擂")}</button></td>` : ''}
          </tr>`;
        }).join('')}</tbody></table></div>`;
      panel.querySelector<HTMLSelectElement>('[name="season"]')!.value = season;
      panel.querySelector<HTMLSelectElement>('[name="model"]')!.value = model;
    } else if (tab === 'challenge') {
      const challengers = state.entries.filter(entry => state.entries.some(item => canLadderChallenge(entry, item)));
      if (!challengers.some(entry => entry.key === challenger)) challenger = challengers[0]?.key ?? '';
      const selected = challengers.find(entry => entry.key === challenger);
      const defenders = selected ? state.entries.filter(entry => canLadderChallenge(selected, entry)) : [];
      if (!defenders.some(entry => entry.key === defender)) defender = defenders.at(-1)?.key ?? '';
      const options = (entries: LadderEntry[]) => entries.map(entry => option(entry.key, `#${entry.rank} · ${entry.name}`)).join('');
      const disabled = defenders.length ? '' : 'disabled';
      panel.innerHTML = `<div class="ladder-challenge">
        <h2>${TAB_LABEL.challenge}</h2><p class="note">${t("按本地名次挑战上方三名以内的角色。BO3 为一场三局两胜，结果自动保存到本地天梯。")}</p>
        <div class="ladder-setup">
          <label>${t("挑战者")}<select name="challenger" ${disabled}>${options(challengers)}</select></label>
          <label>${t("守擂者")}<select name="defender" ${disabled}>${options(defenders)}</select></label>
          <label>${t("种子")}<input name="seed" inputmode="numeric" maxlength="10" value="${esc(seedText)}" placeholder="${t("留空则随机")}"></label>
        </div>
        <div class="ladder-actions">
          <button class="primary" data-act="quick" ${disabled}>${t("快速结算 BO3")}</button>
          <button data-act="watch" ${disabled}>${t("实时观战 BO3")}</button>
          <button data-act="trial" ${disabled}>${t("试玩 BO1")}</button>
        </div>
        ${last ? `<p>${esc(t("最近挑战：{0} · {1} · 种子 {2}", last.score.join(' : '), resultLabel(last), last.games[0]!.seed))} · <a href="${ladderReplayHref(last.id, 1, true)}">${t("回放")}</a></p>` : ''}
        ${trial ? `<p>${esc(t("试玩结果：{0} · 种子 {1}", trial.name, trial.seed))}</p>` : ''}
      </div>`;
      const a = panel.querySelector<HTMLSelectElement>('[name="challenger"]')!;
      const b = panel.querySelector<HTMLSelectElement>('[name="defender"]')!;
      a.value = challenger;
      b.value = defender;
    } else if (tab === 'climb') {
      panel.innerHTML = climb.html();
    } else {
      const rounds = [...new Set(official.state.matches.flatMap(match => match.roundId === null ? [] : [match.roundId]))].sort((a, b) => b - a);
      const filters: [string, string][] = [
        ['all', t("全部战绩")],
        ...rounds.map<[string, string]>(round => [String(round), t("官方第 {0} 轮", round)]),
        ...(official.state.matches.some(match => match.source === 'debut') ? [['debut', t("官方新秀定位")] as [string, string]] : []),
        ['manual', t("官方手动挑战")],
      ];
      if (board === 'local') filters.push(['local', t("本地挑战")]);
      if (!filters.some(([value]) => value === matchFilter)) {
        matchFilter = 'all';
        syncUrl();
      }
      const shown = historyRecords.filter(({ match, local }) => {
        if (matchFilter === 'all') return true;
        if (matchFilter === 'local') return local;
        if (matchFilter === 'manual' || matchFilter === 'debut') return !local && match.source === matchFilter;
        return !local && String(match.roundId) === matchFilter;
      });
      const officialNames = new Map(official.state.entries.map(entry => [entry.key, entry.name]));
      const localNames = new Map(localState().entries.map(entry => [entry.key, entry.name]));
      panel.innerHTML = `<div class="ladder-filters"><label>${t("筛选战绩")} <select name="history">
        ${filters.map(([value, label]) => option(value, label)).join('')}
        </select></label></div>
        <div class="ladder-history">${shown.map(({ match, local }) => {
          const names = local ? localNames : officialNames;
          const a = names.get(match.challengerKey) ?? match.challengerKey;
          const b = names.get(match.defenderKey) ?? match.defenderKey;
          const badge = local
            ? t("本地挑战")
            : match.source === 'debut'
              ? t("官方新秀定位")
              : match.roundId === null ? t("官方手动挑战") : t("官方第 {0} 轮", match.roundId);
          return `<details><summary><span class="ladder-state">${badge}</span>
            <span>${esc(a)} <span class="ladder-versus">vs</span> ${esc(b)}</span><b>${match.score.join(' : ')}</b><small>${resultLabel(match)}</small></summary>
            <ul>${match.games.map((game, index) => `<li>
              <span>${esc(match.bestOf === 3 ? t("一场三局两胜") : t("第 {0} 局 · 第 {1} 次", game.game, game.attempt))}</span>
              <span>P1 ${esc(game.p1 === 'challenger' ? a : b)} · ${esc(game.winner === null ? t("平局")
                : t("{0} 获胜", (game.p1 === 'challenger') === (game.winner === 0) ? a : b))}</span>
              <span class="note">${t("种子 {0}", game.seed)}</span>
              <a href="${esc(ladderReplayHref(match.id, index + 1, local, board, matchFilter))}">${t("观看回放")}</a>
            </li>`).join('')}</ul></details>`;
        }).join('') || `<p class="note">${t("暂无符合条件的战绩。")}</p>`}</div>`;
      panel.querySelector<HTMLSelectElement>('[name="history"]')!.value = matchFilter;
    }
    if (locked) {
      for (const control of root.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input, button, select')) {
        control.disabled = true;
      }
    }
  }

  function resultLabel(match: LadderMatch): string {
    if (match.winner === 'draw') return t("平局");
    if (!match.swapped) return t("守擂成功");
    return match.placement === 'insert' ? t("定位晋级 · 插入") : t("挑战成功 · 换位");
  }

  async function start(kind: 'quick' | 'watch' | 'trial'): Promise<void> {
    if (busy) return;
    const next = structuredClone(localState());
    const a = next.entries.find(entry => entry.available && entry.key === challenger);
    const b = next.entries.find(entry => entry.available && entry.key === defender);
    if (!a || !b || !canLadderChallenge(a, b)) { status(t("请选择当前名次上方三名以内的可用角色。"), true); return; }
    const input = seedText.trim();
    if (input && (!/^\d+$/.test(input) || Number(input) > 0xffffffff)) {
      status(t("种子必须是 0 到 4294967295 的整数。"), true);
      return;
    }
    const seed = input ? Number(input) : crypto.getRandomValues(new Uint32Array(1))[0]!;
    busy = true;
    render();
    status(t("读取角色…"));
    try {
      const sides = await Promise.all([loadLadderSide(a), loadLadderSide(b)]);
      const prepared = new Map([[a.key, sides[0]!], [b.key, sides[1]!]]);
      const options: GameOptions = { ...LADDER_MATCH_PARAMS, rules: next.rules, bestOf: kind === 'trial' ? undefined : LADDER_BEST_OF };
      const run = async (p1: LadderGameSide, p2: LadderGameSide, gameSeed: number) => {
        status(t("正在进行天梯对局…"));
        const first = prepared.get(p1.key)!;
        const second = prepared.get(p2.key)!;
        const brains: [string, string] = [p1.resource.brain, p2.resource.brain];
        if (kind !== 'watch') return runLadderDuel(first, second, brains, gameSeed, options);
        const record = await playLadderLive(root, {
          ...options, sides: [first, second], brains, player: false, seed: gameSeed, stage: q.get('stage'),
          message: $('ladder-status').textContent,
        });
        if (!record) throw new Error(t("已退出观战，本轮挑战未结算。"));
        return record;
      };
      if (kind === 'trial') {
        const record = ladderGameResult(await run(a, b, seed));
        trial = { name: record.winner === null ? t("平局") : t("{0} 获胜", record.winner === 0 ? a.name : b.name), seed };
        status(t("BO1 试玩结束。"));
      } else {
        const result = await challengeLadder(next, a.key, b.key, {
          ...options, engine: null, seed, at: new Date().toISOString(),
          run: async (p1, p2, gameSeed) => ladderGameResult(await run(p1, p2, gameSeed)),
        });
        const nextSandbox = { baseId: sandbox?.baseId ?? official.id, baseSeq: sandbox?.baseSeq ?? official.state.matches.at(-1)?.seq ?? 0, state: next };
        const value = JSON.stringify(nextSandbox);
        const save = () => {
          if (readLocal() !== stored) throw new Error(t("另一标签页已更新本地天梯，请刷新后重试。"));
          try { localStorage.setItem(LADDER_STORAGE, value); } catch { return false; }
          stored = value;
          return true;
        };
        const saved = await (navigator.locks ? navigator.locks.request(LADDER_STORAGE, save) : save());
        status(saved ? t("BO3 已结算，本地排名已保存。") : t("浏览器无法保存本地天梯。可在离开页面前导出 JSON。"), !saved);
        sandbox = nextSandbox;
        last = result;
      }
    } catch (error) {
      status((error as Error).message, true);
    } finally {
      busy = false;
      playBgm('lobby');
      render();
    }
  }

  root.addEventListener('change', event => {
    const input = event.target as HTMLInputElement | HTMLSelectElement;
    if (input.name === 'challenger') challenger = input.value;
    if (input.name === 'defender') defender = input.value;
    if (input.name === 'season') season = input.value;
    if (input.name === 'model') model = input.value;
    if (input.name === 'history') { matchFilter = input.value; syncUrl(); }
    if (input.name === 'climb-fighter') climb.choose(input.value);
    if (['season', 'model', 'history', 'challenger'].includes(input.name)) {
      render();
      panel.querySelector<HTMLSelectElement>(`[name="${input.name}"]`)?.focus();
    }
  });
  root.addEventListener('input', event => {
    const input = event.target as HTMLInputElement;
    if (input.name === 'seed') seedText = input.value;
  });
  root.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest('button');
    if (busy || climb.busy || !button) return;
    const { act, key, tab: nextTab } = button.dataset;
    if (button.dataset.board === 'official' || button.dataset.board === 'local') { showBoard(button.dataset.board); return; }
    if (nextTab) { showTab(nextTab as Tab); return; }
    if (tab === 'climb' && act?.startsWith('climb-')) { climb.act(act); return; }
    if ((act === 'challenger' || act === 'defender') && key) {
      const entries = localState().entries;
      const entry = entries.find(item => item.key === key);
      if (!entry || !entries.some(item => act === 'challenger' ? canLadderChallenge(entry, item) : canLadderChallenge(item, entry))) {
        showTab('challenge');
        status(t("该角色在当前本地天梯中没有可选的对手。"), true);
        return;
      }
      if (act === 'challenger') {
        challenger = key;
      } else {
        defender = key;
        if (!entries.some(item => item.key === challenger && canLadderChallenge(item, entry))) {
          challenger = entries.find(item => canLadderChallenge(item, entry))?.key ?? '';
        }
      }
      showTab('challenge');
    }
    if (act === 'quick' || act === 'watch' || act === 'trial') void start(act);
    if (act === 'export' && sandbox) {
      const url = URL.createObjectURL(new Blob([JSON.stringify(sandbox, null, 2)], { type: 'application/json' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: 'arena-ladder-local.json' });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });
  syncUrl();
  render();
  playBgm('lobby');
}
