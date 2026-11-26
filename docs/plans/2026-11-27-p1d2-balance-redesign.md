# P1d-2 平衡重做：稳健陪练、单风格口径、只调成本、反应延迟由用户裁定 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

---

## ⛔ 停止条件（执行方必须遵守，先读这一节）

上一轮 P1d 的执行越过了"校准未达标就停下"的规定，发布了一个无效的平衡版本，结果被整体回滚。本计划有 **3 个硬停止点**。遇到任何一个，**立刻停止执行**：把对应报告的路径和结论交给用户，等用户回复后再继续。停止期间：
- **不要**注册新的平衡版本；
- **不要**修改 `ACTIVE_BALANCE` 或 `REACTION_DELAY`；
- **不要**改阈值、步长、样本量；
- **不要**"先发布、再在报告里写遗留问题"。

| 编号 | 触发条件 | 位置 |
|---|---|---|
| **STOP-1** | 只调成本的校准结果不是"没有支配性角色"（达到迭代上限，或需要人工裁定） | Task 5 Step 4 |
| **STOP-2** | 反应延迟研究跑完（**无论结果如何都要停**：D 是设计决定，由用户拍板） | Task 5 Step 5 |
| **STOP-3** | 任何批量对战出现出错、AI 超时、异常或非法输出 | 任何一步 |

Task 6 只能在用户对 STOP-2 给出 D、并且（如果触发过）对 STOP-1 给出裁定之后执行。

---

**Goal:** 重做 P1d 中没有成立的部分。
- 先让陪练 AI 不容易被单一打法针对；
- 按 spec §1 成功标准 3 的原文口径（对 3 个陪练**每一个**的胜率都不超过 80%），但每个候选**只用一种 AI 风格**打全部陪练（参赛者只交一份 AI），重新探测；
- 需要时只调成本权重来校准；
- 用对 D 敏感的指标测量反应延迟，交给用户决定；
- 达标后才发布平衡版本。

**Architecture:**
- **探测口径**：`probe` 新增 `mode: 'single'`（默认）。每个候选按"对 3 个陪练的平均胜率"挑一种风格，然后用这一种风格检查对每个陪练的胜率；报告同时给出平均胜率。旧的逐对挑风格口径保留为 `mode: 'per-pair'`，只用于对比。
- **只调成本**：旋钮组新增"成本版"，只含 `cost.*` 字段；`calibrate` 默认只用成本版。最小帧数系数不动，真实角色的帧表就不会失效，唯一的约束是预算 ≤ 1000。
- **稳健陪练 AI**：通用 AI 在 `init` 时读对手招式表做针对性调整：
  - 被对手射程压制时主动贴近；
  - 对手有当身时少牵制、多投；
  - 对手有指令投时保持距离；
  - 对手有无敌技时，在对手倒地和刚起身的几帧里只防不攻。
  
  另加一条动态规则：在自己够不着的距离上连续挨打，就进入一段"贴近模式"。
- **反应延迟研究**：两个脚本化场景，在 D ∈ {6, 8, 10, 12, 14} 下各测一遍：
  - 对空成功率（对手前跳 + j.H，防守方能否用 2SP 打下来）；
  - 确反成功率（对手在射程边缘挥空 5H，防守方能否在收招中打中）。
  
  输出成功率曲线，由用户决定 D。

**Tech Stack:** 现有 `@arena/balance`、`@arena/harness`、`@arena/ai-runtime`；Vitest 3；本机 12 核，批量用 10 个 worker。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§1 成功标准 3，§5，§10 P1，§11 开放问题 1、2）。上一轮的数据与根因：`docs/balance/bal-1-report.md`（尤其是开头的撤回说明和第 6 节）。上一轮计划：`docs/plans/2026-11-26-p1d-balance.md`。

## 上一轮的结论（本计划的出发点）

- **支配来自陪练 AI 可被针对**：成本只有 343 的 `arch-long-reach`（4 个普通技，射程 1500）对竹影 24 战全胜，对铁犀却是 0%。
- **"逐对挑最强风格"放大了这个问题**：每个候选对每个陪练都能挑最克制它的风格，等于假设参赛者为每个对手各写一份 AI。
- **最小帧数系数和成本权重绑在一个旋钮组里**：5 个真实角色的帧数紧贴 bal-0 的下限，一动最小帧数系数就失效，所以校准很快受阻。
- **"最大偏离"对 D 不敏感**：每个对阵只有 24 场，抽样误差约 ±10 个百分点，比 D 带来的差别大得多。

## 与 spec 的差异（本计划的裁定）

- **成功标准 3 的口径**：沿用原文"对 3 个陪练的胜率都不超过 80%"，补充一条约定——每个候选只能用一种 AI 风格（4 种里平均胜率最高的那种）打全部陪练。平均胜率只作参考，不作判据。
- **D 的决定权**：spec §11 写的是"在 P1 用陪练数据确定"。本计划只负责测量并给出曲线，**不自动选**。
- **成本校准的步长**：仍是 ×1.15，最多 6 轮；只动 `cost.*`。

## Global Constraints

- **探测参数**：12 个原型 + 24 个随机候选；4 种风格；起始距离 1500、2500；粗筛每对 8 场；粗筛超过 0.7 的复核 16 场；阈值 0.8。
- **陪练**：`fighters/spar-pressure`、`fighters/spar-zoner`、`fighters/spar-counter`，用自带 AI（`generic:manifest`，会经过新的针对性调整）。
- **反应延迟研究**：
  - D ∈ {6, 8, 10, 12, 14}；
  - 每个 D、每个场景跑 40 场（种子 `mixSeed(seed, 场次)`）；
  - 防守方都用测试角色 `makeTestFighter`（2SP 是带空中无敌的对空技），通用 AI 的 `counter` 风格并把 `antiAir` 设为 1；
  - 进攻方用本计划给出的脚本 AI。
- **金样快照**：不允许改；不允许 `vitest -u`。
- **生效版本**：发布之前 `ACTIVE_BALANCE` 必须保持 `BAL_0`，`REACTION_DELAY` 必须保持 10。
- **报告**：写在 `docs/balance/p1d2-report.md`，中文，每个结论附命令和 `runs/` 路径。
- 提交时不要带上 `docs/project-memory/` 下的任何文件。

## Review Focus

1. **单风格口径算错**（又变成了逐个陪练挑风格）：同一个候选在 `best` 里对 3 个陪练的风格必须相同。测试在 Task 1。
2. **成本版旋钮碰到了最小帧数系数**：成本版只能改 `cost.*`。测试在 Task 2（遍历所有组的字段路径）。
3. **针对性调整让陪练对普通对手变弱**：P1b 的"通用 AI 会用 P1 积木"测试和 P1a 的"打赢站桩对手"测试必须仍然通过。测试在 Task 3（全量回归）。
4. **反应场景测的不是反应**（例如防守方在对手起跳前就乱出 2SP）：对空成功率必须随 D 变化，D = 14 时不能高于 D = 6。测试在 Task 4（小样本单调性检查，只比较两端）。
5. **执行方越过停止点**：见文首。Task 5 每个停止点都写成单独的步骤，附有明确的"停止"指令。

---

## 文件结构

```
packages/balance/src/probe.ts        mode: 'single' | 'per-pair'；averages、maxAverage
packages/balance/src/knobs.ts        COST_KNOB_FIELDS、scaleGroup(…, { costOnly })
packages/balance/src/calibrate.ts    costOnly 选项（默认 true）
packages/balance/src/reaction.ts     反应场景、reactionStudy
packages/balance/src/report.ts       单风格报告、反应研究报告
packages/balance/src/cli.ts          probe --mode、calibrate（只调成本）、reaction
packages/balance/test/probe.test.ts, knobs.test.ts, reaction.test.ts（追加或新建）
packages/ai-runtime/brains/generic.js 针对对手招式表的调整、动态贴近
packages/ai-runtime/test/generic.test.ts（追加）
docs/balance/p1d2-report.md
```

---

### Task 1: 探测的单风格口径

**Files:**
- Modify: `packages/balance/src/probe.ts`、`packages/balance/src/report.ts`
- Test: `packages/balance/test/probe.test.ts`（追加）

**Interfaces:**
- Produces:
  - `probe` 的参数新增 `mode?: 'single' | 'per-pair'`（缺省 `'single'`）。
  - `'single'`：每个候选只选一种风格（粗筛中对全部陪练合计得分率最高的；并列时按 `styles` 的顺序取第一个），`best` 里该候选对每个陪练的条目都是这一种风格；复核时也只用这一种风格。
  - `ProbeReport` 新增 `mode`、`averages: { candidate: string; style: string; games: number; average: number }[]`、`maxAverage: number`。
  - `dominant` 的含义不变：`best` 里胜率超过阈值的条目（单风格口径下，就是该风格对某个陪练超过 80%）。

- [ ] **Step 1: 写失败测试**

在 `packages/balance/test/probe.test.ts` 末尾追加：

```ts
describe('probe：单风格口径', () => {
  it('同一个候选对所有陪练用同一种风格；报告带平均胜率', async () => {
    const mk = (key: string, style: string) => ({ key, dir: '', brain: `generic:${style}`, inline: { fighter: makeTestFighter(key) } });
    const r = await probe({
      bal: BAL_0, sparring: [mk('spar-a', 'counter'), mk('spar-b', 'zoner')], styles: ['pressure', 'zoner'], startXs: [1500],
      screenRepeats: 1, confirmRepeats: 1, threshold: 0.8, confirmAbove: -1, randomCount: 1, seed: 5, workers: 0, archetypes: ['long-reach'],
    });
    expect(r.mode).toBe('single');
    for (const c of r.candidates) {
      const styles = new Set(r.best.filter(b => b.candidate === c.id).map(b => b.style));
      expect(styles.size, c.id).toBe(1);
      const a = r.averages.find(x => x.candidate === c.id)!;
      const rows = r.best.filter(b => b.candidate === c.id);
      expect(a.style).toBe(rows[0]!.style);
      expect(a.average).toBeCloseTo(rows.reduce((s, b) => s + b.score, 0) / rows.reduce((s, b) => s + b.games, 0), 10);
    }
    expect(r.maxAverage).toBe(Math.max(...r.averages.map(a => a.average)));
  }, 240_000);
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/balance/test/probe.test.ts -t 单风格`
Expected: FAIL（`r.mode` 为 `undefined`）。

- [ ] **Step 3: 实现**

`packages/balance/src/probe.ts`：

1. `ProbeReport` 增加字段：

```ts
  mode: 'single' | 'per-pair';
  averages: { candidate: string; style: string; games: number; average: number }[];
  maxAverage: number;
```

2. `probe` 的参数类型增加 `mode?: 'single' | 'per-pair';`。
3. 把"每个'候选 × 陪练'挑最强的风格"整段替换为：

```ts
  const mode = o.mode ?? 'single';
  const rowsFor = (c: Candidate, st: string): PairResult[] => o.sparring.map(sp => {
    const { games, score } = scoreFor(screen, `${c.id}@${st}`, sp.key);
    return { candidate: c.id, group: c.group, sparring: sp.key, style: st, games, score, winRate: games ? score / games : 0 };
  });
  const rate = (rs: PairResult[]) => rs.reduce((a, r) => a + r.score, 0) / Math.max(1, rs.reduce((a, r) => a + r.games, 0));
  const best: PairResult[] = [];
  for (const c of cands) {
    if (mode === 'per-pair') {
      for (const sp of o.sparring) {
        let pick: PairResult | null = null;
        for (const st of o.styles) {
          const r = rowsFor(c, st).find(x => x.sparring === sp.key)!;
          if (!pick || r.winRate > pick.winRate) pick = r;
        }
        best.push(pick!);
      }
    } else {
      // 参赛者只交一份 AI：挑对全部陪练合计得分率最高的一种风格（并列取 styles 里靠前的）
      let pick: PairResult[] | null = null;
      for (const st of o.styles) {
        const rs = rowsFor(c, st);
        if (!pick || rate(rs) > rate(pick)) pick = rs;
      }
      best.push(...pick!);
    }
  }
```

4. 复核部分不变（`toConfirm` 按 `best` 的条目，风格就是条目自己的风格）。
5. 在 `const all = …` 之后、`return` 之前加：

```ts
  const averages = cands.map(c => {
    const rs = best.filter(b => b.candidate === c.id);
    const games = rs.reduce((a, r) => a + r.games, 0);
    return { candidate: c.id, style: rs[0]!.style, games, average: games ? rs.reduce((a, r) => a + r.score, 0) / games : 0 };
  });
```

   （`per-pair` 模式下 `style` 取第一条，仅供参考。）

6. `return` 对象里加 `mode, averages, maxAverage: Math.max(0, ...averages.map(a => a.average))`。

`packages/balance/src/report.ts` 的 `probeMarkdown`：
- 标题改为 `` `### 探测结果（${r.balance}，${r.mode === 'single' ? '单风格' : '逐对挑风格'}口径，阈值 ${pct(r.threshold)}）` ``；
- 摘要行加上 `最高平均胜率 ${pct(r.maxAverage)}`；
- 表格之后追加一张"平均胜率最高的 10 个候选"表（列：候选、风格、场次、平均胜率）。

- [ ] **Step 4: 运行，确认通过；全量；提交**

Run: `pnpm vitest run packages/balance/test && pnpm typecheck`
Expected: PASS（原有的 `probe（小规模）` 测试仍通过：单陪练时两种口径等价）。

```bash
git add packages/balance
git commit -m "feat(balance): single-style probing (one AI per candidate against all sparring partners) with average win rates

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: 只调成本的旋钮组

**Files:**
- Modify: `packages/balance/src/knobs.ts`、`packages/balance/src/calibrate.ts`
- Test: `packages/balance/test/knobs.test.ts`（新建）、`packages/balance/test/calibrate.test.ts`（追加）

**Interfaces:**
- Produces:
  - `COST_KNOB_FIELDS: Record<KnobGroup, string[]>`——只含 `cost.*`：

    | 组 | 字段 |
    |---|---|
    | strikeDamage | `cost.dmgW` |
    | reach | `cost.lEffW` |
    | advantage | `cost.blockAdvW`、`cost.hitAdvW` |
    | projectile | `cost.projBase`、`cost.projSpeedW`、`cost.projLifeW` |
    | rush | `cost.rushW` |
    | invuln | `cost.invAll`、`cost.invAir` |
    | counter | `cost.counterWinW`、`cost.counterBase` |
    | grab | `cost.cgrabBase` |
    | teleport | `cost.tpBase`、`cost.tpOpp` |
    | buff | `cost.buffBase`、`cost.buffPctW` |
    | low | `cost.low` |

  - `scaleGroup(b, g, factor = 1.15, version = b.version, opts: { costOnly?: boolean } = {})`——`costOnly` 为真时用 `COST_KNOB_FIELDS`。
  - `calibrate` 的参数新增 `costOnly?: boolean`（缺省 **true**），传给 `scaleGroup`。

- [ ] **Step 1: 写失败测试**

`packages/balance/test/knobs.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { BAL_0 } from '@arena/spec';
import { COST_KNOB_FIELDS, KNOB_FIELDS, scaleGroup } from '../src/knobs';

describe('只调成本的旋钮组', () => {
  it('每一组都存在，并且只含 cost.* 字段', () => {
    expect(Object.keys(COST_KNOB_FIELDS).sort()).toEqual(Object.keys(KNOB_FIELDS).sort());
    for (const [g, fs] of Object.entries(COST_KNOB_FIELDS)) {
      expect(fs.length, g).toBeGreaterThan(0);
      for (const f of fs) expect(f, g).toMatch(/^cost\./);
    }
  });
  it('costOnly 时最小帧数系数一个都不变', () => {
    for (const g of Object.keys(COST_KNOB_FIELDS) as (keyof typeof COST_KNOB_FIELDS)[]) {
      const b = scaleGroup(BAL_0, g, 1.15, 'x', { costOnly: true });
      expect(b.frames, g).toEqual(BAL_0.frames);
      expect(b.tags, g).toEqual(BAL_0.tags);
      expect(b.limits, g).toEqual(BAL_0.limits);
      expect(b.cost, g).not.toEqual(BAL_0.cost);
    }
  });
});
```

在 `packages/balance/test/calibrate.test.ts` 末尾追加：

```ts
describe('calibrate 默认只调成本', () => {
  it('飞行道具支配时只改 cost.*，最小帧数系数不变', async () => {
    let n = 0;
    const r = await calibrate({
      start: BAL_0, version: 'bal-x', maxIter: 3,
      probe: async () => (n++ === 0 ? report([dom('projectile', 0.9)]) : report([])),
      invalid: () => [],
    });
    expect(r.passed).toBe(true);
    expect(r.params.tags).toEqual(BAL_0.tags);
    expect(r.params.limits).toEqual(BAL_0.limits);
    expect(r.params.cost.projBase).toBe(46);
  });
});
```

（原有的"第一轮发现飞行道具支配"测试断言了 `cost.projBase` 为 46，在只调成本时仍然成立；原有的"调整会让真实角色失效"测试用 `cost.projBase` 作触发条件，也仍然成立。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/balance/test/knobs.test.ts packages/balance/test/calibrate.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`packages/balance/src/knobs.ts`：
1. 在 `KNOB_FIELDS` 之后加入 `COST_KNOB_FIELDS`（按上表）。
2. `scaleGroup` 签名改为 `(b, g, factor = 1.15, version = b.version, opts: { costOnly?: boolean } = {})`，遍历的字段改为 `(opts.costOnly ? COST_KNOB_FIELDS : KNOB_FIELDS)[g]`。

`packages/balance/src/calibrate.ts`：
1. 参数类型加 `costOnly?: boolean;`
2. 调用改为 `scaleGroup(params, g, 1.15, o.version, { costOnly: o.costOnly ?? true })`。

- [ ] **Step 4: 运行，确认通过；提交**

Run: `pnpm vitest run packages/balance/test && pnpm typecheck`
Expected: PASS。

```bash
git add packages/balance
git commit -m "feat(balance): cost-only knob groups; calibration tunes cost weights by default so real fighters' frame tables stay valid

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: 陪练 AI 的针对性调整

**Files:**
- Modify: `packages/ai-runtime/brains/generic.js`
- Test: `packages/ai-runtime/test/generic.test.ts`（追加）

**Interfaces:**
- Produces（行为，全部由 `init` 时的对手招式表和对局中的观测决定，不新增旋钮）：
  - **射程被压制**（对手 5L/5H/2L 的最远射程比自己远 200 u 以上）：理想距离改为 `max(600, 自己最远射程 − 100)`，进攻欲望至少 0.6。
  - **动态贴近**：在"距离 > 自己最远射程 + 200"时 900 帧内挨打 2 次，接下来 600 帧按上一条处理，并且进攻欲望再 +0.3。
  - **对手有当身**：牵制概率减半，投的频率 +0.15。
  - **对手有指令投**（非超必杀，且没有被射程压制）：理想距离至少为"对手投技距离 + 200"。
  - **对手有全身无敌技**：对手处于倒地状态、或刚起身的 12 帧内，只立防，不出招。
  - 实现上把 `decide` 里的 `st` 换成调整后的 `s`。

- [ ] **Step 1: 写失败测试**

在 `packages/ai-runtime/test/generic.test.ts` 末尾追加（`BrainSandbox`、`gameInfo`、`EXTRA_MOVES` 已在上一轮导入；`base()` 是上一轮"接近与指令投节奏"测试里的观测构造函数，现在定义在那个 `describe` 内部（约第 85 行）——**先把它原样移到文件顶层**，两处测试共用）：

```ts
describe('陪练 AI 的针对性调整', () => {
  const LONG = makeTestFighter('long', {
    '5L': { def: { block: 'strike', attackParts: [{ from: 'foreArm_R', to: 'hand_R', radius: 100 }], damage: 40, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1 }, geo: { reach: 1500, y: 1250, r: 100, active: 3 } },
  });
  async function vs(opp: typeof A, style: keyof typeof GENERIC_STYLES = 'counter') {
    const s = await BrainSandbox.create(GENERIC, { seed: 9 });
    expect(s.init(gameInfo(A, opp, 0, 10), GENERIC_STYLES[style])).toEqual({ ok: true });
    return s;
  }
  const run = (s: Awaited<ReturnType<typeof vs>>, n: number, o: (k: number) => Record<string, unknown>) =>
    Array.from({ length: n }, (_, k) => s.decide(base({ frame: k, ...o(k) })).out);

  it('射程被压制时主动贴近（counter 风格原本在 1300 u 停住）', async () => {
    const s = await vs(LONG);
    const outs = run(s, 60, () => ({ distance: 1300 }));
    expect(outs.filter(o => o.dir === 6).length).toBeGreaterThan(30);
    s.dispose();
  });
  it('对手有当身时更常投', async () => {
    const withCtr = await vs(makeTestFighter('c', { '5SP': EXTRA_MOVES.counter }), 'pressure');
    const plain = await vs(makeTestFighter('p', { '5SP': null }), 'pressure');
    const g = (s: typeof withCtr) => run(s, 2000, () => ({ distance: 600 })).filter(o => o.buttons === 8).length; // 每帧投的概率 0.035 → 0.05，样本要够大
    expect(g(withCtr)).toBeGreaterThan(g(plain));
    withCtr.dispose(); plain.dispose();
  });
  it('对手有全身无敌技时，对手倒地期间只防不攻', async () => {
    const s = await vs(B, 'pressure'); // 测试角色的超必杀带全身无敌
    const down = { mode: 'knockdown', move: null, phase: null, phaseFrame: 5, air: false };
    const outs = run(s, 30, () => ({ distance: 800, opponent: { ...base().opponent as object, ...down } }));
    expect(outs.every(o => o.dir === 4 && o.buttons === 0)).toBe(true);
    s.dispose();
  });
  it('在够不着的距离连续挨打后进入贴近模式', async () => {
    const s = await vs(B);
    const hp = (k: number) => (k < 5 ? 1000 : k < 10 ? 900 : 800);
    run(s, 15, k => ({ distance: 1800, self: { ...base().self as object, hp: hp(k) } }));
    const outs = run(s, 60, k => ({ frame: 20 + k, distance: 1300, self: { ...base().self as object, hp: 800 } }));
    expect(outs.filter(o => o.dir === 6).length).toBeGreaterThan(30);
    s.dispose();
  });
});
```

（第一条：counter 风格的理想距离是 1300，原本在 1050–1550 之间会站住；被压制后理想距离变成 900，所以 1300 处会前进。最后一条里，`run` 的第二段用 `frame: 20 + k` 覆盖默认帧号，保证时间是往前走的。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/ai-runtime/test/generic.test.ts -t 针对性`
Expected: 4 条都 FAIL。

- [ ] **Step 3: 实现**

`packages/ai-runtime/brains/generic.js`：

1. 把 `let I = null;` 和 `export function init(info) { I = info; }` 替换为：

```js
let I = null;
/** 根据对手招式表算出的针对性信息（init 时算一次） */
let A = null;

const reachOf = moves => Math.max(0, ...['5L', '5H', '2L'].map(s => (moves[s] ? moves[s].reach : 0)));

export function init(info) {
  I = info;
  const om = Object.values(info.opponent.moves);
  const myReach = reachOf(info.self.moves);
  const opReach = reachOf(info.opponent.moves);
  A = {
    myReach,
    outranged: opReach > myReach + 200,
    opCounter: om.some(m => m.block === 'counter'),
    opGrab: om.find(m => m.block === 'command_grab' && m.slot !== 'super') || null,
    opReversal: om.some(m => m.invuln && m.invuln.kind === 'all'),
  };
}

/** 按对手招式表和对局情况调整策略（不改原对象） */
function adapt(st, mem, obs) {
  const s = Object.assign({}, st);
  const close = () => { s.range = Math.min(s.range, Math.max(600, A.myReach - 100)); s.aggression = Math.max(s.aggression, 0.6); };
  if (A.outranged) close();
  else if (A.opGrab) s.range = Math.max(s.range, A.opGrab.grabRange + 200);
  if (A.opCounter) s.throwRate = Math.min(1, s.throwRate + 0.15);
  if ((mem.approachUntil || 0) > obs.frame) { close(); s.aggression = Math.min(1, s.aggression + 0.3); }
  return s;
}
```

2. 在 `decide` 开头（`const moves = I.self.moves;` 之后）加入：

```js
  // 动态贴近：在自己够不着的距离上 900 帧内挨打 2 次，接下来 600 帧主动贴近
  if (mem.lastHp !== undefined && me.hp < mem.lastHp && dist > A.myReach + 200) {
    mem.farHits = (mem.farHits || []).filter(f => obs.frame - f < 900);
    mem.farHits.push(obs.frame);
    if (mem.farHits.length >= 2) mem.approachUntil = obs.frame + 600;
  }
  mem.lastHp = me.hp;
  // 对手倒地 / 刚起身：记下起身时刻
  if (mem.opDown && op.mode !== 'knockdown') mem.wokeAt = obs.frame;
  mem.opDown = op.mode === 'knockdown';
  const s = adapt(st, mem, obs);
```

3. 把 `decide` 里**其余所有** `st.` 改为 `s.`（`st.antiAir`、`st.block`、`st.throwRate`、`st.zoning`、`st.aggression`、`st.jump`、`st.range`）。
4. 在"对空"那一段之前加：

```js
  // 对手有全身无敌技：倒地期间和起身后 12 帧只立防（不压起身）
  if (A.opReversal && (op.mode === 'knockdown' || obs.frame - (mem.wokeAt ?? -999) < 12)) return out(mem, 4, []);
```

5. "地面牵制"那一行的概率改为 `rng.chance(s.aggression * 0.15 * (A.opCounter ? 0.5 : 1))`。

- [ ] **Step 4: 运行，确认通过；全量（陪练对普通对手不能变弱）**

Run: `pnpm vitest run packages/ai-runtime/test packages/harness/test && pnpm test && pnpm typecheck`
Expected: 全部 PASS。

特别注意两条旧测试：P1a 的"打不还手的对手：每种风格都能赢下比赛"，以及 P1b 的"通用 AI 会用 P1 积木"。测试角色的超必杀带全身无敌，所以"倒地只防"会对所有使用测试角色的对局生效。如果某条旧测试因此失败，先确认原因：
- 是"对手倒地后不进攻"导致超时判负，就把只防的条件收紧为"对手倒地的最后 15 帧（`op.phaseFrame` ≥ 对手倒地持续 − 15）或起身后 12 帧"，再跑；
- 不要删旧测试。

- [ ] **Step 5: 提交**

```bash
git add packages/ai-runtime
git commit -m "feat(ai-runtime): generic brain adapts to the opponent's move list — closes in when outranged, throws against counters, keeps out of grab range, respects invincible reversals, and approaches after being hit from out of reach

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 反应延迟研究（对空、确反）

**Files:**
- Create: `packages/balance/src/reaction.ts`
- Modify: `packages/balance/src/index.ts`、`packages/balance/src/report.ts`、`packages/balance/src/cli.ts`
- Test: `packages/balance/test/reaction.test.ts`

**Interfaces:**
- Consumes: `@arena/harness` 的 `runBrainMatch`、`FighterPack`；`@arena/ai-runtime` 的 `GENERIC_STYLES`、`mixSeed`；`@arena/ai-runtime/node` 的 `readGenericBrain`；`@arena/spec/testing` 的 `makeTestFighter`。
- Produces:
  - `JUMPER_BRAIN: string`——走到约 1600–2000 u，随机前跳，下落到 1100 u 以内出 j.H。
  - `WHIFFER_BRAIN: string`——停在"自己 5H 射程 + 150 u"处反复挥空 5H。
  - `interface ReactionRow { delay: number; antiAir: { attempts: number; success: number; rate: number }; punish: { attempts: number; success: number; rate: number }; errors: number }`
    - 对空：`attempts` = 进攻方 j.H 的出招次数；`success` = 防守方 2SP 的命中次数。
    - 确反：`attempts` = 进攻方 5H 的出招次数；`success` = 进攻方 `punished` 的条目数。
  - `reactionStudy(o: { delays: number[]; matches: number; seed: number; maxFrames?: number }): Promise<ReactionRow[]>`——每个 D、每个场景跑 `matches` 场；防守方是测试角色 + 通用 AI 的 `counter` 风格（`antiAir: 1`）；按战报统计。
  - `reactionMarkdown(rows: ReactionRow[]): string`
  - 命令行：`pnpm balance reaction [--delays 6,8,10,12,14] [--matches 40] [--seed 1] [--out runs/reaction]`

- [ ] **Step 1: 写失败测试**

`packages/balance/test/reaction.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { reactionStudy } from '../src/reaction';

describe('反应延迟研究（小样本）', () => {
  it('两个场景都有出招和统计；对空成功率不随延迟变大而升高', async () => {
    const rows = await reactionStudy({ delays: [4, 20], matches: 4, seed: 1, maxFrames: 3600 });
    expect(rows.map(r => r.delay)).toEqual([4, 20]);
    for (const r of rows) {
      expect(r.errors).toBe(0);
      expect(r.antiAir.attempts).toBeGreaterThan(0);
      expect(r.punish.attempts).toBeGreaterThan(0);
      expect(r.antiAir.rate).toBe(r.antiAir.success / r.antiAir.attempts);
    }
    expect(rows[1]!.antiAir.rate).toBeLessThanOrEqual(rows[0]!.antiAir.rate);
  }, 300_000);
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/balance/test/reaction.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

`packages/balance/src/reaction.ts`：

```ts
import { createHash } from 'node:crypto';
import { GENERIC_STYLES, mixSeed } from '@arena/ai-runtime';
import { readGenericBrain } from '@arena/ai-runtime/node';
import { runBrainMatch, type FighterPack, type MatchRecord } from '@arena/harness';
import { makeTestFighter } from '@arena/spec/testing';

/** 进攻方：走到中距离，随机前跳，下落时出 j.H */
export const JUMPER_BRAIN = `
export function decide(o, m, s, rng) {
  if (o.self.mode === 'air') {
    if (!m.a && o.self.vy <= 0 && o.distance < 1100) { m.a = 1; return { dir: 5, buttons: ['H'] }; }
    return { dir: 5 };
  }
  m.a = 0;
  if (o.distance > 2000) return { dir: 6 };
  if (o.distance < 1600) return { dir: 4 };
  return rng.chance(0.06) ? { dir: 9 } : { dir: 5 };
}`;

/** 进攻方：停在 5H 射程外 150 u 处反复挥空 5H */
export const WHIFFER_BRAIN = `
let I; export function init(i) { I = i; }
export function decide(o, m) {
  const want = I.self.moves['5H'].reach + 150;
  if (!['stand', 'crouch', 'walk_f', 'walk_b'].includes(o.self.mode)) return { dir: 5 };
  if (o.distance > want + 100) return { dir: 6 };
  if (o.distance < want - 100) return { dir: 4 };
  m.t = (m.t || 0) + 1;
  return m.t % 2 ? { dir: 5, buttons: ['H'] } : { dir: 5 };
}`;

export interface Rate { attempts: number; success: number; rate: number }
export interface ReactionRow { delay: number; antiAir: Rate; punish: Rate; errors: number }

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function pack(id: string, source: string, strategy: Record<string, number>, name: string): FighterPack {
  return { id, dir: '', fighter: makeTestFighter(id), manifest: null, packHash: 'test', brain: { name, source, hash: sha(source), strategy } };
}
const slotSum = (recs: MatchRecord[], side: 0 | 1, slot: string, field: 'uses' | 'hit') =>
  recs.flatMap(r => r.telemetry).reduce((a, t) => a + ((t.sides[side].slots as Record<string, { uses: number; hit: number }>)[slot]?.[field] ?? 0), 0);
const rate = (attempts: number, success: number): Rate => ({ attempts, success, rate: attempts ? success / attempts : 0 });

export async function reactionStudy(o: { delays: number[]; matches: number; seed: number; maxFrames?: number }): Promise<ReactionRow[]> {
  const G = readGenericBrain();
  const defender = pack('defender', G, { ...GENERIC_STYLES.counter, antiAir: 1 }, 'generic:counter+aa');
  const jumper = pack('jumper', JUMPER_BRAIN, {}, 'jumper');
  const whiffer = pack('whiffer', WHIFFER_BRAIN, {}, 'whiffer');
  const rows: ReactionRow[] = [];
  for (const delay of o.delays) {
    const aa: MatchRecord[] = [];
    const pu: MatchRecord[] = [];
    let errors = 0;
    for (let k = 0; k < o.matches; k++) {
      const seed = mixSeed(o.seed, k);
      for (const [att, list] of [[jumper, aa], [whiffer, pu]] as const) {
        try {
          list.push(await runBrainMatch({ p1: { pack: att }, p2: { pack: defender }, seed, delay, startX: 1800, maxFrames: o.maxFrames }));
        } catch { errors++; }
      }
    }
    const punished = pu.flatMap(r => r.telemetry).reduce((a, t) => a + t.sides[0].punished.length, 0);
    rows.push({
      delay,
      antiAir: rate(slotSum(aa, 0, 'j.H', 'uses'), slotSum(aa, 1, '2SP', 'hit')),
      punish: rate(slotSum(pu, 0, '5H', 'uses'), punished),
      errors: errors + [...aa, ...pu].filter(r => r.stats.some(s => s.timeouts || s.errors || s.invalid)).length,
    });
  }
  return rows;
}
```

`packages/balance/src/report.ts` 追加：

```ts
import type { ReactionRow } from './reaction';

export function reactionMarkdown(rows: ReactionRow[]): string {
  const lines = ['### 反应延迟研究（对空、确反）', '', '| D | 对空：起跳攻击 | 被对空 | 成功率 | 确反：挥空 | 被确反 | 成功率 | 出错 |', '|---|---|---|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| ${r.delay} | ${r.antiAir.attempts} | ${r.antiAir.success} | ${pct(r.antiAir.rate)} | ${r.punish.attempts} | ${r.punish.success} | ${pct(r.punish.rate)} | ${r.errors} |`);
  lines.push('', '说明：防守方为测试角色 + 通用 AI 的 counter 风格（对空概率 1）；D 越大，防守方看到对手动作越晚。D 的取值由用户根据这张表决定。');
  return lines.join('\n');
}
```

`packages/balance/src/cli.ts`：
1. import 加 `reactionStudy`（来自 `./reaction`）和 `reactionMarkdown`（来自 `./report`）；`parseArgs` 选项加 `matches: { type: 'string' }` 和 `mode: { type: 'string' }`。
2. `runProbe` 加参数 `mode: (values.mode as 'single' | 'per-pair' | undefined) ?? 'single'`。
3. `main` 里加：

```ts
  if (cmd === 'reaction') {
    const rows = await reactionStudy({ delays: (values.delays ?? '6,8,10,12,14').split(',').map(Number), matches: num(values.matches, 40), seed });
    save(values.out ?? 'runs/reaction', rows, reactionMarkdown(rows));
    return rows.some(r => r.errors) ? 1 : 0;
  }
```

4. 用法提示改为 `pnpm balance <probe | delay | calibrate | reaction> …`。

`packages/balance/src/index.ts` 追加 `export * from './reaction';`

- [ ] **Step 4: 运行，确认通过；提交**

Run: `pnpm vitest run packages/balance/test && pnpm typecheck`
Expected: PASS。

如果"对空成功率不随延迟变大而升高"失败（D = 20 反而更高），说明防守方并不是在"看到起跳"后才出 2SP，测的不是反应：
- 检查通用 AI 的对空条件是否只依赖 `op.air`；
- 检查进攻方是否在防守方的 2SP 射程内起跳。

不要放宽断言。

```bash
git add packages/balance
git commit -m "feat(balance): reaction-delay study measuring anti-air and whiff-punish success per D

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: 执行（含 STOP-1、STOP-2）

**Files:**
- Create: `docs/balance/p1d2-report.md`

报告骨架：

```markdown
# P1d-2 平衡重做报告（2026-11-xx）

## 1. 陪练 AI 针对性调整前后
## 2. bal-0 探测（单风格口径）
## 3. 只调成本的校准（如需要）
## 4. 反应延迟研究
## 5. 用户裁定
## 6. 发布与回归（Task 6 填写）
```

- [ ] **Step 1: 风格对比（记录）**

Run:

```bash
pnpm fight batch fighters/brass-ram --styles balanced,pressure,zoner,counter --repeats 8 --startX 1500,2500 --workers 10 --out runs/p1d2-styles-brass-ram
pnpm fight batch fighters/spar-pressure fighters/spar-zoner fighters/spar-counter --repeats 8 --startX 1500,2500 --workers 10 --out runs/p1d2-spar
```

把两张排名表写进报告第 1 节，与 `docs/balance/bal-1-report.md` 第 1 节和 P1b 的陪练三角对比。出错或超时 → **STOP-3**。

- [ ] **Step 2: bal-0 探测（单风格口径）**

Run: `pnpm balance probe --bal bal-0 --mode single --workers 10 --out runs/p1d2-probe-bal-0`

同时跑一次逐对口径作对比：

Run: `pnpm balance probe --bal bal-0 --mode per-pair --workers 10 --out runs/p1d2-probe-bal-0-perpair`

两份报告都贴进第 2 节，写明：
- 单风格口径下的支配组合数、最高胜率、最高平均胜率；
- 与上一轮逐对口径（`runs/probe-bal-0`：47 个）的对比。

出错 → **STOP-3**。

- [ ] **Step 3: 判断是否需要校准**

- 单风格口径下**支配组合为 0**：bal-0 已达标，跳过 Step 4，在第 3 节写"无需校准"，进入 Step 5。
- 支配组合 > 0：进入 Step 4。

- [ ] **Step 4: 只调成本的校准 ——【STOP-1】**

Run: `pnpm balance calibrate --from bal-0 --version bal-1 --max-iter 6 --workers 10 --out runs/p1d2-calibrate --write runs/p1d2-calibrate/bal-1.json`

（注意：参数文件写到 `runs/` 下，**不要**写进 `packages/spec/src/`。注册与发布在 Task 6 做。）

把 `runs/p1d2-calibrate/report.md` 贴进第 3 节。

- 结果为"没有支配性角色"：记下系数变化，继续 Step 5。
- **其他任何结果：⛔ 立即停止。** 告诉用户：校准没有达标，附上 `runs/p1d2-calibrate/report.md` 的结论和支配组合前 10 条，等用户决定。**不要**继续 Step 5 之后的任何步骤，**不要**注册或发布任何版本。

- [ ] **Step 5: 反应延迟研究 ——【STOP-2，必停】**

Run: `pnpm balance reaction --delays 6,8,10,12,14 --matches 40 --out runs/p1d2-reaction`

把表格贴进第 4 节。**⛔ 然后停止**，向用户汇报：
- 对空成功率和确反成功率随 D 的变化；
- 是否单调，以及哪一段变化最明显；
- 如果做了 Step 4，校准的结论。

请用户回复：
1. **D 取多少**（可以是 6–14 之外的值）；
2. （如果做了 Step 4）是否发布校准得到的参数为 `bal-1`。

等用户回复后，把回复原文记进第 5 节，再执行 Task 6。

- [ ] **Step 6: 提交报告（停止前）**

```bash
git add docs/balance/p1d2-report.md
git commit -m "docs(balance): P1d-2 measurements — sparring AI, single-style probe, cost-only calibration and reaction-delay curves (awaiting decisions)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: 按用户裁定发布与回归（STOP-2 之后才能执行）

**Files:**
- Modify（视裁定而定）：`packages/ai-runtime/src/observe.ts`、`packages/spec/src/balance.ts`、`packages/spec/src/balances/bal-1.json`、`packages/spec/test/balance-params.test.ts`、`docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`、`docs/balance/p1d2-report.md`、`packages/harness/README.md`

- [ ] **Step 1: 设定 D**

把 `REACTION_DELAY` 改为用户给的值，注释写明"由用户依据 `docs/balance/p1d2-report.md` 第 4 节决定"。若不是 10，把测试里写死的 10 改为 `REACTION_DELAY`（P1d 已改过的不用重复改），运行 `pnpm test`。

- [ ] **Step 2: 发布 bal-1（仅当用户同意，且 Step 4 的结论是"没有支配性角色"）**

1. `mkdir -p packages/spec/src/balances && cp runs/p1d2-calibrate/bal-1.json packages/spec/src/balances/bal-1.json`；
2. `balance.ts`：`import BAL_1_JSON from './balances/bal-1.json'`，`export const BAL_1 = BAL_1_JSON as BalanceParams`，注册进 `BALANCES`，`ACTIVE_BALANCE = BAL_1`；
3. `balance-params.test.ts` 的注册表断言相应更新；
4. `pnpm arena:prepare -- --rebuild`，5 个角色都要 `✓`，把新预算记进报告；
5. `pnpm balance probe --bal bal-1 --mode single --workers 10 --out runs/p1d2-probe-bal-1`：**支配组合必须为 0**，否则回到 **STOP-1**（撤销本步的改动）。

如果用户决定不发布，或者 Step 3 判定无需校准：保持 `ACTIVE_BALANCE = BAL_0`，在报告里写明"bal-0 在单风格口径下达标"或用户的决定。

- [ ] **Step 3: 千局回归**

Run: `pnpm fight batch fighters/paper-crane fighters/brass-ram fighters/spar-pressure fighters/spar-zoner fighters/spar-counter --repeats 25 --startX 1500,2500 --workers 10 --seed 1 --out runs/p1d2-1k`
Expected: 1000 场，出错、超时、异常、非法输出都为 0（否则 **STOP-3**）。

Run: `pnpm fight verify runs/p1d2-1k/matches/500.json`
Expected: `✓ 回放一致`。

- [ ] **Step 4: 全量回归**

Run: `pnpm test && pnpm typecheck && pnpm test:blender && pnpm --filter @arena/app build`
Expected: 全部通过；`git diff --stat packages/sim/test/__snapshots__` 为空。

- [ ] **Step 5: 文档**

- spec §5.2、§11 开放问题 1 和 2：按实际结果更新（生效平衡版本、D 的值，并引用 `docs/balance/p1d2-report.md`）；
- `packages/harness/README.md` 的"平衡（P1d）"一节同步；
- 报告第 6 节：发布内容、千局排名表、回归结果、遗留问题（飞行道具几乎无法跳过的规则事实、探测只覆盖通用 AI）。

- [ ] **Step 6: 提交**

```bash
git add packages docs
git commit -m "feat(spec,ai-runtime): P1d-2 decisions applied — reaction delay D and balance version per user ruling; 1000-match regression

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Run: `git status --short`
Expected: 只剩 `docs/project-memory/` 的改动。
