# S6 开赛前准备计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把已完成的 rules-0.9 / bal-6、生成边界和陪练池 v4 收拢成可以开跑的 S6 战役：骨架版本由配置指定，冻结前验收和上线检查做完，再跑付费小样本。

**Architecture:** 只有 Task 1 改代码：战役配置新增 `skeleton`，开跑时写进进程环境（沿用现有 `skeletonEnv()` → `.mcp.json` 的传递链），并记进每次尝试的 `attempt.json`；续跑时版本不一致直接报错。其余任务是验收、配置和运行，按顺序推进，涉及付费或改官方榜的步骤先问用户。

**Tech Stack:** TypeScript、vitest、pnpm、Docker（`arena-build` 镜像）、Blender（容器内）。

**Spec:** [S6 路线图](../../specs/2026-12-12-s6-roadmap.md)、[S6 生成边界](../../specs/2026-12-12-s6-generation-boundary.md)、[陪练池 v4 设计](../../specs/2026-12-13-practice-pool-v4-design.md)、[rules-0.9 / bal-6 实施计划](2026-12-13-rules09-bal6.md)（已完成）。

## Global Constraints

- **用户决定（2026-12-13）**：S6 使用 v2 骨架（`arena-humanoid-2`）；观赛安排（观众奖、亮点选段、胜负关键点标签）S6 暂不做。
- S6 条件：`rules-0.9`、`bal-6`、练习池 `fighter-pool-4`、对练额度 `spar: 80`、10 帧观测延迟、起点 ±1500 / ±2000。
- 骨架版本必须由战役配置决定。进程环境里的 `ARENA_SKELETON` 与配置不一致时报错，不静默覆盖。
- 旧战役（配置里没有 `skeleton`）行为不变，按 v1；旧的 `attempt.json` 没有 `skeleton` 字段时按 v1。
- 生成材料遵守 [S6 生成边界](../../specs/2026-12-12-s6-generation-boundary.md)：新增能力只给接口说明，不新增成品参考或教程。
- 付费运行（Task 7）和改官方天梯（Task 8）执行前必须由用户确认。
- 不直接提交 main：Task 1 在分支 `feat/s6-launch-prep` 上做；验收结果、配置文件随该分支提交。

## Review Focus

1. **续跑时换了终端。** 第一次跑时设了 v2，续跑时没设（或反过来），同一个战役里会混进两种骨架的作品。期望：续跑直接报错并说明差异。测试放在 Task 1。
2. **配置没写 `skeleton`，终端却设了 `ARENA_SKELETON=arena-humanoid-2`。** 期望：报错，而不是悄悄把旧战役按 v2 跑。测试放在 Task 1。
3. **宿主拉起 MCP 服务时没带上骨架变量。** `writeAcceptanceFiles` 把 `skeletonEnv()` 写进 `.mcp.json`，各宿主配置再从它合并。期望：v2 战役生成的 `.mcp.json` 里有 `ARENA_SKELETON`。测试放在 Task 1。
4. **报名重建和常驻 Blender 版本不一致。** 期望：v2 流程里预览、构建、报名重建都用 v2，验收在 Task 3。
5. **默认规则切到 rules-0.9 后，旧回放和爬塔存档出问题。** 期望：旧回放按记录的规则重放、哈希一致；进行中的爬塔存档不受影响。验收在 Task 4。

---

### Task 0: 清理工作区

- [ ] **Step 1:** `git status` 里有不属于本计划的未提交改动：`apps/arena/src/character-ui.ts`、`apps/arena/src/load.ts`，以及更早就有的 `packages/blender-kit/arena_kit/decor_physics.py`、`pmx_fit.py` 和两个测试文件。**问用户**这些是谁的、要提交还是丢弃，按用户答复处理。不要自行提交或还原。
- [ ] **Step 2:** `git switch -c feat/s6-launch-prep`

---

### Task 1: 骨架版本由战役配置指定并记入尝试

**Files:**
- Modify: `packages/eval/src/campaign-config.ts`（`CampaignConfig` 与 zod schema 加 `skeleton`）、`packages/eval/src/campaign.ts`（开跑前应用骨架、续跑一致性检查）、`packages/agent-kit/src/runner.ts`（`AttemptResult` 加 `skeleton`，第 329 行附近写入）
- Create: `packages/eval/src/skeleton.ts`
- Test: `packages/eval/test/skeleton.test.ts`（新建）、`packages/eval/test/campaign-config.test.ts`（追加；文件名以现有为准）

**Interfaces:**
- Consumes: `skeletonEnv()`（`@arena/bake/blender`，读 `process.env.ARENA_SKELETON`）
- Produces:
  - `type SkeletonId = 'arena-humanoid-1' | 'arena-humanoid-2'`
  - `CampaignConfig.skeleton?: SkeletonId`
  - `function applySkeleton(cfg: Pick<CampaignConfig, 'name' | 'skeleton'>, env?: NodeJS.ProcessEnv): SkeletonId`（返回生效的版本；不一致时抛错）
  - `AttemptResult.skeleton?: SkeletonId`
  - `function assertSkeletonConsistent(cfg, rows): void`

- [ ] **Step 1: 写失败的测试** `packages/eval/test/skeleton.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { applySkeleton } from '../src/skeleton';

describe('applySkeleton', () => {
  it('配置指定 v2：写入环境并返回 v2', () => {
    const env: NodeJS.ProcessEnv = {};
    expect(applySkeleton({ name: 's6', skeleton: 'arena-humanoid-2' }, env)).toBe('arena-humanoid-2');
    expect(env.ARENA_SKELETON).toBe('arena-humanoid-2');
  });
  it('环境已是同一版本：照常通过', () => {
    const env: NodeJS.ProcessEnv = { ARENA_SKELETON: 'arena-humanoid-2' };
    expect(applySkeleton({ name: 's6', skeleton: 'arena-humanoid-2' }, env)).toBe('arena-humanoid-2');
  });
  it('环境与配置不一致：报错', () => {
    expect(() => applySkeleton({ name: 's6', skeleton: 'arena-humanoid-2' }, { ARENA_SKELETON: 'arena-humanoid-1' })).toThrow(/骨架/);
  });
  it('配置没写、环境设了 v2：报错，避免旧战役被按 v2 跑', () => {
    expect(() => applySkeleton({ name: 's5-trial' }, { ARENA_SKELETON: 'arena-humanoid-2' })).toThrow(/骨架/);
  });
  it('配置没写、环境也没设：按 v1，不写环境', () => {
    const env: NodeJS.ProcessEnv = {};
    expect(applySkeleton({ name: 's5-trial' }, env)).toBe('arena-humanoid-1');
    expect(env.ARENA_SKELETON).toBeUndefined();
  });
});
```

`campaign-config` 的测试追加：`skeleton: 'arena-humanoid-2'` 能解析；`skeleton: 'arena-humanoid-3'` 报错。

续跑一致性（追加到 `skeleton.test.ts`，用临时目录写两个假的 `attempt.json`）：

```ts
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertSkeletonConsistent } from '../src/skeleton';

function wsWith(skeleton?: string): string {
  const ws = mkdtempSync(join(tmpdir(), 'ws-'));
  mkdirSync(join(ws, '.arena'), { recursive: true });
  writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({ status: 'submitted', ...(skeleton ? { skeleton } : {}) }));
  return ws;
}

describe('assertSkeletonConsistent', () => {
  it('已有尝试是 v1（或没记录），现在配置 v2：报错', () => {
    expect(() => assertSkeletonConsistent({ name: 's6', skeleton: 'arena-humanoid-2' }, [{ status: 'submitted', workspace: wsWith() }])).toThrow(/骨架/);
  });
  it('一致时通过', () => {
    expect(() => assertSkeletonConsistent({ name: 's6', skeleton: 'arena-humanoid-2' }, [{ status: 'submitted', workspace: wsWith('arena-humanoid-2') }])).not.toThrow();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm exec vitest run packages/eval/test/skeleton.test.ts`
Expected: FAIL，`Cannot find module '../src/skeleton'`

- [ ] **Step 3: 实现**

`packages/eval/src/skeleton.ts`：

```ts
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type SkeletonId = 'arena-humanoid-1' | 'arena-humanoid-2';
export const SKELETON_IDS = ['arena-humanoid-1', 'arena-humanoid-2'] as const satisfies readonly SkeletonId[];
const V1: SkeletonId = 'arena-humanoid-1';

/**
 * 按战役配置设定本进程的 ARENA_SKELETON（之后 writeAcceptanceFiles 会把它写进 .mcp.json，宿主再传给 MCP 服务）。
 * 配置没写时按 v1，且要求环境里也没设 v2，避免旧战役被误按 v2 跑。
 */
export function applySkeleton(cfg: { name: string; skeleton?: SkeletonId }, env: NodeJS.ProcessEnv = process.env): SkeletonId {
  const have = env.ARENA_SKELETON;
  const want = cfg.skeleton;
  if (!want) {
    if (have && have !== V1) throw new Error(`战役 ${cfg.name} 的配置没有指定骨架（按 ${V1}），但环境变量 ARENA_SKELETON=${have}：请在配置里写 "skeleton"，或清掉环境变量`);
    return V1;
  }
  if (have && have !== want) throw new Error(`战役 ${cfg.name} 的配置要求骨架 ${want}，但环境变量 ARENA_SKELETON=${have}：两者必须一致`);
  env.ARENA_SKELETON = want;
  return want;
}

/** 续跑：已有尝试用的骨架必须和现在的配置一致（旧记录没有 skeleton 字段按 v1） */
export function assertSkeletonConsistent(cfg: { name: string; skeleton?: SkeletonId }, rows: { status: string; workspace: string }[]): void {
  const want = cfg.skeleton ?? V1;
  for (const r of rows) {
    const f = join(r.workspace, '.arena', 'attempt.json');
    if (!existsSync(f)) continue;
    const had = (JSON.parse(readFileSync(f, 'utf8')) as { skeleton?: SkeletonId }).skeleton ?? V1;
    if (had !== want) throw new Error(`战役 ${cfg.name} 已有尝试（${r.workspace}）用的骨架是 ${had}，现在配置的是 ${want}：同一个战役里条件必须相同`);
  }
}
```

`campaign-config.ts`：接口加 `skeleton?: SkeletonId;`（注释：S6 起由配置指定骨架版本，缺省 v1），zod schema 加 `skeleton: z.enum(SKELETON_IDS).optional(),`。

`campaign.ts` 的 `runCampaign`，在 `assertPracticeReady` 那行之前加：

```ts
  assertSkeletonConsistent(cfg, rows);
  applySkeleton(cfg);
```

（`dryRun` 时同样执行，让配置错误在花钱前暴露。）

`runner.ts`：`AttemptResult` 加 `skeleton?: 'arena-humanoid-1' | 'arena-humanoid-2';`，在第 329 行附近组装结果时加 `skeleton: (skeletonEnv().ARENA_SKELETON ?? 'arena-humanoid-1') as AttemptResult['skeleton'],`（`skeletonEnv` 从 `@arena/bake/blender` 导入）。

- [ ] **Step 4: `.mcp.json` 带上骨架变量**

在 agent-kit 已有的 `writeAcceptanceFiles` 测试旁追加一条：设 `process.env.ARENA_SKELETON = 'arena-humanoid-2'` 后调用 `writeAcceptanceFiles`，读回 `.mcp.json`，断言 `mcpServers.arena.env.ARENA_SKELETON === 'arena-humanoid-2'`；测试结束恢复环境变量。

- [ ] **Step 5: 运行测试**

Run: `pnpm exec vitest run packages/eval packages/agent-kit && pnpm typecheck`
Expected: 全部 PASS

- [ ] **Step 6: 提交**

```bash
git add packages/eval/src/skeleton.ts packages/eval/src/campaign-config.ts packages/eval/src/campaign.ts packages/agent-kit/src/runner.ts packages/eval/test packages/agent-kit/test
git commit -m "feat(eval): 骨架版本由战役配置指定，记入尝试并检查续跑一致"
```

---

### Task 2: 重建构建镜像

- [ ] **Step 1:** `pnpm docker:image`（rules-0.9 / bal-6、陪练池 v4 和 Task 1 都改了 `packages/`，镜像指纹需要更新）。
- [ ] **Step 2:** `pnpm test:blender packages/agent-kit/test/integration/blender-container.test.ts`，确认镜像和 `/kit` 挂载里没有 `p1b_*`、`test/fixtures`、`custom/`。

---

### Task 3: 生成边界冻结前验收（v2）

按 [S6 生成边界](../../specs/2026-12-12-s6-generation-boundary.md) §4 逐项做，结果追加到该文档 §4 下的“验收记录”。

- [ ] **Step 1: 旧内容对照。** 在 `ARENA_SKELETON=arena-humanoid-2` 下导出任务说明、工具描述、`arena_get_spec` 全部分节和脚手架快照，与边界文档记录的接入前快照对比。期望差异只有：版本号、rules-0.9 / bal-6 规则要点、`kit` 分节的新函数、`skeleton` 分节的 v2 差异。
- [ ] **Step 2: 新增材料审查。** 逐个读 `arena_get_spec kit` 实际返回里 `chain.py`、`locomotion.py`、`legs.py`、`pose.py` 新增函数的 docstring：不能出现风格名、成组的推荐数值、“像某角色”的描述。签名默认值可以保留。发现问题就改 docstring，重新导出确认。
- [ ] **Step 3: 新能力可用。** 用默认脚手架分别跑 v1 与 v2 两条流程（工作区按 Task 1 的方式由配置指定骨架）：v2 流程里调用一次 `power_chain`、`stance_profile` + `idle_keys`、`jump_keys` / `landing_keys`，预览、构建、报名重建三者结果一致；锁骨或前脚掌故意超出活动上限时，报错能指出动作名、骨骼和帧号。
- [ ] **Step 4: 容器可见文件。** 在 v2 配置启动的 Blender 会话里列出 `/kit`，确认没有 `p1b_*`、测试夹具、`custom/`。
- [ ] **Step 5:** 更新边界文档顶部状态为“冻结前验收已完成”，提交。

---

### Task 4: rules-0.9 默认值的上线检查

main 的默认规则已经是 rules-0.9，网页对战、回放、AI 初始化、爬塔默认都走新规则。按路线图“上线与回退”逐项确认，结果写进 `docs/balance/2026-12-12-rules09-trial.md` 末尾的“上线检查”一节。

- [ ] **Step 1:** `pnpm test`（含 `replay-compat`），全绿。
- [ ] **Step 2: 已发布回放。** 抽查每个已发布战役（s2-champion、s3-champion、s4-trial、s5-trial 等）各 3 场回放：按记录的规则重放，终局哈希与记录一致。
- [ ] **Step 3: 网页。** 用 `preview_start` 启动 arena，逐项点一遍：
  - 默认对战用的是 rules-0.9（规则标签显示“rules-0.9（最新）”）；
  - 选一个旧赛季角色对战，AI 正常初始化、没有报错（看浏览器控制台）；
  - 打开一场 rules-0.8 的旧回放，能完整播放到结算；
  - 爬塔：新开一局正常；如果本机有进行中的存档，确认它仍按开局时冻结的规则继续；
  - 天梯页能显示旧角色的补正说明。
- [ ] **Step 4: 历史资源哈希。** 对已发布战役的角色包跑一次包哈希核对（`packHashOf` 与发布记录一致），确认补正只发生在加载时、没有改动文件。
- [ ] **Step 5:** 有问题先修再继续；全部通过后提交检查记录。

---

### Task 5: S6 战役配置

**Files:**
- Create: `eval/campaigns/s6-trial.json`

- [ ] **Step 1:** 以 `eval/campaigns/s5-trial.json` 为模板，改为：

```json
{
  "name": "s6-trial",
  "rules": "rules-0.9",
  "balance": "bal-6",
  "skeleton": "arena-humanoid-2",
  "root": "E:/arena-runs",
  "practice": "fighter-pool-4",
  "spar": 80,
  "contestants": []
}
```

其余字段（`hours`、`maxTurns`、`tasks` 等）沿用 s5-trial 的值。
- [ ] **Step 2: 参赛名单问用户。** 路线图建议 6 个模型各 2 次，覆盖强弱和不同宿主。把 s5-trial 的参赛者列表和各自额度情况列给用户，由用户定名单和每人次数，再填进 `contestants`；每条的 `note` 写明“S6 小样本：rules-0.9 / bal-6 / v2 骨架 / fighter-pool-4”。
- [ ] **Step 3:** `pnpm eval campaign eval/campaigns/s6-trial.json --dry-run`：配置能解析、练习池就绪且与锚点不相交、骨架检查通过、计划出的尝试数与名单一致。
- [ ] **Step 4:** 提交配置。

---

### Task 6: 冻结

- [ ] **Step 1:** 确认以下内容在同一个提交上：rules-0.9 / bal-6、SKILL.md / SKILL-ai.md、`arena_get_spec` 各分节、脚手架、`fighter-pool-4`、`s6-trial.json`、构建镜像指纹。
- [ ] **Step 2:** 在路线图里记下冻结的提交号和日期。此后到小样本结束，上述内容不再改动；要改就重新做 Task 3 Step 1 的对照。
- [ ] **Step 3:** 合并 `feat/s6-launch-prep` 前问用户。

---

### Task 7: 跑小样本（付费，需用户确认）

- [ ] **Step 1:** 向用户报告预计花费（按 `eval/pricing.json` 和 s5-trial 的实际用量估算），确认后开跑：`pnpm eval campaign eval/campaigns/s6-trial.json`（后台运行）。
- [ ] **Step 2:** 跑完后：`pnpm eval tournament eval/campaigns/s6-trial.json`、`pnpm eval score eval/campaigns/s6-trial.json`、`pnpm eval metrics eval/campaigns/s6-trial.json`。
- [ ] **Step 3: 报告**（新文档 `docs/balance/2026-12-xx-s6-trial.md`）：
  - 路线图“晋级标准”各项：少于 15 秒的回合、一方零输出的回合、判时率、双方各造成 750 伤的比例，用 `python docs/balance/season-baseline.py` 复算。S5 同模型作品只作参考线，不做单变量对照。
  - 判时率要单独说明：rules-0.9 补正试跑里旧 AI 的判时率已从 10.3% 升到 11.4%，这一项不能直接和 S5 比。
  - 打法分布：是否仍集中在“高个子 + 无敌对空技”；近战、远程、投技、反击的对局矩阵；任一打法跨多个作者持续超过 65% 胜率时，先查录像和样本量。
  - v2 骨架：构建成功率；多少作品用了锁骨、前脚掌；有没有因活动上限报错而反复重建的尝试。
  - 新接口：`power_chain`、`stance_profile` 等的使用次数和误用（只记录，不按次数评分）。
  - 推迟项的线索：长连段、龟缩、指令投在新作品里是否复现，为 C 组、F 组、G1 是否进规则提供数据。
- [ ] **Step 4:** 报告交用户，决定是否进正赛、是否调整规则。

---

### Task 8: 天梯切换到 rules-0.9（正赛前，需用户确认）

- [ ] **Step 1:** 用户确认后执行：`pnpm ladder rules rules-0.9`（旧榜封存为 `eval/ladder/state-rules-0.8.json`）→ `pnpm ladder sweep --rounds 3`（后台）→ 看名次变化，报告给用户 → 用 `preview_start` 打开天梯页，确认旧角色显示“按 bal-6 补正：…”（Task 4 推迟到这里的检查项）→ 用户确认后 `pnpm ladder publish`。
- [ ] **Step 2:** 提交封存文件和新榜（按用户指示）。

---

## 不在本计划内

- 观赛安排（观众奖、亮点选段、胜负关键点标签）：用户决定 S6 暂不做。
- C 组、F 组、G1 是否进正式规则：等小样本报告。
- S6 正赛本身：小样本报告后另行安排。
