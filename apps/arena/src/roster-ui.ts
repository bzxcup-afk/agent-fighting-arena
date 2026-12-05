import { groupRoster } from './duel-roster';
import { esc } from './move-table';
import { loadRoster } from './roster-load';
import { rosterCardsHtml } from './roster-model';

/** 角色首页：全部角色按分组列卡片，点卡片进角色页 */
export async function startRoster(): Promise<void> {
  document.body.dataset.mode = 'roster';
  const root = document.getElementById('roster')!;
  root.hidden = false;
  root.innerHTML = '<p class="note">读取角色…</p>';
  const { roster, warnings } = await loadRoster();
  root.innerHTML = `
    ${warnings.map(w => `<p class="warn">${esc(w)}</p>`).join('')}
    <header class="page-head">
      <div class="eyebrow">FIGHTERS</div>
      <h1>角色</h1>
      <p class="note">共 ${roster.length} 个角色。点卡片看外形、招式和设计说明；去"对战"选两个角色开打。</p>
    </header>
    ${rosterCardsHtml(groupRoster(roster))}`;
}
