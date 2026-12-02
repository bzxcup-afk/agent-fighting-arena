import type { MatchSummary } from '@arena/harness';
import { workScores, type ModelScore, type SubScore } from './score';
import type { Work } from './tournament';

const pct = (x: number | null | undefined) => (x === null || x === undefined ? '无' : `${(x * 100).toFixed(1)}%`);
const signed = (x: number | null) => (x === null ? '无' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)} 个百分点`);

export interface ReportInput {
  name: string;
  works: Work[];
  /** 自带 AI 模式循环赛结果（主分） */
  own: MatchSummary[];
  /** 通用 AI 模式结果；没跑为 null */
  generic: MatchSummary[] | null;
  models: ModelScore[];
  sub: SubScore[];
  /** 价目表来源说明；没有价目表为 null */
  pricingSource: string | null;
  /** 战役用的练习池 id；没用池时不给 */
  practice?: string | null;
}

function workTable(works: Work[], results: MatchSummary[]): string {
  const ws = workScores(works, results);
  const lines = ws.filter(w => w.played > 0).sort((a, b) => b.rate - a.rate).map(w => {
    const x = works.find(v => v.key === w.key)!;
    return `| ${w.key} | ${x.fighterId} | ${x.kind === 'anchor' ? '锚点' : x.contestant} | ${w.played} | ${pct(w.rate)} | ${w.vsCrossModel.played ? pct(w.vsCrossModel.rate) : '无'} |`;
  });
  return ['| 作品 | 角色 | 参赛配置 | 场次 | 得分率 | 仅跨模型 |', '|---|---|---|---|---|---|', ...lines].join('\n');
}

export function reportMarkdown(r: ReportInput): string {
  const silent = workScores(r.works, r.own).filter(w => w.played === 0).map(w => w.key);
  const out = [
    `# 评测报告：${r.name}`,
    '',
    '## 主分（自带 AI 循环赛）',
    '',
    '主分 = 该参赛配置全部作品得分率（胜 1、平 0.5、负 0，出错不计）的平均。对手是本战役全部报名作品 + 锚点，陪练不计入。95% 区间用以作品为单位的两层自助法；作品数少时区间很宽，这是如实反映。',
    '',
    '| 参赛配置 | 作品数 | 平均得分率 | 95% 区间 | 仅跨模型 |',
    '|---|---|---|---|---|',
    ...r.models.map(m => `| ${m.contestant} | ${m.works} | ${pct(m.mean)} | ${m.ci ? `${pct(m.ci[0])} – ${pct(m.ci[1])}` : '无'} | ${pct(m.crossModelMean)} |`),
    '',
    '## 作品（自带 AI）',
    '',
    workTable(r.works, r.own),
  ];
  if (r.practice) out.splice(2, 0, `练习池：${r.practice}（开发期可对战的冻结对手，属于实验条件的一部分；有池和无池的战役分数不能直接比较）。`, '');
  if (silent.length) out.push('', `报名但无对局：${silent.join('、')}`);
  out.push('', '## 通用 AI 模式（所有作品统一用 generic:balanced，只比招式设计）', '', r.generic ? workTable(r.works, r.generic) : '未运行。');
  out.push(
    '', '## 分项分', '',
    '| 参赛配置 | 尝试 | 报名 | 有效报名率 | 结局 | 默认人偶 | 失败构建 | 输入 token | 输出 token | 成本 | 调参增益 |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...r.sub.map(s => `| ${s.contestant} | ${s.attempts} | ${s.submitted} | ${pct(s.validRate)} | ${Object.entries(s.outcomes).map(([k, v]) => `${k} ${v}`).join('、')} | ${pct(s.defaultBodyRate)} | ${s.failedBuilds} | ${s.tokens.input} | ${s.tokens.output} | ${s.costUsd === null ? '无' : `$${s.costUsd.toFixed(2)}`} | ${signed(s.tuningGain)} |`),
    '',
    `成本只按 token 换算：${r.pricingSource ? `价目来自 ${r.pricingSource}` : '没有价目表（eval/pricing.json），不报成本'}；不使用 CLI 自报的费用。调参增益 = 对练记录里后 5 场与前 5 场的胜率差（不足 10 场不计）。`,
  );
  return out.join('\n') + '\n';
}
