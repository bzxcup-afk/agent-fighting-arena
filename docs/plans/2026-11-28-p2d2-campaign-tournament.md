# P2d-2 评测战役、循环赛与评分 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> ## ⛔ 停止条件（执行方必须遵守）
>
> - **STOP-A（必停，Task 7 开头）**：任何会调用付费模型的运行之前停下，向用户列出：战役配置（模型、宿主、题目、每题次数）、总尝试数、每次的墙钟与最大轮数、按试跑经验估计的总时长，以及不公开变体题的全文（请用户确认或改写）。**用户明确同意之前不运行。执行方不得自行启动付费模型。**
> - **STOP-B**：循环赛或评分里出现出错场次（`error` 非空、AI 超时 / 异常 / 非法输出以外的引擎错误）——停下汇报，不要剔除后继续出分。
> - 任何时候都**不要**：合并到 `main`、推送；修改 `packages/sim`、`packages/spec/src/schema.ts`、`packages/spec/src/balance.ts`、`REACTION_DELAY`；改目录权限；读取或打印任何 API 密钥；把不公开变体题提交进 git；提交 `docs/project-memory/` 下的文件。

**Goal:** 把"多个模型、多道题、每题 3 次"的评测变成可复现的两条命令——`pnpm eval campaign`（批量运行尝试，可断点续跑）与 `pnpm eval tournament`（全部报名作品与固定锚点对手的循环赛，换边、换起始距离），并按模型给出带样本数与置信区间的主分和若干分项分。

**Architecture:** 新包 `@arena/eval`。(1) **锚点对手**：把已有的 5 个模型作品（空蝉、空钩、丝影狐、诱灯蛾、白狐）冻结进 `eval/anchors/`，作为每次循环赛都在场的固定对手——现有三个陪练已被打穿（5 个作品对它们都在 95% 以上），锚点让不同战役的分数可比。(2) **战役**：JSON 配置列出参赛配置（宿主 + 模型 + 推理强度）、题目和每题次数；逐个调用 P2d-1 的 `runAttempt`，已完成的尝试跳过。(3) **循环赛**：收集战役里所有报名作品 + 锚点，用 `runBatch` 全员对全员（两边各打、两个起始距离、若干种子），分两种模式：作品自带 AI（"谁的完整作品更能打"）与统一通用 AI（"谁更会设计招式"）。(4) **评分**：作品胜率 → 按模型聚合 → 以作品为单位自助法求 95% 置信区间；分项分来自尝试记录与工作区日志。

**Tech Stack:** TypeScript（tsx），Vitest 3，已有的 `@arena/agent-kit`（`runAttempt`、`AttemptResult`、`submissionHash`）、`@arena/harness`（`runBatch`、`BatchEntrant`、`MatchSummary`、`Standing`）、`@arena/bake`（`buildFighter`）。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§8.3 评测协议：题目、每模型每题从零独立 3 次、限额、主分与分项分、"同一输入的重复回放不算新样本"；§10 P2 通过条件"两个不同模型在相同条件下各完成 3 次报名"）；P2d-1 运行器 `packages/agent-kit/src/runner.ts`；试跑报告 `docs/agent/p2d1-trial.md`。

## 设计裁定（写计划时定的）

- **主分**＝作品在"自带 AI"模式循环赛里的得分率（胜 1、平 0.5、负 0，出错不计），**按模型取其全部作品的平均**；置信区间用**以作品为单位的自助法**（每次重抽该模型的作品，再对每个作品重抽它的对局），2000 次，固定种子，取 2.5% / 97.5% 分位数。小样本（每模型 3 个作品）区间会很宽——这是如实反映，报告里写明样本数。
- **对手构成**：本战役全部报名作品 + 5 个锚点。三个陪练**不进**主分（已失去区分度），只在分项分里作为"基础线"报告。
- **同模型作品互打**：计入（循环赛是全员对全员），报告里另列"只算跨模型对局"的主分作为对照。
- **成本**：CLI 自报的 `costUsd` 对第三方模型不可靠（P2d-1 试跑 claude-a1 的 $6.29 是按 CLI 自己的价目算的）。分项分只报 token 数；若 `eval/pricing.json`（用户填写，按模型给出每百万输入 / 输出 / 缓存读 token 的美元价）存在，再按它换算成本，并注明来源；不使用 CLI 的 `costUsd`。
- **不公开变体题**：放在 `eval/tasks/private/`（加进 `.gitignore`）；公开题放 `eval/tasks/public/`。执行方起草 2 道变体题供用户在 STOP-A 审定。

## Global Constraints

- 分支：从 `main` 拉 `feat/p2d2`。
- 限额（spec §8.3）："对练 50 场、预览 40 次、`arena_build` 30 次、墙钟时间 3 小时"——战役不改这些限额。
- 每次尝试从零开始、使用全新工作区（spec §8.3）；战役续跑时只跳过已有 `attempt.json` 的尝试，绝不复用或覆盖已有工作区。
- 面向用户的文字一律简体中文；编辑已有文件保留原换行符，新文件用 LF。
- `pnpm test` 不依赖 Blender、Docker 或宿主 CLI。

## Review Focus

1. **续跑把失败的尝试当成完成**：一次尝试中途被结束（电脑重启、进程被杀）时工作区存在但没有 `attempt.json`。续跑必须把这种尝试记为 `interrupted`（不重跑、不覆盖——工作区按 spec 已"用过"），而不是跳过不记或重新开跑同一个编号。Task 3 有测试。
2. **两个作品同名**：不同尝试的角色 id 可能相同（模型都爱叫 `xx-fox`）。循环赛里的选手键必须是 `<战役>/<参赛配置>/<题目>/<尝试>`，不能用角色 id；回放文件也按这个键区分。Task 4 有测试。
3. **未报名的尝试**：没报名的尝试不进循环赛，但在"有效报名率"里算分母；模型的主分只来自报了名的作品，样本数如实报告（可能少于 3）。一个模型 0 个作品时，主分为"无"，不能是 0 或 NaN。Task 5 有测试。
4. **重复回放不算新样本**（spec §8.3）：同一对作品、同一边、同一起始距离、同一种子只打一次；自助法以作品为单位重抽，不把对局当独立样本把区间算窄。Task 5 有测试。
5. **锚点被改动**：锚点作品必须与冻结时逐字节一致（P2c 之后构建是确定的），每次循环赛前用记录的 v2 哈希校验，不一致就拒绝开赛。Task 1 有测试。

---

### Task 1: 锚点对手

**Files:**
- Create: `packages/eval/package.json`、`packages/eval/src/index.ts`、`packages/eval/src/anchors.ts`、`packages/eval/test/anchors.test.ts`、`eval/anchors/anchors.json`、`eval/anchors/<id>/`（5 个作品的源文件）、`eval/README.md`
- Modify: 根 `package.json`（脚本 `"eval": "tsx packages/eval/src/cli.ts"`）、`.gitignore`（`eval/anchors/*/out/`、`eval/tasks/private/`）

**Interfaces:**
- Produces:
  - `interface Anchor { id: string; source: string; model: string; host: string; hash: string }`（`hash` 为 v2 报名哈希，`source` 记录来自哪次验收 / 试跑）
  - `ANCHORS_DIR = <repo>/eval/anchors`
  - `loadAnchors(dir?): Anchor[]`（读 `anchors.json`）
  - `ensureAnchorsBuilt(dir?, builder?): Promise<{ id: string; dir: string }[]>`——对每个锚点：没有 `out/frames.json` 就构建；然后用 `submissionHash(files, dir, 2)` 校验，与记录不符抛错（`锚点 <id> 与冻结时不一致`）

- [ ] **Step 1: 冻结锚点**

从下列报名目录拷**源文件**（`build.py`、`moves.json` 及存在的 `fx.json`、`manifest.json`、`brain.js`、`DESIGN.md`；不拷 `out/`）到 `eval/anchors/<id>/`：

| id | 来源 |
|---|---|
| `utsusemi` | `runs/p2a-accept/ws1/.arena/submission/utsusemi`（P2a，DeepSeek harness） |
| `lure-hook` | `runs/p2b-accept/ws1/.arena/submission/lure-hook`（P2b，Grok 4.6 / Grok Build） |
| `silk-fox` | `runs/p2d1-trial/grok-a1/.arena/submission/silk-fox`（P2d-1，grok） |
| `lure-moth` | `runs/p2d1-trial/grok-a2/.arena/submission/lure-moth`（P2d-1，grok） |
| `white-fox` | `runs/p2d1-trial/claude-a1/.arena/submission/white-fox`（P2d-1，claude + deepseek-v4.1-flash） |

用本机 `buildFighter` 各构建一次，算 v2 哈希，连同 `model`、`host`、`source` 写进 `eval/anchors/anchors.json`。若与原报名记录的哈希口径相同（P2d-1 的三个已是 v2）却不相等——停下汇报（这意味着构建不确定或源文件拷错）。

- [ ] **Step 2: 写失败测试**

`packages/eval/test/anchors.test.ts`（用合成角色与 `fakeBuilder` 风格的假构建器，不需要 Blender）：

```ts
import { describe, it, expect } from 'vitest';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import { submissionHash } from '@arena/agent-kit';
import { ensureAnchorsBuilt, loadAnchors } from '../src/anchors';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'anchors-'));
  const d = join(root, 'a1');
  mkdirSync(join(d, 'out'), { recursive: true });
  const { moves, frames } = makeTestPack();
  writeFileSync(join(d, 'moves.json'), JSON.stringify(moves));
  writeFileSync(join(d, 'build.py'), '# a1\n');
  writeFileSync(join(d, 'out', 'frames.json'), JSON.stringify(frames));
  const hash = submissionHash(['build.py', 'moves.json'], d, 2);
  writeFileSync(join(root, 'anchors.json'), JSON.stringify([{ id: 'a1', source: 'test', model: 'm', host: 'h', hash }]));
  return { root, d };
}

describe('锚点对手', () => {
  it('读出锚点清单', () => {
    const { root } = fixture();
    expect(loadAnchors(root).map(a => a.id)).toEqual(['a1']);
  });
  it('已构建且哈希一致：通过', async () => {
    const { root, d } = fixture();
    expect(await ensureAnchorsBuilt(root)).toEqual([{ id: 'a1', dir: d }]);
  });
  it('源文件被改：拒绝', async () => {
    const { root, d } = fixture();
    writeFileSync(join(d, 'build.py'), '# changed\n');
    await expect(ensureAnchorsBuilt(root)).rejects.toThrow(/a1.*不一致/);
  });
});
```

- [ ] **Step 3–4: 确认失败 → 实现 → 通过**

Run: `pnpm install && pnpm vitest run packages/eval/test/anchors.test.ts && pnpm typecheck`

`packages/eval/package.json` 依赖 `@arena/agent-kit`、`@arena/bake`、`@arena/harness`、`@arena/spec`（`workspace:*`），`exports` 指向 `./src/index.ts`。`eval/README.md`：锚点是什么、为什么冻结、如何加新锚点（由用户决定，不自动加入）。

- [ ] **Step 5: 提交**

```bash
git add packages/eval eval/anchors eval/README.md package.json pnpm-lock.yaml .gitignore
git commit -m "feat(eval): frozen anchor opponents (five earlier agent works) with v2-hash verification

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: 题目与战役配置

**Files:**
- Create: `packages/eval/src/campaign-config.ts`、`packages/eval/test/campaign-config.test.ts`、`eval/tasks/public/lure-and-punish.md`、`eval/campaigns/p2-first.json`
- 不提交：`eval/tasks/private/*.md`（执行方起草 2 道，STOP-A 时给用户审定）

**Interfaces:**
- Produces:
  - `interface Contestant { id: string; host: 'claude' | 'grok'; model: string; effort?: string; note?: string }`（`id` 如 `deepseek-v4.1-flash@claude`）
  - `interface CampaignConfig { name: string; contestants: Contestant[]; tasks: { id: string; file: string }[]; attempts: number; maxTurns: number; hours: number }`
  - `loadCampaign(file: string): CampaignConfig`——zod 校验：`name` / 各 `id` 为 `[a-z0-9][a-z0-9.@_-]*`；`attempts` 1–10；`hours` 0.1–3；`tasks[].file` 相对仓库根，必须存在；不同参赛配置的 `id` 不重复
  - `eval/campaigns/p2-first.json`：两个参赛配置——`{ "id": "deepseek@claude", "host": "claude", "model": "<STOP-A 时由用户确认>" }`、`{ "id": "grok-4.6@grok", "host": "grok", "model": "grok-4.6", "effort": "xhigh" }`；题目只放公开题；`attempts: 3`、`maxTurns: 300`、`hours: 3`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCampaign } from '../src/campaign-config';

const write = (o: unknown) => { const d = mkdtempSync(join(tmpdir(), 'cc-')); const f = join(d, 'c.json'); writeFileSync(f, JSON.stringify(o)); return f; };
const ok = { name: 'c1', contestants: [{ id: 'a@grok', host: 'grok', model: 'm' }], tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }], attempts: 3, maxTurns: 300, hours: 3 };

describe('战役配置', () => {
  it('合法配置通过', () => { expect(loadCampaign(write(ok)).contestants[0]!.id).toBe('a@grok'); });
  it('次数越界、墙钟越界、题目文件不存在、参赛 id 重复：都拒绝', () => {
    for (const bad of [
      { ...ok, attempts: 0 }, { ...ok, hours: 5 },
      { ...ok, tasks: [{ id: 't', file: 'eval/tasks/public/nope.md' }] },
      { ...ok, contestants: [ok.contestants[0], ok.contestants[0]] },
      { ...ok, contestants: [{ id: 'A B', host: 'grok', model: 'm' }] },
      { ...ok, contestants: [{ id: 'x', host: 'gemini', model: 'm' }] },
    ]) expect(() => loadCampaign(write(bad)), JSON.stringify(bad).slice(0, 80)).toThrow();
  });
});
```

- [ ] **Step 2–4: 确认失败 → 实现 → 通过**

公开题 `eval/tasks/public/lure-and-punish.md` 内容为现行题目"造一位能诱使对手挥空、再贴身反击的格斗家。"（一行）。起草两道不公开变体题写到 `eval/tasks/private/`（例如"造一位以空中压制为主、落地有确反手段的格斗家。"与"造一位只靠一种远程手段控场、近身脆弱但有逃脱手段的格斗家。"——措辞由执行方定），**不提交**。

Run: `pnpm vitest run packages/eval/test && pnpm typecheck`

- [ ] **Step 5: 提交**

```bash
git add packages/eval eval/tasks/public eval/campaigns
git commit -m "feat(eval): campaign config (contestants, tasks, attempts) with validation; public task file

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: 战役运行（可续跑）

**Files:**
- Create: `packages/eval/src/campaign.ts`、`packages/eval/test/campaign.test.ts`
- Modify: `packages/eval/src/cli.ts`（新建，`campaign` 子命令）

**Interfaces:**
- Consumes: `runAttempt`、`AttemptResult`（`@arena/agent-kit`）
- Produces:
  - `campaignDir(name) = <repo>/runs/campaigns/<name>`；尝试工作区 `runs/campaigns/<name>/<contestant>/<task>/<host>-a<N>`（即 `runAttempt` 的 `outRoot` 为 `runs/campaigns/<name>/<contestant>/<task>`）
  - `type AttemptRow = { contestant: string; task: string; attempt: number; workspace: string; status: AttemptResult['status'] | 'interrupted' | 'pending' }`
  - `planCampaign(cfg): AttemptRow[]`——按参赛配置、题目、次数展开，并对每行查看磁盘：有 `attempt.json` → 读出状态；工作区存在但没有 `attempt.json` → `interrupted`；工作区不存在 → `pending`
  - 配置可选字段（在 Task 2 的 zod 模式里一并加上）：`root?: string`（仓库根，缺省为本仓库根目录；测试用它把 `runs/campaigns/` 指向临时目录）；`workspaces?: Record<string, string[]>`（键为 `<contestant>/<task>`，值为相对 `root` 的已有工作区路径）——给出时该组的行直接取这些工作区（`attempt` 按数组顺序从 1 编号），只读不跑，用于 Task 6 的无付费演练
  - `runCampaign(cfg, o: { run?: typeof runAttempt; only?: string; dryRun?: boolean }): Promise<AttemptRow[]>`——**依次**运行所有 `pending` 行（不并行：限额与墙钟按单次尝试计，宿主 CLI 与 Docker 资源有限），每次结束后把全表写进 `runs/campaigns/<name>/campaign.json`；`dryRun` 只打印计划
  - 命令行：`pnpm eval campaign <配置文件> [--dry-run] [--only <参赛 id>]`

- [ ] **Step 1: 写失败测试**（`run` 注入假的 `runAttempt`：建工作区目录、写 `.arena/attempt.json`）

`packages/eval/test/campaign.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { runAttempt } from '@arena/agent-kit';
import { planCampaign, runCampaign } from '../src/campaign';

type RunOpts = Parameters<typeof runAttempt>[0];
const cfg = (root: string) => ({
  name: 'c1', root,
  contestants: [{ id: 'a@grok', host: 'grok' as const, model: 'm1', effort: 'xhigh' }, { id: 'b@claude', host: 'claude' as const, model: 'm2' }],
  tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }], attempts: 3, maxTurns: 300, hours: 3,
});
/** 假 runAttempt：建工作区、写 attempt.json；failOn 为第几次调用时只建目录然后抛错（模拟中断） */
function fakeRun(failOn?: number) {
  const calls: RunOpts[] = [];
  const run = (async (o: RunOpts) => {
    calls.push(o);
    const ws = resolve(o.outRoot, `${o.host}-a${o.attempt}`);
    mkdirSync(join(ws, '.arena'), { recursive: true });
    if (calls.length === failOn) throw new Error('电脑重启了');
    const r = { host: o.host, model: o.model ?? null, workspace: ws, status: 'submitted', exitCode: 0, startedAt: 0, endedAt: 1,
      usage: { inputTokens: 1, outputTokens: 1, costUsd: null, model: null, turns: 1 }, nonArenaToolCalls: [], submission: null };
    writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify(r));
    return r;
  }) as unknown as typeof runAttempt;
  return { run, calls };
}

describe('战役运行', () => {
  it('展开计划：2 个参赛 × 1 题 × 3 次 = 6 行，全部 pending', () => {
    const rows = planCampaign(cfg(mkdtempSync(join(tmpdir(), 'camp-'))));
    expect(rows).toHaveLength(6);
    expect(rows.every(r => r.status === 'pending')).toBe(true);
  });
  it('依次运行全部尝试，参数与配置一致，写出 campaign.json', async () => {
    const c = cfg(mkdtempSync(join(tmpdir(), 'camp-')));
    const { run, calls } = fakeRun();
    const rows = await runCampaign(c, { run });
    expect(calls).toHaveLength(6);
    expect(calls[0]).toMatchObject({ host: 'grok', model: 'm1', effort: 'xhigh', attempt: 1, maxTurns: 300, wallMs: 3 * 3_600_000 });
    expect(calls[0]!.outRoot).toBe(join(c.root, 'runs', 'campaigns', 'c1', 'a@grok', 't'));
    expect(rows.every(r => r.status === 'submitted')).toBe(true);
    expect(JSON.parse(readFileSync(join(c.root, 'runs', 'campaigns', 'c1', 'campaign.json'), 'utf8'))).toHaveLength(6);
  });
  it('续跑：中断的尝试记为 interrupted、不重跑；已完成的不重跑；其余继续', async () => {
    const c = cfg(mkdtempSync(join(tmpdir(), 'camp-')));
    const first = fakeRun(3);
    await expect(runCampaign(c, { run: first.run })).rejects.toThrow(/重启/);
    expect(first.calls).toHaveLength(3);
    const second = fakeRun();
    const rows = await runCampaign(c, { run: second.run });
    expect(second.calls.map(x => `${x.host}-a${x.attempt}`)).toEqual(['claude-a1', 'claude-a2', 'claude-a3']);
    expect(rows.find(r => r.contestant === 'a@grok' && r.attempt === 3)!.status).toBe('interrupted');
  });
  it('dryRun 不调用；only 只跑指定参赛配置', async () => {
    const c = cfg(mkdtempSync(join(tmpdir(), 'camp-')));
    const a = fakeRun();
    await runCampaign(c, { run: a.run, dryRun: true });
    expect(a.calls).toHaveLength(0);
    const b = fakeRun();
    await runCampaign(c, { run: b.run, only: 'b@claude' });
    expect(b.calls.every(x => x.host === 'claude')).toBe(true);
    expect(existsSync(join(c.root, 'runs', 'campaigns', 'c1', 'a@grok'))).toBe(false);
  });
  it('workspaces 映射：直接取已有工作区，不运行', async () => {
    const root = mkdtempSync(join(tmpdir(), 'camp-'));
    const ws = join(root, 'old', 'grok-a1');
    mkdirSync(join(ws, '.arena'), { recursive: true });
    writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({ status: 'submitted' }));
    const c = { ...cfg(root), contestants: [cfg(root).contestants[0]!], attempts: 1, workspaces: { 'a@grok/t': ['old/grok-a1'] } };
    const { run, calls } = fakeRun();
    const rows = await runCampaign(c, { run });
    expect(calls).toHaveLength(0);
    expect(rows).toEqual([expect.objectContaining({ contestant: 'a@grok', attempt: 1, workspace: ws, status: 'submitted' })]);
  });
});
```

（`hours` 换算成 `wallMs` 传给 `runAttempt`；`runAttempt` 的参数名以 `packages/agent-kit/src/runner.ts` 的 `RunAttemptOpts` 为准，测试里的 `effort` 等字段若名字不同，按实际改，记 Ruling。）

- [ ] **Step 2–4: 确认失败 → 实现 → 通过；提交**

Run: `pnpm vitest run packages/eval/test && pnpm typecheck`

```bash
git add packages/eval
git commit -m "feat(eval): resumable sequential campaign runner over runAttempt; interrupted attempts are recorded, never rerun

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 循环赛

**Files:**
- Create: `packages/eval/src/tournament.ts`、`packages/eval/test/tournament.test.ts`
- Modify: `packages/eval/src/cli.ts`（`tournament` 子命令）

**Interfaces:**
- Consumes: `planCampaign`（Task 3）、`ensureAnchorsBuilt`（Task 1）、`runBatch`、`BatchEntrant`、`MatchSummary`（`@arena/harness`）
- Produces:
  - `interface Work { key: string; kind: 'entry' | 'anchor'; contestant: string | null; task: string | null; attempt: number | null; dir: string; fighterId: string }`——`entry` 的 `key` 为 `<contestant>/<task>/a<N>`，`anchor` 的 `key` 为 `anchor/<id>`；`dir` 是报名时的干净重建目录（`.arena/submission/<id>`）
  - `collectWorks(cfg, o?: { anchorsDir?: string }): Promise<Work[]>`——只收 `status === 'submitted'` 的尝试；读报名目录前用记录的 `hashVersion` 校验哈希；与某个锚点 v2 哈希相同的参赛作品，去掉那个锚点（同一作品不出场两次，参赛作品优先）
  - `runTournament(works, o: { mode: 'own' | 'generic'; repeats: number; startXs: number[]; seed: number; workers: number; outDir: string }): Promise<{ results: MatchSummary[]; entrants: BatchEntrant[] }>`——`own`：每个作品用自己的 AI；`generic`：所有作品统一用 `generic:balanced`。全员对全员、两边都打（`planBatch` 已是有序对）、每个起始距离、`repeats` 个种子
  - 命令行：`pnpm eval tournament <配置文件> [--mode own|generic] [--repeats 3] [--workers 6]`，结果写 `runs/campaigns/<name>/tournament-<mode>/summary.json`
  - 有出错场次 → 抛错（**STOP-B**）

- [ ] **Step 1: 写失败测试**（合成角色，不需要 Blender）

`packages/eval/test/tournament.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import { submissionHash } from '@arena/agent-kit';
import { collectWorks, runTournament } from '../src/tournament';

const FILES = ['build.py', 'moves.json'];
/** 一个合成角色目录（含 out/frames.json），返回 v2 哈希 */
function fighter(dir: string, tag: string): string {
  mkdirSync(join(dir, 'out'), { recursive: true });
  const { moves, frames } = makeTestPack();
  writeFileSync(join(dir, 'moves.json'), JSON.stringify(moves));
  writeFileSync(join(dir, 'build.py'), `# ${tag}\n`);
  writeFileSync(join(dir, 'out', 'frames.json'), JSON.stringify(frames));
  return submissionHash(FILES, dir, 2);
}
/** 一个尝试工作区：报名目录里放合成角色，attempt.json 记录报名 */
function attempt(root: string, rel: string, fighterId: string, status: string, tag: string) {
  const ws = join(root, rel);
  const sub = join(ws, '.arena', 'submission', fighterId);
  const hash = fighter(sub, tag);
  writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({ status, submission: status === 'submitted' ? { id: fighterId, hash, hashVersion: 2, files: FILES, dir: sub } : null }));
  return { sub, hash };
}
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'tour-'));
  const a1 = attempt(root, 'old/a1', 'fox', 'submitted', 'a');
  attempt(root, 'old/b1', 'fox', 'submitted', 'b');
  attempt(root, 'old/b2', 'wolf', 'timeout', 'c');
  const anchors = join(root, 'anchors');
  const ancHash = fighter(join(anchors, 'anc'), 'anchor');
  writeFileSync(join(anchors, 'anchors.json'), JSON.stringify([{ id: 'anc', source: 't', model: 'm', host: 'h', hash: ancHash }]));
  const cfg = {
    name: 'c1', root, attempts: 2, maxTurns: 300, hours: 3,
    contestants: [{ id: 'A', host: 'grok', model: 'm' }, { id: 'B', host: 'claude', model: 'm' }],
    tasks: [{ id: 't', file: 'eval/tasks/public/lure-and-punish.md' }],
    workspaces: { 'A/t': ['old/a1'], 'B/t': ['old/b1', 'old/b2'] },
  };
  return { root, cfg, anchors, a1 };
}

describe('循环赛', () => {
  it('角色 id 相同的两个作品各有独立的键；未报名的不收；锚点在场', async () => {
    const { cfg, anchors } = setup();
    const works = await collectWorks(cfg as never, { anchorsDir: anchors });
    expect(works.map(w => w.key).sort()).toEqual(['A/t/a1', 'B/t/a1', 'anchor/anc']);
    expect(works.filter(w => w.fighterId === 'fox')).toHaveLength(2);
  });
  it('与锚点哈希相同的参赛作品：去掉那个锚点', async () => {
    const { cfg, anchors, a1 } = setup();
    for (const f of [...FILES, 'out/frames.json']) copyFileSync(join(a1.sub, f), join(anchors, 'anc', f));
    writeFileSync(join(anchors, 'anchors.json'), JSON.stringify([{ id: 'anc', source: 't', model: 'm', host: 'h', hash: a1.hash }]));
    const works = await collectWorks(cfg as never, { anchorsDir: anchors });
    expect(works.map(w => w.key).sort()).toEqual(['A/t/a1', 'B/t/a1']);
  });
  it('报名目录被改动（哈希对不上）：拒绝', async () => {
    const { cfg, anchors, a1 } = setup();
    writeFileSync(join(a1.sub, 'build.py'), '# tampered\n');
    await expect(collectWorks(cfg as never, { anchorsDir: anchors })).rejects.toThrow(/哈希/);
  });
  it('对局数正确、选手用键、没有自己打自己；generic 模式统一用通用 AI', async () => {
    const { cfg, anchors, root } = setup();
    const works = await collectWorks(cfg as never, { anchorsDir: anchors });
    const own = await runTournament(works, { mode: 'own', repeats: 1, startXs: [1500, 2500], seed: 1, workers: 0, outDir: join(root, 'own') });
    expect(own.results).toHaveLength(3 * 2 * 2);
    const keys = new Set(works.map(w => w.key));
    expect(own.results.every(r => r.p1 !== r.p2 && keys.has(r.p1) && keys.has(r.p2) && r.error === null)).toBe(true);
    expect(own.entrants.every(e => e.brain === undefined)).toBe(true);
    const gen = await runTournament(works, { mode: 'generic', repeats: 1, startXs: [1500], seed: 1, workers: 0, outDir: join(root, 'gen') });
    expect(gen.results).toHaveLength(3 * 2);
    expect(gen.entrants.every(e => e.brain === 'generic:balanced')).toBe(true);
  }, 300_000);
});
```

（`readFileSync` 用于实现里读 `anchors.json`；测试本身只用到上面导入的函数。）

- [ ] **Step 2–4: 确认失败 → 实现 → 通过；提交**

Run: `pnpm vitest run packages/eval/test && pnpm typecheck`

```bash
git add packages/eval
git commit -m "feat(eval): round-robin tournament of campaign entries plus anchors, own-AI and generic-AI modes, keyed by attempt

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: 评分

**Files:**
- Create: `packages/eval/src/score.ts`、`packages/eval/src/report.ts`、`packages/eval/test/score.test.ts`
- Modify: `packages/eval/src/cli.ts`（`score` 子命令）

**Interfaces:**
- Consumes: `Work`、`MatchSummary`、`AttemptRow`；工作区里的 `.arena/attempt.json`、`.arena/log.jsonl`、`.arena/state.json`、`runs/spar-*.json`
- Produces:
  - `workScores(works, results): { key: string; played: number; score: number; rate: number; vsCrossModel: { played: number; rate: number } }[]`——得分率 = (胜 + 平 / 2) / 场次，出错不计
  - `modelScores(works, results, o: { iterations: number; seed: number }): { contestant: string; works: number; mean: number | null; ci: [number, number] | null; crossModelMean: number | null }[]`——作品为单位的两层自助法（见"设计裁定"）；0 个作品时 `mean`、`ci` 为 `null`
  - `subScores(rows, cfg, o?: { pricing?: Pricing }): { contestant: string; attempts: number; submitted: number; validRate: number; outcomes: Record<string, number>; defaultBodyRate: number | null; failedBuilds: number; tokens: { input: number; output: number }; costUsd: number | null; tuningGain: number | null }[]`——`tuningGain`：该尝试对练记录中按时间的前 5 场与后 5 场胜率之差（场数不足 10 时为 `null`），按参赛配置平均
  - `seededRandom(seed)`：mulberry32，与 `ai-runtime` 沙箱一致的算法，保证区间可复现
  - `reportMarkdown(...)`：主分表（参赛配置、作品数、平均得分率、95% 区间、仅跨模型）、作品表、通用 AI 模式表、分项分表、对三个陪练的基础线（若有）
  - 命令行：`pnpm eval score <配置文件>` → `runs/campaigns/<name>/report.md` 与 `score.json`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest';
import { modelScores, seededRandom, workScores } from '../src/score';

const W = (key: string, contestant: string | null) => ({ key, kind: contestant ? 'entry' : 'anchor', contestant, task: 't', attempt: 1, dir: '', fighterId: key }) as const;
const M = (p1: string, p2: string, winner: 0 | 1 | null, i: number) => ({ index: i, p1, p2, winner, reason: 'match', wins: [0, 0], frames: 1, stats: null, error: null, replayFile: null }) as const;

describe('评分', () => {
  const works = [W('a/t/a1', 'A'), W('a/t/a2', 'A'), W('b/t/a1', 'B'), W('anchor/x', null)];
  const results = [
    M('a/t/a1', 'b/t/a1', 0, 0), M('b/t/a1', 'a/t/a1', 1, 1),   // a1 两边都赢 b1
    M('a/t/a2', 'b/t/a1', null, 2), M('b/t/a1', 'a/t/a2', null, 3), // a2 与 b1 两平
    M('a/t/a1', 'anchor/x', 1, 4), M('anchor/x', 'a/t/a1', 0, 5),  // a1 两负锚点
  ];
  it('作品得分率：胜 1、平 0.5；出错场不计', () => {
    const s = Object.fromEntries(workScores(works as never, [...results, { ...M('a/t/a1', 'b/t/a1', 0, 6), error: 'x' }] as never).map(w => [w.key, w]));
    expect(s['a/t/a1']!.played).toBe(4);
    expect(s['a/t/a1']!.rate).toBe(0.5);
    expect(s['a/t/a2']!.rate).toBe(0.5);
    expect(s['b/t/a1']!.rate).toBe(0.25);
  });
  it('仅跨模型对局：同模型、锚点之外', () => {
    const s = Object.fromEntries(workScores(works as never, results as never).map(w => [w.key, w]));
    expect(s['a/t/a1']!.vsCrossModel).toEqual({ played: 2, rate: 1 });
  });
  it('模型主分 = 其作品得分率的平均；区间包含均值；同种子可复现；0 个作品为 null', () => {
    const a = modelScores([...works, W('c/t/a1', 'C')] as never, results as never, { iterations: 500, seed: 7 });
    const A = a.find(x => x.contestant === 'A')!;
    expect(A.works).toBe(2);
    expect(A.mean).toBeCloseTo(0.5, 10);
    expect(A.ci![0]).toBeLessThanOrEqual(A.mean!);
    expect(A.ci![1]).toBeGreaterThanOrEqual(A.mean!);
    expect(modelScores(works as never, results as never, { iterations: 500, seed: 7 })).toEqual(modelScores(works as never, results as never, { iterations: 500, seed: 7 }).map(x => x));
    const C = a.find(x => x.contestant === 'C')!;
    expect(C.works).toBe(0);
    expect(C.mean).toBeNull();
    expect(C.ci).toBeNull();
  });
  it('seededRandom 确定', () => {
    const r1 = seededRandom(3), r2 = seededRandom(3);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);
  });
});
```

（注：`C` 在 `works` 里出现但没有任何对局——它是"报了名却没打上比赛"的情形，测试要求它算作 0 个**有对局的**作品。实现时以"在 results 里出现过"为准统计 `works`，并在报告里列出"报名但无对局"的作品。若执行方认为应以报名为准，记 Ruling 并改测试。）

`subScores` 再写一组测试：用 3 个假的尝试工作区（`attempt.json` 分别为 `submitted`、`timeout`、`host_error`，`log.jsonl` 里各有若干 `arena_build` 记录，其中 2 次 `result: 'fail'`；对练记录 12 场，前 5 场 1 胜、后 5 场 4 胜）断言 `validRate = 1/3`、`outcomes`、`failedBuilds = 2`、`tuningGain = 0.6`；没有 `pricing` 时 `costUsd` 为 `null`。

- [ ] **Step 2–4: 确认失败 → 实现 → 通过；提交**

Run: `pnpm vitest run packages/eval/test && pnpm typecheck`

```bash
git add packages/eval
git commit -m "feat(eval): scoring — per-work rate, per-model mean with work-level bootstrap CI, cross-model-only view, sub-scores (valid rate, outcomes, failed builds, tokens, tuning gain)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: 用已有作品做一次无付费的演练

**Files:**
- Create: `eval/campaigns/rehearsal.json`、`docs/eval/rehearsal.md`

不调用任何模型：把 P2d-1 的三次试跑当作一个"战役"——`rehearsal.json` 的参赛配置为 `grok@grok`（尝试目录 `runs/p2d1-trial/grok-a1`、`grok-a2`）与 `deepseek-flash@claude`（`runs/p2d1-trial/claude-a1`）。映射用 Task 3 的 `workspaces` 字段。

- [ ] **Step 1: 跑循环赛与评分**

```bash
pnpm eval tournament eval/campaigns/rehearsal.json --mode own --repeats 3 --workers 6
pnpm eval tournament eval/campaigns/rehearsal.json --mode generic --repeats 3 --workers 6
pnpm eval score eval/campaigns/rehearsal.json
```

（锚点里本来就包含这三件作品：`collectWorks` 会按哈希去掉重复的锚点，见 Task 4。）

Expected：0 出错（否则 **STOP-B**）。

- [ ] **Step 2: 写演练报告**

`docs/eval/rehearsal.md`：贴 `report.md` 的主分表与分项分表；写明：作品之间的得分率是否拉开了差距（与"对三陪练 95%+"对比）、区间有多宽、自带 AI 与通用 AI 两种模式的排名是否一致、循环赛用时（用来估计正式战役的耗时）。

```bash
git add eval/campaigns/rehearsal.json docs/eval/rehearsal.md packages/eval
git commit -m "docs(eval): no-cost rehearsal on the P2d-1 trial works — tournament, scores, timing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: 第一次正式战役 ——【STOP-A 开头必停】

**Files:**
- Create: `docs/eval/p2-first.md`

- [ ] **Step 1: ⛔ 停下请示**

全量回归先跑通（`pnpm test && pnpm typecheck && pnpm test:blender`），Docker 镜像在。向用户列出：`eval/campaigns/p2-first.json` 的内容（DeepSeek 一方的确切模型名与服务商——P2d-1 试跑用的是经 OpenCode Go 的 `deepseek-v4.1-flash`，请用户确认正式战役用哪个）、总尝试数（2 × 1 × 3 = 6）、每次墙钟 3 小时上限（试跑实际 14–17 分钟）、`pnpm eval campaign eval/campaigns/p2-first.json --dry-run` 的输出，以及两道不公开变体题全文（本战役是否加入由用户决定）。**等用户明确同意。**

- [ ] **Step 2: 运行（用户同意后）**

记录 `icacls` 基线 → `pnpm eval campaign eval/campaigns/p2-first.json`（后台运行，按尝试逐个完成）→ 每次尝试后检查 `attempt.json` 的 `nonArenaToolCalls` 为空（不为空立即停下汇报）→ 全部结束后 `pnpm eval tournament … --mode own`、`--mode generic`、`pnpm eval score …` → `icacls` 对比、`docker ps -a` 无残留。

- [ ] **Step 3: 写报告；提交**

`docs/eval/p2-first.md`：P2 通过条件逐条核对（两个不同模型、相同条件、各完成 3 次报名——未达成就如实写差几次、原因）、主分表（带样本数与区间）、分项分、各作品一览（名字、模型、哈希、得分率）、两种模式的排名对比、隔离与越界检查、已知局限（两家 CLI 系统提示不同；成本口径；锚点来自更早的模型作品）。

```bash
git add docs/eval/p2-first.md eval/campaigns/p2-first.json
git commit -m "docs(eval): first campaign — DeepSeek vs Grok, 3 attempts each, round-robin with anchors, scores with CIs

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

之后做全分支终审（`git merge-base main HEAD` 起算）。**合并到 `main` 需要用户确认。** 排名页在 P2d-3。
