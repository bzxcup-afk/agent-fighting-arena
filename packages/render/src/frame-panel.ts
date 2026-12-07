import { formatText, type Translate } from './text';
import { moveOf, RULES, type World } from '@arena/sim';
import { frameAdvantage } from '@arena/spec';

const signed = (x: number) => `${x >= 0 ? '+' : ''}${x}`;

/** 双方当前状态的一行说明：招式、阶段与阶段内第几帧、帧数据、血量与能量 */
export function sideRows(w: World, t: Translate = formatText): [string, string] {
  return w.fighters.map((f, i) => {
    const tail = t("血 {0} · 能量 {1}", f.hp, f.meter);
    const m = f.mode === 'attack' ? moveOf(f) : null;
    if (!m || !f.move) return `P${i + 1} ${f.mode} · ${tail}`;
    const phase = f.mf <= m.startup ? [t("前摇"), f.mf, m.startup]
      : f.mf <= m.startup + m.active ? [t("生效"), f.mf - m.startup, m.active]
      : [t("收招"), f.mf - m.startup - m.active, m.recovery];
    return t("P{0} {1} {2} {3}/{4}（前摇 {5} · 生效 {6} · 收招 {7}；命中 {8} · 被防 {9}）· {10}", i + 1, f.move, phase[0], phase[1], phase[2], m.startup, m.active, m.recovery, signed(frameAdvantage(m.hitstun, m)), signed(frameAdvantage(m.blockstun, m)), tail);
  }) as [string, string];
}

const fmt = (x: number) => (Math.round(x * 10) / 10).toString();

/** 血量曲线的 SVG path：x 从 0 到 width 对应第 1 帧到最后一帧；y = 0 是满血。点数超过 width 时按列抽样，并保留最后一帧 */
export function hpPath(hp: readonly [number, number][], side: 0 | 1, width: number, height: number, max = RULES.hp): string {
  const n = hp.length;
  if (!n) return '';
  const cols = Math.min(n, width + 1);
  const pts: string[] = [];
  for (let c = 0; c < cols; c++) {
    const i = cols === 1 ? 0 : Math.round((c * (n - 1)) / (cols - 1));
    const x = cols === 1 ? 0 : (c * width) / (cols - 1);
    const y = height * (1 - hp[i]![side] / max);
    pts.push(`${c ? 'L' : 'M'}${fmt(x)},${fmt(y)}`);
  }
  return pts.join(' ');
}
