import { t } from './i18n';
import { pct } from './board-model';
import type { MoveRow } from './work-model';

export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const num = (x: number | null, d = 0) => (x === null ? '—' : x.toFixed(d));
export const signed = (x: number | null) => (x === null ? '—' : `${x >= 0 ? '+' : ''}${x}`);

/** 招式表；clickable 里的招式行带 data-slot，可点（角色页用来切动作） */
export function moveTable(rows: MoveRow[], hasUsage: boolean, opts: { clickable?: Set<string> } = {}): string {
  const head = `<tr><th>${t("招式")}</th><th>${t("积木")}</th><th>${t("前摇")}</th><th>${t("生效")}</th><th>${t("收招")}</th><th>${t("伤害")}</th><th>${t("命中优势")}</th><th>${t("被防优势")}</th><th>${t("射程")}</th><th>${t("成本")}</th>${hasUsage ? `<th>${t("使用")}</th><th>${t("命中")}</th><th>${t("被挡")}</th><th>${t("挥空")}</th><th>${t("伤害占比")}</th><th></th>` : ''}</tr>`;
  const body = rows.map(r => `<tr class="${[r.flags.includes('没用过') ? 'unused' : '', opts.clickable?.has(r.slot) ? 'clickable' : ''].filter(Boolean).join(' ')}"${opts.clickable?.has(r.slot) ? ` data-slot="${esc(r.slot)}"` : ''}><td>${esc(r.slot)}</td><td>${esc(r.block)}</td><td>${num(r.startup)}</td><td>${num(r.active)}</td><td>${num(r.recovery)}</td><td>${num(r.damage)}</td><td>${signed(r.onHit)}</td><td>${signed(r.onBlock)}</td><td>${num(r.reach)}</td><td>${num(r.cost)}</td>${
    hasUsage ? `<td>${num(r.uses)}</td><td>${pct(r.hitRate)}</td><td>${pct(r.blockRate)}</td><td>${pct(r.whiffRate)}</td><td>${pct(r.damageShare)}</td><td>${r.flags.map(f => `<span class="flag">${esc(t(f))}</span>`).join('')}</td>` : ''}</tr>`).join('');
  return `<table class="moves">${head}${body}</table>`;
}
