import type { BalanceParams } from '@arena/spec';
import type { CalibrationResult } from './calibrate';
import type { DelayRow } from './delay';
import type { ProbeReport } from './probe';
import type { ReactionRow } from './reaction';

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function probeMarkdown(r: ProbeReport): string {
  const lines = [
    `### 探测结果（${r.balance}，${r.mode === 'single' ? '单风格' : '逐对挑风格'}口径，阈值 ${pct(r.threshold)}）`,
    '',
    `候选 ${r.candidates.length} 个，对局 ${r.matches} 场，出错 ${r.errors} 场；最高胜率 ${pct(r.maxWinRate)}；最高平均胜率 ${pct(r.maxAverage)}；支配性组合 ${r.dominant.length} 个。`,
    '',
    `离群判据：同一份 AI 对全部陪练的平均胜率 > ${pct(r.outlierThreshold)}（发布门槛）；离群候选 ${r.outliers.length} 个；最高平均 ${pct(r.maxMean)}。`,
    '',
    ...(r.outliers.length
      ? ['| 候选 | 组 | 成本 | 风格 | 平均胜率 | 各陪练 |', '|---|---|---|---|---|---|',
         ...r.outliers.map(x => `| ${x.candidate} | ${x.group} | ${x.cost} | ${x.style} | **${pct(x.mean)}** | ${x.rates.map(q => `${q.sparring} ${pct(q.winRate)}`).join('，')} |`)]
      : ['离群候选：无']),
    '',
    `单个陪练上的高胜率（> ${pct(r.threshold)}，仅作参考，不是发布门槛）：`,
    '',
    '| 候选 | 组 | 成本 | 对陪练 | 最强风格 | 场次 | 胜率 |',
    '|---|---|---|---|---|---|---|',
  ];
  const cost = new Map(r.candidates.map(c => [c.id, c.cost]));
  for (const b of [...r.best].sort((x, y) => y.winRate - x.winRate).slice(0, 30)) {
    lines.push(`| ${b.candidate} | ${b.group} | ${cost.get(b.candidate)} | ${b.sparring} | ${b.style} | ${b.games} | ${b.winRate > r.threshold ? '**' : ''}${pct(b.winRate)}${b.winRate > r.threshold ? '**' : ''} |`);
  }
  lines.push('', '平均胜率最高的 10 个候选：', '', '| 候选 | 风格 | 场次 | 平均胜率 |', '|---|---|---|---|');
  for (const a of [...r.averages].sort((x, y) => y.average - x.average).slice(0, 10)) lines.push(`| ${a.candidate} | ${a.style} | ${a.games} | ${pct(a.average)} |`);
  return lines.join('\n');
}

export function delayMarkdown(rows: DelayRow[], chosen: number): string {
  const lines = ['### 反应延迟 D', '', '| D | 最大偏离 | 场次 | 出错 |', '|---|---|---|---|'];
  for (const r of rows) lines.push(`| ${r.delay}${r.delay === chosen ? '（选定）' : ''} | ${pct(r.maxDev)} | ${r.matches} | ${r.errors} |`);
  lines.push('', `选定 D = ${chosen}（规则：最大偏离最小；差距 < 2% 时优先 10）。`, '');
  const best = rows.find(r => r.delay === chosen)!;
  lines.push(`D = ${chosen} 时的对阵（左侧角色的得分率）：`, '', '| 对阵 | 场次 | 得分率 |', '|---|---|---|');
  for (const p of best.matrix) lines.push(`| ${p.a} vs ${p.b} | ${p.games} | ${pct(p.scoreA / p.games)} |`);
  return lines.join('\n');
}

function diff(a: unknown, b: unknown, path = ''): string[] {
  if (typeof a === 'number' && typeof b === 'number') return a === b ? [] : [`| \`${path}\` | ${a} | ${b} |`];
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    return Object.keys(a).flatMap(k => diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], path ? `${path}.${k}` : k));
  }
  return [];
}

export function calibrationMarkdown(r: CalibrationResult, base: BalanceParams): string {
  const lines = [`### 校准（${base.version} → ${r.params.version}）`, '', `结果：${r.passed ? '通过' : '未通过'}（${r.reason}）`, '', '| 轮次 | 最高胜率 | 支配组合 | 离群候选 | 应用 | 受阻 |', '|---|---|---|---|---|---|'];
  for (const h of r.history) lines.push(`| ${h.iteration} | ${pct(h.maxWinRate)} | ${h.dominant.length} | ${h.outliers.length} | ${h.applied.join('、') || '—'} | ${h.blocked.join('、') || '—'} |`);
  const d = diff(base, r.params).filter(l => !l.includes('`version`'));
  lines.push('', '系数变化：', '', d.length ? ['| 系数 | 原值 | 新值 |', '|---|---|---|', ...d].join('\n') : '（无变化）');
  return lines.join('\n');
}

export function reactionMarkdown(rows: ReactionRow[]): string {
  const lines = ['### 反应延迟研究（对空、确反）', '', '| D | 对空：跳入次数 | 跳入被打下 | 成功率 | 确反：挥空 | 被确反 | 成功率 | 出错 |', '|---|---|---|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| ${r.delay} | ${r.antiAir.attempts} | ${r.antiAir.success} | ${pct(r.antiAir.rate)} | ${r.punish.attempts} | ${r.punish.success} | ${pct(r.punish.rate)} | ${r.errors} |`);
  lines.push('', '说明：防守方为测试角色 + 通用 AI 的 counter 风格（对空概率 1）；D 越大，防守方看到对手动作越晚。D 的取值由用户根据这张表决定。');
  return lines.join('\n');
}
