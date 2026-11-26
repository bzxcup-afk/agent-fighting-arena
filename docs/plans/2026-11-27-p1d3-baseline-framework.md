# P1d-3 基线平衡框架：离群判据、动态演进流程、反应延迟裁定 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

---

## ⛔ 停止条件（执行方必须遵守，先读这一节）

| 编号 | 触发条件 | 位置 |
|---|---|---|
| **STOP-A** | Task 4 的测量全部跑完（**无论结果如何都要停**：D 和发布哪个平衡版本由用户拍板） | Task 4 Step 5 |
| **STOP-B** | 任何批量对战出现出错、AI 超时、异常或非法输出 | 任何一步 |

停止期间：
- **不要**注册新的平衡版本；
- **不要**修改 `ACTIVE_BALANCE`（保持 `BAL_0`）或 `REACTION_DELAY`（保持 10）；
- **不要**改阈值（离群 0.85、支配 0.8）、步长（×1.15）、样本量、迭代上限；
- **不要**合并到 `main`、不要推送。

Task 5 只能在用户回复 STOP-A 之后执行。

---

**Goal:** 把 P1d-2 收尾为"基线平衡框架"。不再追求"对每个陪练都不被支配"的绝对平衡；只修全面压制的离群打法，定下反应延迟 D，并写明以后如何根据 agent 实际对局动态调平衡。

**Architecture:**
- **离群判据**：`probe` 新增 `outliers`。一个候选只交一份 AI（单风格口径），对全部陪练的胜率**等权平均** > 0.85 才算离群。旧的"对任一陪练 > 0.8"（`dominant`）保留在报告里，只作参考。
- **校准改用离群判据**：`calibrate` 新增 `criterion: 'outlier' | 'dominant'`，缺省 `'outlier'`；只调成本（P1d-2 的 `costOnly` 不变）；迭代上限降为 3（"小幅上调"）。校准不达标不再是事故：用户可以选择保持 bal-0 并把离群打法记为已知问题。
- **动态演进流程**：新文档 `docs/balance/PROCESS.md`。内容包括：赛季内冻结平衡版本；赛季之间根据 agent 对局遥测找出胜率异常的打法，用回放复现，再出 bal-N；每个版本附数据报告。spec §1 成功标准 3、§5.7、§11 同步修改。
- **D**：用 P1d-2 Task 4 的反应延迟研究出曲线，由用户决定。

**Tech Stack:** 现有 `@arena/balance`、`@arena/harness`、`@arena/spec`；Vitest 3；本机 12 核，批量用 10 个 worker。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§1 成功标准 3，§5.7 校准，§11 开放问题 1、2）。上一轮数据：`docs/balance/p1d2-report.md`（STOP-1 处停止的报告）。

**分支：** 在 `feat/p1d2` 上继续（P1d-2 的 Task 1–4 和报告已经在这个分支上）。本计划**取代** P1d-2 计划的 Task 5 Step 5–6 和 Task 6。

## 出发点（P1d-2 的结论）

- 单风格口径下，"对任一陪练 > 80%"的支配组合有 45 个；只调成本 6 轮后仍有 43 个，最高胜率始终 100%。
- 这些支配大多是"某个候选 + 某种风格"克住某一个陪练 AI。例如成本 343 的 `arch-long-reach` 用 `counter` 风格打 spar-zoner 是 100%。它们反映的是脚本 AI 的漏洞，用改招式定价去消除，是在迁就假对手。
- 真正全面压制的只有少数几个。按 bal-0 的报告：`arch-zoner` 平均 97.2%，`rand-13` 94.4%，`rand-3` 89.3%，`rand-2`、`rand-17` 87.5%（该报告的平均按场次加权，本计划改为等权，数值会略有不同）。
- 用户裁定（2026-11-27）：不必立刻保证绝对平衡。agent 找到最优策略后再调整，动态演进；但要保留一个基本的平衡框架。

## 与 spec 的差异（本计划的裁定）

- §1 成功标准 3 原文："极端角色对 3 个标准陪练的胜率都不超过阈值（初值 80%）"。改为：
  - **首期标准**：预算内构造的极端角色，用同一份 AI 对 3 个标准陪练的**平均**胜率不超过 85%；
  - 单个陪练上的高胜率记录在报告里，不作为发布门槛；
  - 理由：陪练是脚本 AI，单一对阵的克制主要反映 AI 漏洞，而不是规则或定价问题。
- §5.7 增加"动态演进"：正式评测按赛季固定平衡版本；赛季之间依据 agent 对局数据修正。

## Global Constraints

- 测试夹具固定 `BAL_0`，`packages/sim/test/__snapshots__` 不得改变。
- 平衡参数文件只写到 `runs/`；注册与发布只在 Task 5 做，并且要有用户的明确裁定。
- 不提交 `docs/project-memory/README.md` 和 `docs/project-memory/P0B_BAKE.md`（另一个会话的文件）。
- 文档和代码注释用中文；提交信息用英文，并以 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` 结尾。

## Review Focus

1. **某个陪练的场次为 0**（全部出错被剔除）：平均胜率不能是 `NaN`，该行按 0 计入（STOP-B 会另行拦下出错）。Task 1 有测试。
2. **平均胜率恰好等于 0.85**：不算离群（严格大于）。Task 1 有测试。
3. **逐对口径（`mode: 'per-pair'`）**：同一候选对不同陪练的风格不同，离群行的风格必须标成"逐对"，不能误标成第一行的风格。Task 1 有测试。
4. **旧口径仍可用**：`criterion: 'dominant'` 时，`calibrate` 的行为和 P1d-2 完全一样（原有 4 个测试改为显式传入后全部通过）。Task 2 有测试。
5. **有支配组合、但没有离群候选**：缺省口径下第一轮就通过，参数不变，原因写"没有离群候选"。Task 2 有测试。

---

## 文件结构

| 文件 | 职责 | 任务 |
|---|---|---|
| `packages/balance/src/probe.ts` | 新增 `Outlier`、`candidateMeans`、`outliersOf`；`ProbeReport` 增加离群字段 | 1 |
| `packages/balance/src/report.ts` | 探测报告加离群表；校准报告加离群列 | 1、2 |
| `packages/balance/src/calibrate.ts` | `criterion` 选项，缺省按离群判据 | 2 |
| `packages/balance/src/cli.ts` | 传入离群阈值，`--criterion`，校准迭代上限缺省改为 3 | 2 |
| `packages/balance/test/probe.test.ts`、`calibrate.test.ts`、`report.test.ts`（新） | 测试 | 1、2 |
| `docs/balance/PROCESS.md`（新） | 动态演进流程 | 3 |
| spec、`packages/harness/README.md` | 判据和流程的文字修改 | 3、5 |
| `docs/balance/p1d3-report.md`（新） | 测量与裁定 | 4、5 |

---

### Task 1: 离群判据（探测）

**Files:**
- Modify: `packages/balance/src/probe.ts`、`packages/balance/src/report.ts`
- Test: `packages/balance/test/probe.test.ts`、`packages/balance/test/report.test.ts`（新建）

**Interfaces:**
- Produces:
  - `interface Outlier { candidate: string; group: KnobGroup; style: string; cost: number; mean: number; rates: { sparring: string; winRate: number; games: number }[] }`
  - `candidateMeans(best: PairResult[], cands: Candidate[], mode: 'single' | 'per-pair'): Outlier[]`：每个候选一行，`mean` = 该候选各行 `winRate` 的等权平均，按 `mean` 降序。
  - `outliersOf(best, cands, threshold: number, mode): Outlier[]`：`candidateMeans(...)` 里 `mean > threshold` 的行。
  - `ProbeReport` 新增 `outlierThreshold: number; outliers: Outlier[]; maxMean: number`。
  - `probe(o)` 新增可选参数 `outlierThreshold?: number`（缺省 0.85）。

- [ ] **Step 1: 写失败测试**

在 `packages/balance/test/probe.test.ts` 顶部 import 改为：

```ts
import { candidates, outliersOf, probe, scoreFor, type Candidate, type PairResult } from '../src/probe';
```

文件末尾追加：

```ts
describe('离群判据', () => {
  const cand = (id: string): Candidate => ({ id, group: 'projectile', genome: {} as Candidate['genome'], cost: 600 });
  const row = (candidate: string, sparring: string, style: string, winRate: number, games = 24): PairResult =>
    ({ candidate, group: 'projectile', sparring, style, games, score: winRate * games, winRate });

  it('对全部陪练等权平均 > 阈值才算离群；单个陪练 100% 不算', () => {
    const best = [
      row('a', 's1', 'zoner', 1), row('a', 's2', 'zoner', 0.9), row('a', 's3', 'zoner', 0.8),
      row('b', 's1', 'counter', 1), row('b', 's2', 'counter', 0.3), row('b', 's3', 'counter', 0.2),
    ];
    const o = outliersOf(best, [cand('a'), cand('b')], 0.85, 'single');
    expect(o.map(x => x.candidate)).toEqual(['a']);
    expect(o[0]!.mean).toBeCloseTo(0.9, 10);
    expect(o[0]!.style).toBe('zoner');
    expect(o[0]!.cost).toBe(600);
    expect(o[0]!.rates).toHaveLength(3);
  });

  it('平均恰好等于阈值不算离群', () => {
    const best = [row('a', 's1', 'zoner', 0.85), row('a', 's2', 'zoner', 0.85), row('a', 's3', 'zoner', 0.85)];
    expect(outliersOf(best, [cand('a')], 0.85, 'single')).toEqual([]);
  });

  it('某个陪练场次为 0 时按 0 计入，不出现 NaN', () => {
    const best = [row('a', 's1', 'zoner', 1), row('a', 's2', 'zoner', 1), row('a', 's3', 'zoner', 0, 0)];
    const o = outliersOf(best, [cand('a')], 0.5, 'single');
    expect(o).toHaveLength(1);
    expect(Number.isNaN(o[0]!.mean)).toBe(false);
    expect(o[0]!.mean).toBeCloseTo(2 / 3, 10);
  });

  it('逐对口径下风格标为"逐对"', () => {
    const best = [row('a', 's1', 'zoner', 1), row('a', 's2', 'counter', 1), row('a', 's3', 'pressure', 1)];
    expect(outliersOf(best, [cand('a')], 0.85, 'per-pair')[0]!.style).toBe('逐对');
  });
});
```

在已有的 `'同一个候选对所有陪练用同一种风格；报告带平均胜率'` 测试里，`expect(r.maxAverage)…` 那一行之后追加（探测结果变量名是 `r`）：

```ts
    expect(r.outlierThreshold).toBe(0.85);
    expect(Array.isArray(r.outliers)).toBe(true);
    expect(r.maxMean).toBeGreaterThanOrEqual(0);
    for (const x of r.outliers) expect(x.mean).toBeGreaterThan(0.85);
```

新建 `packages/balance/test/report.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { probeMarkdown } from '../src/report';
import type { ProbeReport } from '../src/probe';

const base: ProbeReport = {
  balance: 'bal-0', threshold: 0.8, candidates: [{ id: 'arch-zoner', group: 'projectile', genome: {} as ProbeReport['candidates'][number]['genome'], cost: 642 }],
  best: [], dominant: [], maxWinRate: 1, matches: 0, errors: 0, mode: 'single', averages: [], maxAverage: 0,
  outlierThreshold: 0.85, maxMean: 0.97,
  outliers: [{ candidate: 'arch-zoner', group: 'projectile', style: 'zoner', cost: 642, mean: 0.972, rates: [{ sparring: 'spar-counter', winRate: 1, games: 24 }, { sparring: 'spar-pressure', winRate: 0.958, games: 24 }, { sparring: 'spar-zoner', winRate: 0.958, games: 24 }] }],
};

describe('probeMarkdown', () => {
  it('写出离群判据、离群候选数和离群表', () => {
    const md = probeMarkdown(base);
    expect(md).toContain('离群判据：同一份 AI 对全部陪练的平均胜率 > 85.0%');
    expect(md).toContain('离群候选 1 个');
    expect(md).toContain('| arch-zoner | projectile | 642 | zoner | **97.2%** | spar-counter 100.0%，spar-pressure 95.8%，spar-zoner 95.8% |');
  });
  it('没有离群候选时写"无"', () => {
    expect(probeMarkdown({ ...base, outliers: [] })).toContain('离群候选：无');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/balance/test/probe.test.ts packages/balance/test/report.test.ts`
Expected: FAIL（`outliersOf` 不存在；报告里没有离群表）。

- [ ] **Step 3: 实现**

`packages/balance/src/probe.ts`：

1. 在 `PairResult` 之后加：

```ts
/** 一个候选（只交一份 AI）对全部陪练的胜率汇总；mean 为各陪练胜率的等权平均 */
export interface Outlier { candidate: string; group: KnobGroup; style: string; cost: number; mean: number; rates: { sparring: string; winRate: number; games: number }[] }
```

2. `ProbeReport` 增加三个字段：

```ts
  /** 离群阈值：同一份 AI 对全部陪练的平均胜率超过它即为离群（发布门槛） */
  outlierThreshold: number;
  outliers: Outlier[];
  maxMean: number;
```

3. 在 `scoreFor` 之后加：

```ts
/** 每个候选对全部陪练的等权平均胜率，按平均降序（场次为 0 的陪练按 0 计入） */
export function candidateMeans(best: PairResult[], cands: Candidate[], mode: 'single' | 'per-pair'): Outlier[] {
  const out: Outlier[] = [];
  for (const c of cands) {
    const rs = best.filter(b => b.candidate === c.id);
    if (!rs.length) continue;
    out.push({
      candidate: c.id, group: c.group, cost: c.cost,
      style: mode === 'single' ? rs[0]!.style : '逐对',
      mean: rs.reduce((a, r) => a + r.winRate, 0) / rs.length,
      rates: rs.map(r => ({ sparring: r.sparring, winRate: r.winRate, games: r.games })),
    });
  }
  return out.sort((x, y) => y.mean - x.mean);
}

/** 离群候选：平均胜率严格大于阈值 */
export function outliersOf(best: PairResult[], cands: Candidate[], threshold: number, mode: 'single' | 'per-pair'): Outlier[] {
  return candidateMeans(best, cands, mode).filter(m => m.mean > threshold);
}
```

4. `probe` 的参数类型加 `outlierThreshold?: number;`。在 `return` 之前加：

```ts
  const outlierThreshold = o.outlierThreshold ?? 0.85;
  const means = candidateMeans(best, cands, mode);
```

`return` 对象里加：

```ts
    outlierThreshold, outliers: means.filter(m => m.mean > outlierThreshold), maxMean: means[0]?.mean ?? 0,
```

`packages/balance/src/report.ts` 的 `probeMarkdown`：把第 3 行（`候选 … 支配性组合 … 个。`）之后、支配表表头之前改成：

```ts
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
```

（原来的支配表表头和表行保持不变，接在后面。）

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run packages/balance/test && pnpm typecheck`
Expected: PASS。如果 `calibrate.test.ts` 因为桩函数缺少新字段而类型报错，在它的 `report()` 桩里补上 `outlierThreshold: 0.85, outliers: [], maxMean: 0`（Task 2 会再改这个桩）。

- [ ] **Step 5: 提交**

```bash
git add packages/balance
git commit -m "feat(balance): outlier criterion — a candidate is an outlier when one AI averages above 85% across all sparring partners; per-partner dominance kept for reference

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: 校准改用离群判据

**Files:**
- Modify: `packages/balance/src/calibrate.ts`、`packages/balance/src/report.ts`、`packages/balance/src/cli.ts`
- Test: `packages/balance/test/calibrate.test.ts`、`packages/balance/test/report.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `Outlier`、`ProbeReport.outliers`。
- Produces:
  - `CalibrationStep` 新增 `outliers: Outlier[]`；
  - `calibrate(o)` 新增 `criterion?: 'outlier' | 'dominant'`（缺省 `'outlier'`）；通过原因：离群口径为 `'没有离群候选'`，支配口径保持 `'没有支配性角色'`；
  - 命令行：`pnpm balance calibrate … [--criterion outlier|dominant]`，`--max-iter` 缺省改为 3。

- [ ] **Step 1: 写失败测试**

`packages/balance/test/calibrate.test.ts`：

1. import 改为 `import type { Outlier, PairResult, ProbeReport } from '../src/probe';`
2. 桩函数改为：

```ts
const out = (group: PairResult['group'], mean: number): Outlier =>
  ({ candidate: `o-${group}`, group, style: 'zoner', cost: 600, mean, rates: [] });
const report = (dominant: PairResult[], outliers: Outlier[] = []): ProbeReport =>
  ({ balance: 'x', threshold: 0.8, candidates: [], best: dominant, dominant, maxWinRate: Math.max(0, ...dominant.map(d => d.winRate)), matches: 0, errors: 0, mode: 'single', averages: [], maxAverage: 0, outlierThreshold: 0.85, outliers, maxMean: Math.max(0, ...outliers.map(x => x.mean)) });
```

3. 原有 `describe('calibrate（桩函数）')` 里的 3 个测试和 `describe('calibrate 默认只调成本')` 里的 1 个测试，`calibrate({` 的参数都加上 `criterion: 'dominant',`（断言不改）。
4. 文件末尾追加：

```ts
describe('calibrate 缺省按离群判据', () => {
  it('有支配组合但没有离群候选：第一轮通过，参数不变', async () => {
    const r = await calibrate({ start: BAL_0, version: 'bal-1', maxIter: 3, probe: async () => report([dom('reach', 1)], []), invalid: () => [] });
    expect(r.passed).toBe(true);
    expect(r.reason).toBe('没有离群候选');
    expect(r.params.cost).toEqual(BAL_0.cost);
    expect(r.history).toHaveLength(1);
  });
  it('飞行道具离群：只上调飞行道具成本，下一轮无离群即通过', async () => {
    let n = 0;
    const r = await calibrate({
      start: BAL_0, version: 'bal-1', maxIter: 3,
      probe: async () => (n++ === 0 ? report([dom('reach', 1)], [out('projectile', 0.97)]) : report([dom('reach', 1)], [])),
      invalid: () => [],
    });
    expect(r.passed).toBe(true);
    expect(r.params.cost.projBase).toBe(46);
    expect(r.params.cost.lEffW).toBe(BAL_0.cost.lEffW);
    expect(r.history[0]!.outliers.map(x => x.group)).toEqual(['projectile']);
    expect(r.history.map(h => h.applied)).toEqual([['projectile'], []]);
  });
  it('离群一直存在：达到迭代上限', async () => {
    const r = await calibrate({ start: BAL_0, version: 'bal-1', maxIter: 3, probe: async () => report([], [out('projectile', 0.97)]), invalid: () => [] });
    expect(r.passed).toBe(false);
    expect(r.reason).toBe('达到迭代上限');
  });
});
```

`packages/balance/test/report.test.ts` 追加：

```ts
import { calibrationMarkdown } from '../src/report';
import { BAL_0 } from '@arena/spec';

describe('calibrationMarkdown', () => {
  it('每轮写出离群候选数', () => {
    const md = calibrationMarkdown({ passed: true, reason: '没有离群候选', params: { ...BAL_0, version: 'bal-1' }, history: [{ iteration: 1, maxWinRate: 1, dominant: [], outliers: [], applied: [], blocked: [] }] }, BAL_0);
    expect(md).toContain('| 轮次 | 最高胜率 | 支配组合 | 离群候选 | 应用 | 受阻 |');
    expect(md).toContain('| 1 | 100.0% | 0 | 0 | — | — |');
  });
});
```

（这两个 import 放到文件顶部：`import { calibrationMarkdown, probeMarkdown } from '../src/report';`、`import { BAL_0 } from '@arena/spec';`。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/balance/test/calibrate.test.ts packages/balance/test/report.test.ts`
Expected: FAIL（缺省口径仍按支配组合；`history[0].outliers` 不存在；报告没有离群列）。

- [ ] **Step 3: 实现**

`packages/balance/src/calibrate.ts`：

```ts
import type { Outlier, PairResult, ProbeReport } from './probe';

export interface CalibrationStep { iteration: number; maxWinRate: number; dominant: PairResult[]; outliers: Outlier[]; applied: KnobGroup[]; blocked: KnobGroup[] }
```

`calibrate` 参数加：

```ts
  /** 判据：'outlier'（缺省，平均胜率离群）或 'dominant'（旧口径：对任一陪练支配） */
  criterion?: 'outlier' | 'dominant';
```

循环体改为：

```ts
    const rep = await o.probe(params);
    const crit = o.criterion ?? 'outlier';
    const step: CalibrationStep = { iteration: it, maxWinRate: rep.maxWinRate, dominant: rep.dominant, outliers: rep.outliers, applied: [], blocked: [] };
    history.push(step);
    const targets: { group: KnobGroup }[] = crit === 'outlier' ? rep.outliers : rep.dominant;
    if (targets.length === 0) return { passed: true, reason: crit === 'outlier' ? '没有离群候选' : '没有支配性角色', params, history };
    const groups = [...new Set(targets.map(d => d.group))];
```

（其余不变；"需要人工裁定"那句里的"支配组"改成 `${crit === 'outlier' ? '离群组' : '支配组'}`。）

`packages/balance/src/report.ts` 的 `calibrationMarkdown`：表头改为 `'| 轮次 | 最高胜率 | 支配组合 | 离群候选 | 应用 | 受阻 |', '|---|---|---|---|---|---|'`；行改为：

```ts
  for (const h of r.history) lines.push(`| ${h.iteration} | ${pct(h.maxWinRate)} | ${h.dominant.length} | ${h.outliers.length} | ${h.applied.join('、') || '—'} | ${h.blocked.join('、') || '—'} |`);
```

`packages/balance/src/cli.ts`：
1. `parseArgs` 选项加 `criterion: { type: 'string' }`；
2. `runProbe` 的参数加 `outlierThreshold: 0.85,`；
3. `calibrate` 调用里 `maxIter: num(values['max-iter'], 3)`，并加 `criterion: (values.criterion as 'outlier' | 'dominant' | undefined) ?? 'outlier',`；
4. 校准时打印的那行改为 ``console.log(`探测 ${b.version}：最高 ${(p.maxWinRate * 100).toFixed(1)}%，支配 ${p.dominant.length}，离群 ${p.outliers.length}（最高平均 ${(p.maxMean * 100).toFixed(1)}%）`)``；
5. `probe` 命令的退出码不变（只看出错）。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run packages/balance/test && pnpm test && pnpm typecheck`
Expected: 全部 PASS；`git diff --stat packages/sim/test/__snapshots__` 为空。

- [ ] **Step 5: 提交**

```bash
git add packages/balance
git commit -m "feat(balance): calibration targets outlier candidates by default (cost-only, 3 iterations); per-partner dominance kept as an explicit criterion

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: 动态演进流程文档与 spec 修改

**Files:**
- Create: `docs/balance/PROCESS.md`
- Modify: `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§1 成功标准 3、§5.7）、`packages/harness/README.md`（"平衡（P1d）"一节）

- [ ] **Step 1: 写 `docs/balance/PROCESS.md`**

```markdown
# 平衡流程：基线框架 + 动态演进

## 原则

- 不追求开局即绝对平衡。陪练是脚本 AI，单一对阵上的克制大多反映 AI 漏洞，不代表规则或定价有问题。
- 参赛 agent 找到的强势打法本身就是 benchmark 要测的能力，不在赛季中途削弱。
- 平衡版本只在赛季之间更新，每次更新都附数据报告。

## 基线框架（始终生效）

1. **硬约束**：整包预算 1000、单招硬上限、最小帧数公式、组合检查（无限连拒绝）、退化打法防护（spec §5.1–§5.6）。
2. **发布门槛**：预算内构造的极端角色，用同一份 AI 对 3 个标准陪练的平均胜率不超过 85%（`pnpm balance probe` 的"离群候选"为 0）。
3. **参考指标**：单个陪练上 > 80% 的组合（"支配组合"）列在报告里，用来发现陪练 AI 的漏洞，不作为发布门槛。

## 赛季

- 一个赛季固定一个平衡版本 `bal-N` 和一个反应延迟 D。赛季内的所有正式对局都记录这两个值（战报已带 `balance`、`delay` 字段）。
- 赛季内发现漏洞：记入当前版本的"已知问题"，不改版本。
- 新赛季：旧赛果保留；参赛作品在新版本下重新校验、重新对战。

## 赛季之间的修正流程

1. **找异常**：汇总本赛季对局，按角色和"招式槽位 × 结果"统计胜率与伤害来源（`telemetry`），列出胜率异常、或伤害高度集中在某一类招式上的打法。
2. **复现**：用 `pnpm fight verify` 回放可疑对局，确认是规则、定价，还是个别作品的问题。
3. **修正**：只调成本（`pnpm balance calibrate`，缺省按离群判据、只调 `cost.*`）；必须改最小帧数或规则时，单独写计划。
4. **验证**：新版本下探测离群候选为 0；真实角色全部校验通过；千局回归无出错。
5. **发布**：注册 `bal-N+1`，写报告（改了什么、依据哪些对局、预计影响哪些作品），由人确认后生效。

## 记录

- 每个版本一份报告：`docs/balance/<版本或阶段>-report.md`。
- 未通过的校准结果存档为 `docs/balance/<版本>-rejected.json`，不注册。
```

- [ ] **Step 2: 修改 spec**

§1 成功标准 3 替换为：

```markdown
3. 在预算内构造的极端角色，用同一份 AI 对 3 个标准陪练的**平均**胜率不超过阈值（初值 85%）。单个陪练上的高胜率只作参考（陪练是脚本 AI，单一对阵的克制多反映 AI 漏洞）。平衡按赛季动态演进，见 §5.7 和 `docs/balance/PROCESS.md`。
```

§5.7 末尾追加：

```markdown
   **动态演进**（2026-11-27 裁定）：首期不追求绝对平衡，只保证基线框架（硬约束 + 离群门槛）。正式评测按赛季固定平衡版本和反应延迟 D；赛季之间依据参赛 agent 的对局数据修正，流程见 `docs/balance/PROCESS.md`。
```

- [ ] **Step 3: 修改 `packages/harness/README.md`**

"平衡（P1d）"一节的第二条（工具说明）替换为：

```markdown
- 工具：探测 `pnpm balance probe --bal bal-0 [--mode single|per-pair]`（发布门槛是"离群候选"为 0：同一份 AI 对全部陪练平均胜率 > 85%）；反应延迟研究 `pnpm balance reaction`；校准 `pnpm balance calibrate [--criterion outlier|dominant]`（缺省只调成本、3 轮）。流程见 `docs/balance/PROCESS.md`。
```

- [ ] **Step 4: 提交**

```bash
git add docs/balance/PROCESS.md docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md packages/harness/README.md
git commit -m "docs(balance): baseline framework and season-based dynamic balancing process; success criterion 3 uses the average win rate of one AI across all sparring partners

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 测量 ——【STOP-A，必停】

**Files:**
- Create: `docs/balance/p1d3-report.md`

报告骨架：

```markdown
# P1d-3 基线平衡报告（2026-11-xx）

## 1. bal-0 离群探测
## 2. 只调成本的小幅校准（如需要）
## 3. 反应延迟研究
## 4. 用户裁定
## 5. 发布与回归（Task 5 填写）
```

- [ ] **Step 1: bal-0 离群探测**

Run: `pnpm balance probe --bal bal-0 --mode single --workers 10 --out runs/p1d3-probe-bal-0`
Expected: 出错 0（否则 **STOP-B**）。

把离群表和"单个陪练高胜率"前 10 行贴进第 1 节，写明离群候选数和最高平均胜率。

- [ ] **Step 2: 小幅校准（离群候选 > 0 时才做）**

离群候选为 0：第 2 节写"无需校准"，进入 Step 3。

否则 Run: `pnpm balance calibrate --from bal-0 --version bal-1 --workers 10 --out runs/p1d3-calibrate --write runs/p1d3-calibrate/bal-1.json`

（缺省：离群口径、只调成本、3 轮。参数文件只写到 `runs/`。）

把 `runs/p1d3-calibrate/report.md` 贴进第 2 节。**无论通过与否都继续 Step 3**：校准不达标是用户在 STOP-A 处要裁定的选项之一，不是事故。

- [ ] **Step 3: 反应延迟研究**

Run: `pnpm balance reaction --delays 6,8,10,12,14 --matches 40 --out runs/p1d3-reaction`
Expected: 每行出错 0（否则 **STOP-B**）。

把表格贴进第 3 节，并写明：
- 对空、确反两条曲线是否单调，哪一段变化最明显；
- 对空口径是"按跳跃计"（P1d-2 Task 4 的裁定：尝试 = 进攻方离地次数，成功 = 该次跳跃中防守方命中空中的进攻方）。

- [ ] **Step 4: 提交报告**

```bash
git add docs/balance/p1d3-report.md
git commit -m "docs(balance): P1d-3 measurements — outlier probe, small cost-only calibration and reaction-delay curves (awaiting decisions)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 5: ⛔ 停止，向用户汇报**

汇报内容：离群候选（是哪些、平均多少）、校准结论和系数变化、两条反应曲线。请用户回复：

1. **D 取多少**（可以是 6–14 之外的值）；
2. **赛季 0 用哪个平衡版本**：
   - 校准通过时：发布 `bal-1`，或保持 `bal-0`；
   - 校准未通过或没做时：保持 `bal-0`，把离群打法记为已知问题；或者用户另给指示。

等用户回复后，把回复原文记进第 4 节，再执行 Task 5。

---

### Task 5: 按裁定发布与回归（STOP-A 之后才能执行）

**Files:**
- Modify（视裁定而定）：`packages/ai-runtime/src/observe.ts`、`packages/spec/src/balance.ts`、`packages/spec/src/balances/bal-1.json`、`packages/spec/test/balance-params.test.ts`、`docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`、`packages/harness/README.md`、`docs/balance/p1d3-report.md`

- [ ] **Step 1: 设定 D**

把 `REACTION_DELAY`（`packages/ai-runtime/src/observe.ts`）改为用户给的值，注释写明"由用户依据 `docs/balance/p1d3-report.md` 第 3 节决定"。不是 10 时，用 `grep -rn "delay.*10\|10.*delay\|REACTION_DELAY" packages/*/test` 找出测试里写死 10 的地方，改为引用 `REACTION_DELAY`。

Run: `pnpm test`
Expected: PASS；`git diff --stat packages/sim/test/__snapshots__` 为空。

- [ ] **Step 2: 发布 bal-1（仅当用户选择发布）**

1. `mkdir -p packages/spec/src/balances && cp runs/p1d3-calibrate/bal-1.json packages/spec/src/balances/bal-1.json`；
2. `packages/spec/src/balance.ts`：加 `import BAL_1_JSON from './balances/bal-1.json';` 和 `export const BAL_1 = BAL_1_JSON as BalanceParams;`，在 `BALANCES` 里注册 `'bal-1': BAL_1`，并把 `ACTIVE_BALANCE` 改为 `BAL_1`；
3. `packages/spec/test/balance-params.test.ts`：注册表断言改为 `expect(Object.keys(BALANCES)).toEqual(['bal-0', 'bal-1'])`，生效版本断言改为 `bal-1`；
4. `pnpm arena:prepare -- --rebuild`：5 个角色都要 `✓`，把新预算记进报告第 5 节；
5. `pnpm balance probe --bal bal-1 --mode single --workers 10 --out runs/p1d3-probe-bal-1`：**离群候选必须为 0**。否则撤销本步全部改动（`git checkout -- packages/spec`，删除 `packages/spec/src/balances/bal-1.json`），回到 STOP-A 向用户汇报。

用户选择保持 `bal-0`：本步不做，在报告第 5 节写"赛季 0 使用 bal-0"，列出已知问题（离群候选及其平均胜率）。

- [ ] **Step 3: 千局回归**

Run: `pnpm fight batch fighters/paper-crane fighters/brass-ram fighters/spar-pressure fighters/spar-zoner fighters/spar-counter --repeats 25 --startX 1500,2500 --workers 10 --seed 1 --out runs/p1d3-1k`
Expected: 1000 场，出错、超时、异常、非法输出都为 0（否则 **STOP-B**）。

Run: `pnpm fight verify runs/p1d3-1k/matches/500.json`
Expected: `✓ 回放一致`。

- [ ] **Step 4: 全量回归**

Run: `pnpm test && pnpm typecheck && pnpm test:blender && pnpm --filter @arena/app build`
Expected: 全部通过；`git diff --stat packages/sim/test/__snapshots__` 为空。

- [ ] **Step 5: 文档**

- spec §11 开放问题 1（D）和 2（系数）：写明赛季 0 的 D 和平衡版本，引用 `docs/balance/p1d3-report.md`；
- `packages/harness/README.md` "平衡（P1d）"一节第一条：写明赛季 0 的平衡版本和 D；
- 报告第 5 节：发布内容、千局排名表、回归结果、已知问题（离群打法；P1d-2 报告里的单陪练支配组合——作为陪练 AI 的已知漏洞；飞行道具几乎无法跳过的规则事实；探测只覆盖通用 AI）。

- [ ] **Step 6: 提交**

```bash
git add packages docs/specs docs/balance
git commit -m "feat(spec,ai-runtime): season 0 baseline — reaction delay D and balance version per user ruling; 1000-match regression

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Run: `git status --short`
Expected: 只剩 `docs/project-memory/` 的改动。

之后按执行技能做全分支终审（`git merge-base main HEAD` 起算，覆盖 P1d-2 与 P1d-3 的全部提交）。**合并到 `main` 需要用户确认。**
