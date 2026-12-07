import { t } from './i18n';
import type { KeyMap } from '@arena/render';

/**
 * 操作说明：底部提示条和对战面板共用。键名从 KeyMap 读出，改键位时说明自动跟着变。
 * 出招规则以 packages/sim/src/act.ts、input.ts 为准（方向以面向对手为"前"）：
 * 轻 → 站 5L / 蹲 2L；重 → 站 5H / 空中 j.H；必杀 → 5SP / 前 6SP / 下 2SP；
 * 投 = G；重 + 必杀同时按（2 帧内）且能量满 → 超必杀；防御靠按住后 / 后下，没有防御键。
 */

const NAMED: Record<string, string> = {
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'",
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Space: t("空格"), Enter: 'Enter',
};

export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return t("小键盘 {0}", code.slice(6));
  return NAMED[code] ?? code;
}

type Btn = 'L' | 'H' | 'SP' | 'G';
/** 一个按键的说明：主键 + 备用键（如 "小键盘 1（或 ,）"） */
const key = (m: KeyMap, b: Btn) => {
  const [main, ...alt] = m[b].map(keyLabel);
  return alt.length ? t("{0}（或 {1}）", main, alt.join(' / ')) : main!;
};
/** 两个键同时按时只写主键，避免太长 */
const short = (m: KeyMap, b: Btn) => keyLabel(m[b][0]!);
const dirs = (m: KeyMap) => {
  const [u, l, d, r] = [m.up, m.left, m.down, m.right].map(c => keyLabel(c[0]!));
  return /^[A-Z]$/.test(u!) ? `${u}${l}${d}${r}` : t("方向键");
};

export interface ControlRow { action: string; p1: string; p2: string; note: string }

export function controlRows(p1: KeyMap, p2: KeyMap): ControlRow[] {
  const both = (f: (m: KeyMap) => string) => ({ p1: f(p1), p2: f(p2) });
  return [
    { action: t("移动"), ...both(dirs), note: t("左右走；下蹲；上跳，上 + 前 / 后斜跳；快速点两下前 / 后冲刺") },
    { action: t("防御"), p1: t("按住后"), p2: t("按住后"), note: t("没有防御键。按住后站防（挡中段、上段），按住后下蹲防（挡中段、下段）") },
    { action: t("轻攻击"), ...both(m => key(m, 'L')), note: t("站着出站轻，蹲着出蹲轻") },
    { action: t("重攻击"), ...both(m => key(m, 'H')), note: t("站着出站重，跳起后按出空中重；蹲着按没有招") },
    { action: t("必杀技"), ...both(m => key(m, 'SP')), note: t("单按、前 + 必杀、下 + 必杀，各是一招") },
    { action: t("投"), ...both(m => key(m, 'G')), note: t("贴身抓投，能抓按住后防御的对手（防御硬直中抓不到）；被抓时立刻按投键可以拆投") },
    { action: t("超必杀"), ...both(m => `${short(m, 'H')} + ${short(m, 'SP')}`), note: t("能量条（血条下方细条）满时，重和必杀同时按；耗光整条能量") },
  ];
}

export function controlsTableHtml(p1: KeyMap, p2: KeyMap): string {
  const rows = controlRows(p1, p2).map(r => `<tr><th>${r.action}</th><td><kbd>${r.p1}</kbd></td><td><kbd>${r.p2}</kbd></td><td>${r.note}</td></tr>`).join('');
  return `<table class="controls"><tr><th></th><th>P1</th><th>P2</th><th>${t("说明（\"前\"指朝向对手）")}</th></tr>${rows}</table>
    <p class="controls-tip">${t("能量靠打中、被打、被防住攒。部分普通技打中或被防后可以立刻接必杀或超必杀，看角色招式表的取消栏。")}</p>`;
}

/** 底部提示条：两行。第一行是两边的键位和系统键，第二行是出招方法 */
export function helpHtml(p1: KeyMap, p2: KeyMap): string {
  // 同一前缀（如"小键盘 "）只在第一个键前写一次：小键盘 1 轻 · 2 重 · 3 必杀 · 0 投
  const side = (n: string, m: KeyMap) => {
    const labels = (['L', 'H', 'SP', 'G'] as const).map(b => short(m, b));
    const btns = labels.map((k, i) => (i > 0 ? k.replace(/^(?:小键盘|Numpad) /, '') : k));
    return `<b>${n}</b> ${t("{0} 移动 · {1} 轻 · {2} 重 · {3} 必杀 · {4} 投", dirs(m), btns[0], btns[1], btns[2], btns[3])}`;
  };
  const alt = (['L', 'H', 'SP', 'G'] as const).map(b => p2[b].slice(1).map(keyLabel).join('')).join(' ');
  return `<div>${t("{0}　｜　{1}（或 {2}）　｜　F1 判定 · F2 暂停 · F3 步进 · Enter 重开 · F6 导出回放 · F7 静音 · F8 切歌 · Esc 菜单", side('P1', p1), side('P2', p2), alt)}</div>
    <div>${t("出招（\"前\"指朝向对手）：下 + 轻 蹲轻 · 跳起按重 空中重 · 必杀单按 / 前 + 必杀 / 下 + 必杀 三招 · {0} · 按住后防御（后下蹲防） · 点两下前 / 后冲刺", `<em>${t("能量满后 重 + 必杀同时按 = 超必杀")}</em>`)}</div>`;
}
