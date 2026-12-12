import { LADDER_MATCH_PARAMS } from '../../../packages/eval/src/ladder';
import { pct } from './board-model';
import {
  beginClimbAttempt, CLIMB_STORAGE, createClimbRun, currentClimbTarget, readClimbSave, settleClimbAttempt,
  type ClimbAttempt, type ClimbRecord, type ClimbSave,
} from './climb-model';
import { playBgm } from './audio';
import { t } from './i18n';
import { playLadderLive } from './ladder-live';
import { ladderGameResult, loadLadderSide, loadOfficialLadder } from './ladder-model';
import { esc } from './move-table';

type OfficialLadder = Awaited<ReturnType<typeof loadOfficialLadder>>;
type PendingResult = { attempt: ClimbAttempt; winner: ClimbRecord['winner']; seed: number; at: string };
const resultLabel = (winner: ClimbRecord['winner']) => winner === 0 ? t("胜利") : winner === 1 ? t("落败") : t("平局");

export function createClimbPanel(
  root: HTMLElement, initial: OfficialLadder, stage: string | null,
  status: (message: string, error?: boolean) => void, refresh: () => void, visible: () => boolean,
) {
  let official = initial;
  let save: ClimbSave | null = null;
  let busy = false;
  let abandonPrompt = false;
  let selected = '';
  let pending: PendingResult | null = null;

  function reload(): void {
    try { save = readClimbSave(localStorage.getItem(CLIMB_STORAGE)); } catch { save = null; }
  }
  reload();

  addEventListener('storage', event => {
    if ((event.key === CLIMB_STORAGE || event.key === null) && !busy && !pending) {
      reload();
      abandonPrompt = false;
      if (visible()) refresh();
    }
  });

  async function update(edit: (current: ClimbSave) => ClimbSave | null): Promise<boolean> {
    const commit = () => {
      const current = readClimbSave(localStorage.getItem(CLIMB_STORAGE));
      const next = edit(current);
      if (next && next !== current) localStorage.setItem(CLIMB_STORAGE, JSON.stringify(next));
      save = next ?? current;
      return next !== null;
    };
    return navigator.locks ? navigator.locks.request(CLIMB_STORAGE, commit) : commit();
  }

  async function work(action: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    refresh();
    try {
      await action();
    } catch (error) {
      status((error as Error).message, true);
    } finally {
      busy = false;
      refresh();
    }
  }

  async function lockFighter(): Promise<void> {
    status(t("读取天梯…"));
    official = await loadOfficialLadder();
    const run = createClimbRun(official.state, official.id, selected, crypto.randomUUID(), new Date().toISOString());
    if (!run) {
      status(t("官方榜中有角色不可用或选角已变更，请刷新后再开始。"), true);
      return;
    }
    status(t("读取角色…"));
    await Promise.all([loadLadderSide(run.fighter), loadLadderSide(currentClimbTarget(run)!)]);
    let saved: boolean;
    try {
      saved = await update(current => current.run ? null : { ...current, run });
    } catch {
      status(t("浏览器无法保存爬塔进度。"), true);
      return;
    }
    status(saved ? t("角色已锁定，本轮从第 {0} 名开始。", run.totalRanks)
      : t("另一标签页已更新爬塔进度。"), !saved);
  }

  async function saveResult(result: PendingResult): Promise<void> {
    try {
      const saved = await update(current => settleClimbAttempt(current, result.attempt, result.winner, result.seed, result.at));
      pending = null;
      if (!saved) {
        status(t("另一标签页已更新爬塔进度，本场结果已忽略。"), true);
        return;
      }
      status(result.winner === 0
        ? save?.run?.status === 'cleared' ? t("已击败榜首，爬塔通关！") : t("第 {0} 名已击败，进入下一关。", result.attempt.rank)
        : t("{0}，可继续重试第 {1} 名。", resultLabel(result.winner), result.attempt.rank));
    } catch {
      status(t("本场结果尚未保存。请留在此页重试保存。"), true);
    }
  }

  async function playFloor(): Promise<void> {
    if (pending) return;
    reload();
    const run = save?.run;
    const attempt = run && beginClimbAttempt(run, crypto.randomUUID());
    if (!run || !attempt) return;
    const target = currentClimbTarget(run)!;
    status(t("读取角色…"));
    let sides: Awaited<ReturnType<typeof loadLadderSide>>[];
    try {
      sides = await Promise.all([loadLadderSide(run.fighter), loadLadderSide(target)]);
    } catch (error) {
      status(t("无法加载第 {0} 关的冻结资源，已保留当前进度。{1}", attempt.rank, (error as Error).message), true);
      return;
    }
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    try {
      const match = await playLadderLive(root, {
        ...LADDER_MATCH_PARAMS, rules: run.rules, sides: [sides[0]!, sides[1]!], brains: [undefined, target.resource.brain],
        player: true, seed, stage, message: t("玩家爬塔 · 第 {0} 名", attempt.rank),
      });
      if (!match) { status(t("已退出本场，当前关卡可继续挑战。")); return; }
      const { winner } = ladderGameResult(match);
      pending = { attempt, winner, seed, at: new Date().toISOString() };
      await saveResult(pending);
    } finally {
      playBgm('lobby');
    }
  }

  async function endRun(): Promise<void> {
    const id = save?.run?.id;
    let ended: boolean;
    try {
      ended = await update(current => current.run?.id === id ? { ...current, run: null } : null);
    } catch {
      status(t("浏览器无法保存爬塔进度。"), true);
      return;
    }
    abandonPrompt = false;
    status(ended ? t("可以重新选角。") : t("另一标签页已更新爬塔进度。"), !ended);
  }

  function html(): string {
    const best = save?.best;
    const personal = best
      ? t("历史最佳：第 {0} 名（共 {1} 名）· {2}", best.rank, best.totalRanks, best.fighterName)
      : t("历史最佳：暂无纪录");
    const header = `<div class="climb-heading"><h2>${t("玩家爬塔")}</h2><span class="ladder-state">${esc(personal)}</span></div>`;
    if (!save) return `${header}<p class="note">${t("无法读取爬塔存档，请检查浏览器的本地存储。")}</p>`;
    const run = save.run;
    if (!run) {
      const entries = official.state.entries;
      const available = entries.filter(entry => entry.available);
      if (!available.some(entry => entry.key === selected)) selected = available[0]?.key ?? '';
      return `${header}<div class="ladder-challenge climb-select">
        <p>${t("锁定一名角色，从官方榜最后一名开始逐级挑战。每关一场，可原地无限重试。")}</p>
        <div class="ladder-setup"><label>${t("本轮角色")}<select name="climb-fighter">
          ${available.map(entry => `<option value="${esc(entry.key)}"${entry.key === selected ? ' selected' : ''}>#${entry.rank} · ${esc(entry.name)}</option>`).join('')}
        </select></label></div>
        ${!entries.length || entries.length !== available.length ? `<p class="note">${t("官方榜有不可用角色。请刷新后再开始。")}</p>` : ''}
        <button class="primary" data-act="climb-lock"${!entries.length || entries.length !== available.length ? ' disabled' : ''}>${t("锁定角色并开始")}</button>
      </div>`;
    }
    const last = run.records.at(-1);
    const target = currentClimbTarget(run);
    const topRank = Math.max(1, run.currentTargetRank - 2);
    const bottomRank = Math.min(run.totalRanks, run.currentTargetRank + 2);
    const steps = run.targets.slice(topRank - 1, bottomRank).map((side, index) => {
      const rank = topRank + index;
      const current = rank === run.currentTargetRank;
      return `<li${current ? ' aria-current="step"' : ''}><strong>#${rank}</strong><span>${esc(side.name)}</span>
        ${rank > run.currentTargetRank ? `<small>${t("已击败")}</small>` : current ? `<small>${t("当前目标")}</small>` : ''}
      </li>`;
    }).join('');
    return `${header}<div class="climb-layout">
      <div class="ladder-challenge climb-overview">
        <p class="climb-locked"><span class="note">${t("锁定角色")}</span><strong>${esc(run.fighter.name)}</strong></p>
        <h3>${target ? esc(t("挑战第 {0} 名 · {1}", run.currentTargetRank, target.name)) : t("爬塔通关")}</h3>
        <label class="climb-progress">${esc(t("已通过 {0} / {1} 关", run.wins, run.totalRanks))}
          <progress value="${run.wins}" max="${run.totalRanks}"></progress>
        </label>
        <dl class="climb-stats">
          <div><dt>${t("胜场")}</dt><dd>${run.wins}</dd></div><div><dt>${t("败场")}</dt><dd>${run.losses}</dd></div>
          <div><dt>${t("胜率")}</dt><dd>${pct(run.records.length ? run.wins / run.records.length : null)}</dd></div>
          <div><dt>${t("本关重试")}</dt><dd>${run.currentStageRetries}</dd></div>
          <div><dt>${t("本轮最高")}</dt><dd>${run.highestBeatenRank === null ? '—' : `#${run.highestBeatenRank}`}</dd></div>
        </dl>
        ${run.officialSnapshot !== official.id ? `<p class="note">${t("本轮沿用开局时的官方榜。")}</p>` : ''}
        ${last ? `<p>${esc(t("上一场 · 第 {0} 名 · {1}", last.rank, resultLabel(last.winner)))}</p>` : ''}
        <div class="ladder-actions">
          ${pending ? `<button class="primary" data-act="climb-save">${t("重试保存进度")}</button>`
            : target ? `<button class="primary" data-act="climb-play">${esc(last?.winner === 0 ? t("挑战下一名（第 {0} 名）", run.currentTargetRank)
              : last ? t("原地重试（第 {0} 名）", run.currentTargetRank) : t("开始对局"))}</button>
            <button data-act="climb-abandon">${t("结束本轮")}</button>`
            : `<button class="primary" data-act="climb-end">${t("开始新一轮")}</button>`}
        </div>
        ${abandonPrompt ? `<div class="climb-confirm"><p>${t("结束后将重新选角并从榜尾出发，历史最佳会保留。")}</p>
          <div class="ladder-actions"><button data-act="climb-end">${t("确认结束")}</button><button data-act="climb-keep">${t("继续本轮")}</button></div></div>` : ''}
      </div>
      <section class="climb-floors"><h3>${t("当前关卡")}</h3><ol>${steps}</ol></section>
    </div>
    ${last ? `<details class="climb-records"><summary>${t("最近对局")}</summary><ul>${run.records.slice(-12).reverse().map(record =>
      `<li>${esc(t("第 {0} 名 · {1} · {2} · 种子 {3}", record.rank, run.targets[record.rank - 1]?.name ?? record.opponentKey, resultLabel(record.winner), record.seed))}</li>`).join('')}</ul></details>` : ''}`;
  }

  return {
    get busy() { return busy; },
    html,
    choose: (key: string) => { selected = key; },
    act(action: string) {
      if (busy) return;
      if (action === 'climb-lock') void work(lockFighter);
      if (action === 'climb-play') void work(playFloor);
      if (action === 'climb-save' && pending) { const result = pending; void work(() => saveResult(result)); }
      if (action === 'climb-end' && !pending && (abandonPrompt || save?.run?.status === 'cleared')) void work(endRun);
      if (action === 'climb-abandon' || action === 'climb-keep') {
        abandonPrompt = action === 'climb-abandon';
        refresh();
      }
    },
  };
}
