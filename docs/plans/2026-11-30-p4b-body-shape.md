# P4b 体型缩放、翅膀尾巴与体型平衡 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 角色可以在 manifest 里声明体型（身高、手臂、腿三个旋钮）和可选的翅膀 / 尾巴骨骼；骨架按体型缩放后烘焙判定；受击框、推挤、走路、冲刺、投技距离由体型推出；体型偏离从预算扣点；作为新赛季 rules-0.4 / bal-2 上线，标准体型行为与现在逐帧一致。

**Architecture:** `@arena/spec` 新增 `body.ts`（体型解析、千分整数推导、体型成本），体型随烘焙产物 `frames.json` 进入 `CompiledFighter.stats`，sim 用 `statsOf(f)` 取代写死的 `RULES` 常数。骨架缩放算法在 TS（bake 校验）与 Python（Blender 建骨）各实现一份，用同一份黄金样本互相钉住。平衡新版本 `bal-2` = `bal-0` + 体型成本系数，系数用成对对照探测标定。

**Tech Stack:** TypeScript（pnpm monorepo、Vitest、zod）、Blender 4.5 Python（arena_kit、unittest）、Docker 构建镜像。

**Spec:** `docs/specs/2026-11-30-p4b-body-shape-design.md`

## Global Constraints

- 体型旋钮：`height` 0.85–1.20，`arm` 0.85–1.15，`leg` 0.85–1.15，步长 0.05，缺省 1.00；内部一律千分整数（`height: 1100`）。
- 所有推导用整数运算；整除一律向零截断（TS `Math.trunc(a / b)`，Python 用本计划给出的 `tdiv`，**不能用 `//`**）。
- 标准体型（三个 1000、无翅膀尾巴）推出的每一项必须严格等于现在的 `RULES` 常数：受击框 600×1700 / 600×1100 / 600×1400，推挤半宽 250，走 40 / 32，冲 1500 / 1200，投技距离 900。
- 骨长锁定、动画不许缩放骨骼、只有骨盆能平移：不变。
- `REACTION_DELAY`（D = 10）不变；公共角色纸鹤不变；已发布赛果、账本、锚点不动。
- 不提交 `docs/project-memory/`、`eval/tasks/private/`。不合并、不推送、不跑付费战役，除非用户确认。
- 共享主检出不切分支：在 worktree `E:/fightinggame-p4b`（分支 `feat/p4b`）里做。
- 用 LF 写文件（Python 写文件用 `newline=''`），提交前 `git ls-files --eol` 检查。

## 计划层面的裁定（偏离 spec 的地方）

1. **平衡版本叫 `bal-2` 而不是 spec 写的 `bal-1`**：`bal-1` 这个名字已被 P1d 一次未采用的校准用过（`docs/balance/bal-1-report.md`），复用会混淆。代价：文档里两个名字要对上，执行时同步改 spec 第 7 节。
2. **翅膀 / 尾巴在 manifest 里声明为 `body.wings`、`body.tail`（布尔，缺省 false）**：spec 只说"整组有或没有"，没说怎么声明。声明了就必须建出整组骨骼，没声明就不许出现。
3. **体型推导不依赖骨架文件**：头顶高度用公式 `(1800 + 850 × (l − 1000) ÷ 1000) × h ÷ 1000`（标准头顶 1.80 m，腿段 0.85 m），与缩放骨架的 `head_tip` 尾部高度一致，sim / spec 不需要读 `skeleton.json`。
4. **在赛季切换（Task 10）之前，当前生效的平衡版本仍是 `bal-0`，它没有体型系数：非标准体型一律校验失败**（"当前平衡版本不支持改体型"）。这样中间任何提交都不会让未标定的体型上场。
5. **武器骨随手平移、不随手臂缩放**（spec 3.2），武器长度仍只由 `kit.set_weapon_tip` 决定。

## Review Focus

1. **浮点体型值**：`1.15 × 1000 = 1149.999…`。`toBody` 必须容忍 1e-6 的误差再判断步长；`1.149` 这类不在步长上的值必须报错（Task 1 测试）。
2. **负数整除**：`leg = 0.85` 时 `850 × (850 − 1000) = −127500`，TS 与 Python 必须都向零截断得到 −127；Python 的 `//` 会得到 −128，导致 Blender 骨架和 bake 校验差 1 mm 而全部报错（Task 4 / Task 5 的黄金样本测试）。
3. **两个体型不同的角色贴墙推挤**：墙位置按各自推挤半宽算，`separate` 在一方贴墙时另一方要放到"贴墙方位置 − (pa + pb)"，不能把小个子推进墙里（Task 3 测试）。
4. **AI 镜像题的 manifest 偷改体型**：AI 工作区可以写 manifest.json；报名时若 manifest 带非标准 body 必须拒绝，因为角色产物取原件、体型不会生效，会造成"写了没用"的假象（Task 8 测试）。
5. **旧回放**：rules-0.3 的回放在 rules-0.4 下必须能播放并逐检查点一致，但只限双方都是标准体型；带体型的角色配 rules-0.3 回放要报错（Task 10 测试 + 对 p2-first、p3d-mirror 全部回放的核对）。

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `packages/spec/src/body.ts`（新） | `Body`、`BodyStats`、`toBody`、`bodyStats`、`bodyCost`、`isStandardBody`、`STANDARD_BODY`、`STANDARD_STATS` |
| `packages/spec/src/manifest.ts` | manifest 加 `body` 字段 |
| `packages/spec/src/schema.ts` | `framesFileSchema` 加可选 `body` |
| `packages/spec/src/types.ts` | `CompiledFighter` 加 `body?`、`stats?` |
| `packages/spec/src/balance.ts` | `CostCoeffs.body?`、`BAL_2`；Task 10 切换 `ACTIVE_BALANCE` |
| `packages/spec/src/validate.ts` | 体型成本进预算；`compileFighter` 填 `stats` |
| `packages/sim/src/{fighter,geometry,motion,combat,throw,utility}.ts` | 读 `statsOf(f)` |
| `packages/sim/src/replay.ts` | Task 10：`rules-0.4` 与旧回放兼容 |
| `packages/blender-kit/skeleton.json` | 加 8 根可选骨骼（`group`） |
| `packages/bake/src/body-skeleton.ts`（新） | `scaleSkeleton(body)`（TS 版） |
| `packages/blender-kit/arena_kit/body.py`（新） | `scale_skeleton(body)`、`body_from_dir(dir)`（Python 版） |
| `packages/blender-kit/tests/body-fixture.json`（新） | 黄金样本：3 种体型的缩放骨架（毫米整数） |
| `packages/blender-kit/arena_kit/{skeleton,defaults}.py`、`run_build.py`、`packages/agent-kit/blender/session_server.py` | 按体型建骨、默认人偶随体型 |
| `packages/bake/src/{build,visual}.ts` | 读 manifest 体型、按缩放骨架校验、写 `frames.body` |
| `packages/ai-runtime/src/{types,observe}.ts` | 观测加 `body` |
| `packages/render/src/debug.ts` | 推挤框按体型画 |
| `packages/agent-kit/src/{spec-sections,submit}.ts`、`docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md` | 给模型的文档；AI 题拒绝改体型 |
| `packages/balance/src/body.ts`（新）、`packages/balance/src/cli.ts` | 体型标定 |
| `docs/balance/bal-2-body.md`（新） | 标定记录 |

---

### Task 1: 体型模块（spec）

**Files:**
- Create: `packages/spec/src/body.ts`
- Modify: `packages/spec/src/manifest.ts`、`packages/spec/src/schema.ts:87-91`、`packages/spec/src/types.ts:72`、`packages/spec/src/index.ts`
- Test: `packages/spec/test/body.test.ts`

**Interfaces:**
- Produces:
  - `interface Body { height: number; arm: number; leg: number; wings: boolean; tail: boolean }`（千分整数）
  - `interface BodyStats { hurt: { stand: { w: number; h: number }; crouch: { w: number; h: number }; air: { w: number; h: number } }; pushHalf: number; walkF: number; walkB: number; dashF: number; dashB: number; throwRange: number }`
  - `interface BodyCostCoeffs { heightUp: number; heightDown: number; armUp: number; armDown: number; legUp: number; legDown: number }`
  - `STANDARD_BODY: Body`、`STANDARD_STATS: BodyStats`
  - `bodyInputSchema`（manifest 里的小数写法）、`bodyFileSchema`（frames.json 里的千分写法）
  - `toBody(raw: { height?: number; arm?: number; leg?: number; wings?: boolean; tail?: boolean } | undefined): Body`
  - `bodyStats(b: Body): BodyStats`、`bodyCost(b: Body, c: BodyCostCoeffs): number`、`isStandardBody(b: Body): boolean`、`isStandardShape(b: Body): boolean`（只看三个旋钮）
  - `CompiledFighter` 增加 `body?: Body; stats?: BodyStats`

- [ ] **Step 1: 写失败的测试**

```ts
// packages/spec/test/body.test.ts
import { describe, it, expect } from 'vitest';
import { bodyCost, bodyStats, isStandardBody, isStandardShape, STANDARD_BODY, STANDARD_STATS, toBody, validateManifest } from '../src';

describe('体型', () => {
  it('缺省是标准体型；小数换成千分整数（容忍浮点误差）', () => {
    expect(toBody(undefined)).toEqual(STANDARD_BODY);
    expect(toBody({ height: 1.15, arm: 0.85, leg: 1.1, tail: true })).toEqual({ height: 1150, arm: 850, leg: 1100, wings: false, tail: true });
  });
  it('标准体型推出的属性等于 rules-0.3 的常数', () => {
    expect(STANDARD_STATS).toEqual({
      hurt: { stand: { w: 600, h: 1700 }, crouch: { w: 600, h: 1100 }, air: { w: 600, h: 1400 } },
      pushHalf: 250, walkF: 40, walkB: 32, dashF: 1500, dashB: 1200, throwRange: 900,
    });
    expect(bodyStats(STANDARD_BODY)).toEqual(STANDARD_STATS);
  });
  it('大个子：框大、走得慢、投得远；长腿稍快', () => {
    const big = bodyStats(toBody({ height: 1.2 }));
    expect(big.hurt.stand).toEqual({ w: 720, h: 2040 });
    expect(big.pushHalf).toBe(300);
    expect(big.walkF).toBe(33); // 速度系数 1000×1000÷1200 = 833
    expect(big.throwRange).toBe(1080);
    const legs = bodyStats(toBody({ leg: 1.15 }));
    expect(legs.walkF).toBe(43); // 速度系数 1000+75 = 1075
    expect(legs.hurt.stand.h).toBe(1819); // 头顶 1800+127=1927，比例 1070
  });
  it('短腿：负数整除向零截断', () => {
    const s = bodyStats(toBody({ leg: 0.85 }));
    expect(s.hurt.stand.h).toBe(1579); // 头顶 1800−127=1673，比例 929
    expect(s.walkF).toBe(37); // 速度系数 925
  });
  it('体型成本：每档 × 系数，变大变小分开计', () => {
    const c = { heightUp: 8, heightDown: 6, armUp: 5, armDown: 2, legUp: 4, legDown: 3 };
    expect(bodyCost(STANDARD_BODY, c)).toBe(0);
    expect(bodyCost(toBody({ height: 1.2, arm: 0.9, leg: 1.05, wings: true }), c)).toBe(4 * 8 + 2 * 2 + 1 * 4);
  });
  it('isStandardBody 看翅膀尾巴，isStandardShape 只看旋钮', () => {
    const t = toBody({ tail: true });
    expect(isStandardShape(t)).toBe(true);
    expect(isStandardBody(t)).toBe(false);
  });
  it('manifest：越界、不在步长上、未知字段都报错', () => {
    const base = { specVersion: '0.3', name: 'x' };
    expect(validateManifest({ ...base, body: { height: 1.2, arm: 1.15, leg: 0.85, wings: true, tail: false } }).ok).toBe(true);
    for (const body of [{ height: 1.25 }, { arm: 0.8 }, { leg: 1.149 }, { height: 1.12 }, { size: 1 }]) {
      const r = validateManifest({ ...base, body });
      expect(r.ok, JSON.stringify(body)).toBe(false);
      expect(r.errors[0]!.path).toMatch(/^manifest\.json#body/);
    }
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/spec/test/body.test.ts`
Expected: FAIL，`toBody` / `bodyStats` 等未导出。

- [ ] **Step 3: 实现**

```ts
// packages/spec/src/body.ts
import { z } from 'zod';

/** 体型（千分整数）。wings / tail：是否带整组翅膀、尾巴骨骼 */
export interface Body { height: number; arm: number; leg: number; wings: boolean; tail: boolean }
export interface BodyStats {
  hurt: { stand: { w: number; h: number }; crouch: { w: number; h: number }; air: { w: number; h: number } };
  pushHalf: number; walkF: number; walkB: number; dashF: number; dashB: number; throwRange: number;
}
export interface BodyCostCoeffs { heightUp: number; heightDown: number; armUp: number; armDown: number; legUp: number; legDown: number }

export const BODY_RANGE = { height: [850, 1200], arm: [850, 1150], leg: [850, 1150] } as const;
export const BODY_STEP = 50;
export const STANDARD_BODY: Body = { height: 1000, arm: 1000, leg: 1000, wings: false, tail: false };

/** 向零截断的整除（与 sim 的 idiv 相同；Python 侧用 tdiv，不能用 //） */
const div = (a: number, b: number) => Math.trunc(a / b);

const knob = (k: keyof typeof BODY_RANGE) => z.number().finite().refine(v => {
  const p = v * 1000;
  const r = Math.round(p);
  return Math.abs(p - r) < 1e-6 && r % BODY_STEP === 0 && r >= BODY_RANGE[k][0] && r <= BODY_RANGE[k][1];
}, { message: `${BODY_RANGE[k][0] / 1000}–${BODY_RANGE[k][1] / 1000}，步长 0.05` });

/** manifest.json 里的写法（小数） */
export const bodyInputSchema = z.object({
  height: knob('height').optional(), arm: knob('arm').optional(), leg: knob('leg').optional(),
  wings: z.boolean().optional(), tail: z.boolean().optional(),
}).strict();

const permille = (k: keyof typeof BODY_RANGE) => z.number().int().refine(v => v % BODY_STEP === 0 && v >= BODY_RANGE[k][0] && v <= BODY_RANGE[k][1], { message: `${BODY_RANGE[k][0]}–${BODY_RANGE[k][1]}（千分），步长 ${BODY_STEP}` });
/** frames.json 里的写法（千分整数，由烘焙器写入） */
export const bodyFileSchema = z.object({ height: permille('height'), arm: permille('arm'), leg: permille('leg'), wings: z.boolean(), tail: z.boolean() }).strict();

export function toBody(raw: z.infer<typeof bodyInputSchema> | undefined): Body {
  const k = (v: number | undefined) => (v === undefined ? 1000 : Math.round(v * 1000));
  return { height: k(raw?.height), arm: k(raw?.arm), leg: k(raw?.leg), wings: raw?.wings ?? false, tail: raw?.tail ?? false };
}

export const isStandardShape = (b: Body): boolean => b.height === 1000 && b.arm === 1000 && b.leg === 1000;
export const isStandardBody = (b: Body): boolean => isStandardShape(b) && !b.wings && !b.tail;

export function bodyStats(b: Body): BodyStats {
  const { height: h, arm: a, leg: l } = b;
  const top = div((1800 + div(850 * (l - 1000), 1000)) * h, 1000); // 头顶高度（mm）
  const hr = div(top * 1000, 1800);
  const speed = div((1000 + div(l - 1000, 2)) * 1000, h);
  const sz = (v: number, k: number) => div(v * k, 1000);
  const w = sz(600, h);
  return {
    hurt: { stand: { w, h: sz(1700, hr) }, crouch: { w, h: sz(1100, hr) }, air: { w, h: sz(1400, hr) } },
    pushHalf: sz(250, h),
    walkF: sz(40, speed), walkB: sz(32, speed), dashF: sz(1500, speed), dashB: sz(1200, speed),
    throwRange: div(900 * h * a, 1_000_000),
  };
}
export const STANDARD_STATS: BodyStats = bodyStats(STANDARD_BODY);

export function bodyCost(b: Body, c: BodyCostCoeffs): number {
  const part = (v: number, up: number, down: number) => (v > 1000 ? div(v - 1000, BODY_STEP) * up : div(1000 - v, BODY_STEP) * down);
  return part(b.height, c.heightUp, c.heightDown) + part(b.arm, c.armUp, c.armDown) + part(b.leg, c.legUp, c.legDown);
}
```

`manifest.ts`：`manifestSchema` 增加 `body: bodyInputSchema.optional(),`（`import { bodyInputSchema } from './body'`）。

`schema.ts`：`framesFileSchema` 增加 `body: bodyFileSchema.optional(),`（只有非标准体型才写）。

`types.ts:72`：

```ts
export interface CompiledFighter { id: string; moves: Partial<Record<Slot, CompiledMove>>; body?: Body; stats?: BodyStats }
```

（`import type { Body, BodyStats } from './body'`；`index.ts` 加 `export * from './body';`）

- [ ] **Step 4: 运行，确认通过；跑 spec 包全部测试**

Run: `pnpm vitest run packages/spec`
Expected: PASS（全部）。

- [ ] **Step 5: 提交**

```bash
git add packages/spec/src/body.ts packages/spec/src/manifest.ts packages/spec/src/schema.ts packages/spec/src/types.ts packages/spec/src/index.ts packages/spec/test/body.test.ts
git commit -m "feat(spec): body shape knobs (height/arm/leg, wings/tail), integer derived stats and body cost"
```

---

### Task 2: 体型进校验与编译；bal-2 参数（暂不生效）

**Files:**
- Modify: `packages/spec/src/balance.ts`（`CostCoeffs`、`BAL_2`、`BALANCES`）、`packages/spec/src/validate.ts:12-16,111-155`
- Test: `packages/spec/test/body-validate.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `Body`、`bodyCost`、`bodyStats`、`isStandardShape`、`STANDARD_BODY`、`BodyCostCoeffs`
- Produces:
  - `CostCoeffs.body?: BodyCostCoeffs`；`BAL_2: BalanceParams`（`version: 'bal-2'`，其余同 `BAL_0`，`cost.body` 初值每项 8）；`BALANCES['bal-2']`
  - `ValidationReport.bodyCost: number`
  - `compileFighter(...)` 返回的 `CompiledFighter` 带 `body` 与 `stats`

- [ ] **Step 1: 写失败的测试**

```ts
// packages/spec/test/body-validate.test.ts
import { describe, it, expect } from 'vitest';
import { BAL_0, BAL_2, compileFighter, STANDARD_STATS, validateFighter } from '../src';
import { standardPack } from '../src/testing';

const withBody = (body: unknown) => { const p = standardPack(); return { moves: p.moves, frames: { ...p.frames, body } }; };
const BIG = { height: 1200, arm: 1000, leg: 1000, wings: false, tail: false };

describe('体型进校验', () => {
  it('bal-2 = bal-0 + 体型系数', () => {
    expect(BAL_2.version).toBe('bal-2');
    expect({ ...BAL_2, version: 'bal-0', cost: { ...BAL_2.cost, body: undefined } }).toEqual({ ...BAL_0, cost: { ...BAL_0.cost, body: undefined } });
    expect(BAL_2.cost.body).toEqual({ heightUp: 8, heightDown: 8, armUp: 8, armDown: 8, legUp: 8, legDown: 8 });
  });
  it('bal-0 不支持改体型：非标准旋钮报错；只带尾巴可以', () => {
    const r = validateFighter(withBody(BIG).moves, withBody(BIG).frames, BAL_0);
    expect(r.errors.map(e => e.path)).toContain('frames.json#body');
    const t = withBody({ ...BIG, height: 1000, tail: true });
    expect(validateFighter(t.moves, t.frames, BAL_0).ok).toBe(true);
  });
  it('bal-2：体型成本计入总成本', () => {
    const std = standardPack();
    const base = validateFighter(std.moves, std.frames, BAL_2);
    const big = validateFighter(withBody(BIG).moves, withBody(BIG).frames, BAL_2);
    expect(big.bodyCost).toBe(4 * 8);
    expect(big.total).toBe(base.total + 32);
    expect(base.bodyCost).toBe(0);
  });
  it('编译：带上体型与推出的属性；没有体型时是标准属性', () => {
    const std = standardPack();
    expect(compileFighter('a', std.moves, std.frames).stats).toEqual(STANDARD_STATS);
    const f = compileFighter('b', withBody(BIG).moves, withBody(BIG).frames, BAL_2);
    expect(f.body).toEqual(BIG);
    expect(f.stats!.pushHalf).toBe(300);
  });
});
```

在 `packages/spec/src/testing.ts` 里若没有 `standardPack()`，先确认现有导出名：`grep -n "export function" packages/spec/src/testing.ts`。它已有"标准测试角色：均衡型，8 个槽位全部填满，预算约 940"——用那个函数（返回 `{ moves, frames }` 的那个）替换上面的 `standardPack`，名字照实际改，测试内容不变。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/spec/test/body-validate.test.ts`
Expected: FAIL，`BAL_2` 未导出。

- [ ] **Step 3: 实现**

`balance.ts`：

```ts
import type { BodyCostCoeffs } from './body';
// CostCoeffs 末尾加：
  /** 体型成本系数（每档 0.05 的点数）；没有它的平衡版本不支持改体型 */
  body?: BodyCostCoeffs;

export const BAL_2: BalanceParams = {
  ...BAL_0,
  version: 'bal-2',
  cost: { ...BAL_0.cost, body: { heightUp: 8, heightDown: 8, armUp: 8, armDown: 8, legUp: 8, legDown: 8 } },
};
export const BALANCES: Record<string, BalanceParams> = { 'bal-0': BAL_0, 'bal-2': BAL_2 };
```

（`ACTIVE_BALANCE` 仍是 `BAL_0`，Task 10 再切。）

`validate.ts`：`ValidationReport` 加 `bodyCost: number;`；`validateFighter` 里：

```ts
  let bodyCostV = 0;
  const report = (): ValidationReport => ({ ok: errors.length === 0, errors, costs, total, bodyCost: bodyCostV, budget: bal.limits.budget, minFrames: mins, balanceVersion: bal.version });
  // ……招式循环之后、预算判断之前：
  const body = fp.data.body ?? STANDARD_BODY;
  if (!isStandardShape(body)) {
    if (!bal.cost.body) errors.push({ path: 'frames.json#body', actual: body, allowed: `平衡版本 ${bal.version} 不支持改体型（height / arm / leg 都必须是 1）` });
    else { bodyCostV = bodyCost(body, bal.cost.body); total += bodyCostV; }
  }
  if (total > bal.limits.budget) errors.push({ path: 'budget', actual: total, allowed: `≤ ${bal.limits.budget}`, hint: bodyCostV ? `其中体型 ${bodyCostV} 点：降低伤害或臂展、留空某个必杀槽位，或缩小体型偏离` : '降低伤害或臂展，或者留空某个必杀槽位' });
```

`compileFighter` 末尾：

```ts
  const body = fr.body ?? STANDARD_BODY;
  return { id, moves: compileMoves(mv.moves, fr.moves), body, stats: bodyStats(body) };
```

- [ ] **Step 4: 运行 spec 包与全仓测试**

Run: `pnpm vitest run packages/spec` 然后 `pnpm vitest run > .superpowers/p4b-t2.log 2>&1; tail -5 .superpowers/p4b-t2.log`
Expected: 全部 PASS。若有测试对整个 `ValidationReport` 做 `toEqual`，因多了 `bodyCost: 0` 失败：把期望值补上 `bodyCost: 0`（只改期望，不改实现）。

- [ ] **Step 5: 提交**

```bash
git add packages/spec
git commit -m "feat(spec): body cost in validation (bal-2 coefficients, not yet active); compiled fighters carry body stats"
```

---

### Task 3: sim 读每个角色的体型属性

**Files:**
- Modify: `packages/sim/src/fighter.ts`、`geometry.ts:9-15`、`motion.ts:6-14,48-72`、`combat.ts:5,55-57,126-131`、`throw.ts:5,27-33`、`utility.ts:3,22`、`act.ts`（无改动，冲刺帧数不变）、`index.ts`
- Test: `packages/sim/test/body.test.ts`

**Interfaces:**
- Consumes: `@arena/spec` 的 `BodyStats`、`STANDARD_STATS`、`bodyStats`、`toBody`
- Produces: `statsOf(f: Fighter): BodyStats`、`wallOf(f: Fighter): number`（从 `@arena/sim` 导出）；删除 `wallLimit` 常量

- [ ] **Step 1: 写失败的测试**

```ts
// packages/sim/test/body.test.ts
import { describe, it, expect } from 'vitest';
import { bodyStats, toBody, STANDARD_STATS, type CompiledFighter } from '@arena/spec';
import { createWorld, hurtBox, RULES, statsOf, step, wallOf } from '../src';
import { NEUTRAL } from '../src/input';
import { testFighter } from './helpers';

const sized = (id: string, raw: Parameters<typeof toBody>[0]): CompiledFighter => {
  const body = toBody(raw);
  return { ...testFighter(id), body, stats: bodyStats(body) };
};

describe('体型属性进入模拟', () => {
  it('标准体型的属性等于 RULES 常数', () => {
    expect(STANDARD_STATS.hurt).toEqual(RULES.hurt);
    expect(STANDARD_STATS.pushHalf).toBe(RULES.pushHalf);
    expect([STANDARD_STATS.walkF, STANDARD_STATS.walkB]).toEqual([RULES.walkF, RULES.walkB]);
    expect([STANDARD_STATS.dashF, STANDARD_STATS.dashB]).toEqual([RULES.dashF.distance, RULES.dashB.distance]);
    expect(STANDARD_STATS.throwRange).toBe(RULES.throw.range);
  });
  it('没有 stats 的旧角色定义按标准体型', () => {
    const w = createWorld(testFighter('a'), testFighter('b'));
    expect(statsOf(w.fighters[0])).toEqual(STANDARD_STATS);
  });
  it('大个子的受击框更大、走得更慢', () => {
    const w = createWorld(sized('big', { height: 1.2 }), testFighter('std'));
    const b = hurtBox(w.fighters[0])!;
    expect([b.x1 - b.x0, b.y1 - b.y0]).toEqual([720, 2040]);
    const x0 = w.fighters[0].x;
    for (let i = 0; i < 10; i++) step(w, [{ dir: 6, buttons: 0 }, NEUTRAL]);
    expect(w.fighters[0].x - x0).toBeLessThan(10 * RULES.walkF);
  });
  it('贴墙推挤按各自的推挤半宽：小个子不会被推进墙里', () => {
    const w = createWorld(sized('big', { height: 1.2 }), sized('small', { height: 0.85 }), { startX: 4900 });
    const [a, b] = w.fighters;
    a.x = wallOf(a) - 100; b.x = wallOf(b); // 两人都在右墙附近，大个子在左
    step(w, [NEUTRAL, NEUTRAL]);
    expect(b.x).toBeLessThanOrEqual(wallOf(b));
    expect(b.x - a.x).toBeGreaterThanOrEqual(statsOf(a).pushHalf + statsOf(b).pushHalf);
  });
});
```

先看 `packages/sim/test/helpers.ts` 里造测试角色的函数名（`grep -n "export" packages/sim/test/helpers.ts`），把 `testFighter` 换成实际名字；`NEUTRAL` 若不在 `../src/input` 导出，改用 `{ dir: 5, buttons: 0 }`。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/sim/test/body.test.ts`
Expected: FAIL，`statsOf` 未导出。

- [ ] **Step 3: 实现**

`fighter.ts`：

```ts
import { STANDARD_STATS, type BodyStats } from '@arena/spec';
/** 这个角色由体型推出的公共属性；旧的角色定义没有 stats，按标准体型 */
export const statsOf = (f: Fighter): BodyStats => f.def.stats ?? STANDARD_STATS;
/** 这个角色能到的墙边位置 */
export const wallOf = (f: Fighter): number => RULES.stageHalf - statsOf(f).pushHalf;
```

`geometry.ts` 的 `hurtBox`：`const s = statsOf(f).hurt; const d = air ? s.air : crouch ? s.crouch : s.stand;`

`motion.ts`：删掉 `export const wallLimit`；`physics` 里：

```ts
  const st = statsOf(f);
  switch (f.mode) {
    case 'walk_f': f.x += f.facing * st.walkF; break;
    case 'walk_b': f.x -= f.facing * st.walkB; break;
    case 'dash_f': f.x += f.facing * share(st.dashF, RULES.dashF.frames, f.t + 1); break;
    case 'dash_b': f.x -= f.facing * share(st.dashB, RULES.dashB.frames, f.t + 1); break;
```

`separate`：

```ts
  const [a, b] = w.fighters;
  const pa = statsOf(a).pushHalf, pb = statsOf(b).pushHalf;
  const min = pa + pb;
  // ……crossed 分支：
    a.x = mid - order! * pa;
    b.x = mid + order! * pb;
  // ……
  a.x = clamp(a.x, -wallOf(a), wallOf(a));
  b.x = clamp(b.x, -wallOf(b), wallOf(b));
  if (overlapping()) {
    if (Math.abs(a.x) === wallOf(a)) b.x = a.x - Math.sign(a.x) * min;
    else if (Math.abs(b.x) === wallOf(b)) a.x = b.x - Math.sign(b.x) * min;
    else a.x = b.x - dirAB() * min;
  }
```

（标准体型时 `pa = pb = 250`、`min = 500`、`wallOf = wallLimit`，与原式逐项相同。）

`combat.ts`：`import { wallOf } from './fighter'`（删 `wallLimit` 的 import）；投技距离 `Math.abs(o.x - f.x) <= statsOf(f).throwRange`；`push`：

```ts
  D.x = clamp(want, -wallOf(D), wallOf(D));
  const over = want - D.x;
  if (melee && over !== 0) A.x = clamp(A.x - over, -wallOf(A), wallOf(A));
```

`throw.ts` 的 `techThrow`：`a.x = clamp(a.x - dir * half, -wallOf(a), wallOf(a)); b.x = clamp(b.x + dir * half, -wallOf(b), wallOf(b));`

`utility.ts`：`f.x = clamp(x, -wallOf(f), wallOf(f));`

`index.ts`：`export { buffed, moveOf, startMove, statsOf, totalFrames, wallOf } from './fighter';`

- [ ] **Step 4: 运行 sim 全部测试（含确定性快照）**

Run: `pnpm vitest run packages/sim`
Expected: 全部 PASS，**`determinism.test.ts` 的快照不变**（这是标准体型行为不变的证据；快照变了说明改坏了，不许更新快照）。再跑 `grep -rn "wallLimit" packages apps --include=*.ts`，Expected: 无结果。

- [ ] **Step 5: 全仓测试并提交**

Run: `pnpm vitest run > .superpowers/p4b-t3.log 2>&1; tail -5 .superpowers/p4b-t3.log`
Expected: 全部 PASS。

```bash
git add packages/sim
git commit -m "feat(sim): hurtbox, push box, walls, walk/dash and throw range come from each fighter's body stats"
```

---

### Task 4: 可选骨骼与 TS 版骨架缩放

**Files:**
- Modify: `packages/blender-kit/skeleton.json`、`packages/bake/src/skeleton.ts`
- Create: `packages/bake/src/body-skeleton.ts`、`packages/blender-kit/tests/body-fixture.json`
- Test: `packages/bake/test/body-skeleton.test.ts`、修改 `packages/bake/test/skeleton.test.ts:6-8`

**Interfaces:**
- Consumes: `@arena/spec` 的 `Body`、`STANDARD_BODY`、`toBody`
- Produces:
  - `BoneSpec.group?: 'wings' | 'tail'`
  - `interface ScaledBone { name: string; parent: string | null; head: [number, number, number]; tail: [number, number, number] }`（毫米整数，Blender 坐标）
  - `scaleSkeleton(body: Body): ScaledBone[]`（只含启用的可选组）
  - 黄金样本 `body-fixture.json`：`{ cases: { body: Body; bones: ScaledBone[] }[] }`

- [ ] **Step 1: skeleton.json 加 8 根可选骨骼**

在 `bones` 数组末尾追加（Blender 坐标：x 前、y 左、z 上；`deform` 与同类末端骨一致：末端 false，其余 true——执行时先 `grep -n '"hand_L_tip"' -A6 packages/blender-kit/skeleton.json` 看 `hand_L_tip` 的 deform 值，末端骨照抄）：

```json
{ "name": "wing_L", "parent": "chest", "head": [-0.08, 0.10, 1.40], "tail": [-0.20, 0.50, 1.60], "deform": true, "group": "wings" },
{ "name": "wing_L_tip", "parent": "wing_L", "head": [-0.20, 0.50, 1.60], "tail": [-0.22, 0.54, 1.62], "deform": false, "group": "wings" },
{ "name": "wing_R", "parent": "chest", "head": [-0.08, -0.10, 1.40], "tail": [-0.20, -0.50, 1.60], "deform": true, "group": "wings" },
{ "name": "wing_R_tip", "parent": "wing_R", "head": [-0.20, -0.50, 1.60], "tail": [-0.22, -0.54, 1.62], "deform": false, "group": "wings" },
{ "name": "tail_1", "parent": "pelvis", "head": [-0.10, 0, 0.98], "tail": [-0.28, 0, 0.90], "deform": true, "group": "tail" },
{ "name": "tail_2", "parent": "tail_1", "head": [-0.28, 0, 0.90], "tail": [-0.46, 0, 0.80], "deform": true, "group": "tail" },
{ "name": "tail_3", "parent": "tail_2", "head": [-0.46, 0, 0.80], "tail": [-0.62, 0, 0.72], "deform": true, "group": "tail" },
{ "name": "tail_tip", "parent": "tail_3", "head": [-0.62, 0, 0.72], "tail": [-0.66, 0, 0.71], "deform": false, "group": "tail" }
```

`skeleton.ts`：`BoneSpec` 加 `group?: 'wings' | 'tail';`。

- [ ] **Step 2: 写失败的测试**

```ts
// packages/bake/test/body-skeleton.test.ts
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { STANDARD_BODY, toBody } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';
import { SKELETON } from '../src/skeleton';

const FIXTURE = new URL('../../blender-kit/tests/body-fixture.json', import.meta.url);
const mm = (v: number[]) => v.map(x => Math.round(x * 1000));
const bone = (bs: ReturnType<typeof scaleSkeleton>, n: string) => bs.find(b => b.name === n)!;

describe('骨架缩放（毫米整数）', () => {
  it('标准体型 = 标准骨架（不含可选骨骼）', () => {
    const bs = scaleSkeleton(STANDARD_BODY);
    expect(bs.map(b => b.name)).toEqual(SKELETON.bones.filter(b => !b.group).map(b => b.name));
    for (const b of bs) expect(b.head).toEqual(mm(SKELETON.bones.find(s => s.name === b.name)!.head));
  });
  it('可选组按声明出现', () => {
    const names = scaleSkeleton(toBody({ tail: true })).map(b => b.name);
    expect(names).toContain('tail_tip');
    expect(names).not.toContain('wing_L');
  });
  it('手臂：以肩为原点缩放；武器只随手平移', () => {
    const bs = scaleSkeleton(toBody({ arm: 1.15 }));
    // 肩 upperArm_R.head = (0, −180, 1420)，手 hand_R.head = (0, −180, 860)：差 −560 × 1150 ÷ 1000 向零截断 = −644
    expect(bone(bs, 'hand_R').head).toEqual([0, -180, 776]);
    expect(bone(bs, 'weapon_R').head[2] - bone(bs, 'hand_R').head[2]).toBe(800 - 860); // 武器随手平移，相对位置不变
  });
  it('腿：腿段按比例、上身整体抬升、脚不动；负数向零截断', () => {
    const up = scaleSkeleton(toBody({ leg: 1.15 }));
    expect(bone(up, 'pelvis').head[2]).toBe(950 + 127);
    expect(bone(up, 'foot_L').head).toEqual([0, 100, 100]);
    const down = scaleSkeleton(toBody({ leg: 0.85 }));
    expect(bone(down, 'pelvis').head[2]).toBe(950 - 127);
    expect(bone(down, 'head_tip').tail[2]).toBe(1800 - 127);
  });
  it('身高：所有坐标等比；头顶高度与 bodyStats 的公式一致', () => {
    const bs = scaleSkeleton(toBody({ height: 1.2, leg: 0.85 }));
    expect(bone(bs, 'head_tip').tail[2]).toBe(Math.trunc((1800 - 127) * 1200 / 1000));
  });
  it('与 Python 共用的黄金样本一致', () => {
    const fx = JSON.parse(readFileSync(FIXTURE, 'utf8')) as { cases: { body: Parameters<typeof scaleSkeleton>[0]; bones: unknown }[] };
    expect(fx.cases).toHaveLength(3);
    for (const c of fx.cases) expect(scaleSkeleton(c.body)).toEqual(c.bones);
  });
});
```

`skeleton.test.ts`：`toHaveLength(26)` 改为 `toHaveLength(34)`，并加一条：

```ts
  it('可选骨骼 8 根：翅膀 4、尾巴 4', () => {
    expect(SKELETON.bones.filter(b => b.group === 'wings')).toHaveLength(4);
    expect(SKELETON.bones.filter(b => b.group === 'tail')).toHaveLength(4);
  });
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm vitest run packages/bake/test/body-skeleton.test.ts packages/bake/test/skeleton.test.ts`
Expected: FAIL，找不到 `../src/body-skeleton`。

- [ ] **Step 4: 实现**

```ts
// packages/bake/src/body-skeleton.ts
import type { Body } from '@arena/spec';
import { SKELETON } from './skeleton';

export type V3i = [number, number, number];
export interface ScaledBone { name: string; parent: string | null; head: V3i; tail: V3i }

const div = (a: number, b: number) => Math.trunc(a / b);
const mm = (v: number[]): V3i => [Math.round(v[0]! * 1000), Math.round(v[1]! * 1000), Math.round(v[2]! * 1000)];
const ARM = /^(upperArm|foreArm|hand)_[LR](_tip)?$/;
const WEAPON = /^weapon_[LR](_tip)?$/;
const LEG = /^(thigh|shin)_[LR]$/;
const FOOT = /^foot_[LR](_tip)?$/;
/** 腿段从脚踝 0.10 m 到髋 0.95 m，长 850 mm */
const ANKLE = 100;
const LEG_LEN = 850;

/**
 * 标准骨架按体型缩放（Blender 坐标，毫米整数，整除向零截断）。
 * 顺序：手臂以肩为原点缩放 → 武器随手平移 → 腿段按比例、上身整体抬升 → 所有坐标乘身高。
 * Python 版 arena_kit/body.py 必须逐项一致（黄金样本 blender-kit/tests/body-fixture.json）。
 */
export function scaleSkeleton(body: Body): ScaledBone[] {
  const bones = SKELETON.bones.filter(b => !b.group || (b.group === 'wings' ? body.wings : body.tail));
  const src = new Map(bones.map(b => [b.name, { head: mm(b.head), tail: mm(b.tail) }]));
  const side = (n: string) => (n.includes('_L') ? 'L' : 'R');
  const shoulder = (n: string) => src.get(`upperArm_${side(n)}`)!.head;
  const armPt = (n: string, p: V3i): V3i => { const s = shoulder(n); return [0, 1, 2].map(i => s[i]! + div((p[i]! - s[i]!) * body.arm, 1000)) as V3i; };
  const handShift = (n: string): V3i => { const h = src.get(`hand_${side(n)}`)!.head; const h2 = armPt(n, h); return [h2[0] - h[0], h2[1] - h[1], h2[2] - h[2]]; };
  const lift = div(LEG_LEN * (body.leg - 1000), 1000);
  const tf = (n: string, p: V3i): V3i => {
    let q: V3i = p;
    if (ARM.test(n)) q = armPt(n, q);
    else if (WEAPON.test(n)) { const d = handShift(n); q = [q[0] + d[0], q[1] + d[1], q[2] + d[2]]; }
    if (LEG.test(n)) q = [q[0], q[1], ANKLE + div((q[2] - ANKLE) * body.leg, 1000)];
    else if (!FOOT.test(n)) q = [q[0], q[1], q[2] + lift];
    return [div(q[0] * body.height, 1000), div(q[1] * body.height, 1000), div(q[2] * body.height, 1000)];
  };
  return bones.map(b => { const s = src.get(b.name)!; return { name: b.name, parent: b.parent, head: tf(b.name, s.head), tail: tf(b.name, s.tail) }; });
}
```

- [ ] **Step 5: 生成黄金样本（三种体型），再跑测试**

Run:

```bash
pnpm tsx -e "import { writeFileSync } from 'node:fs'; import { toBody } from '@arena/spec'; import { scaleSkeleton } from './packages/bake/src/body-skeleton.ts'; const bodies = [toBody({ height: 1.2, arm: 1.15, leg: 0.85, wings: true, tail: true }), toBody({ height: 0.85, arm: 0.85, leg: 1.15 }), toBody({ arm: 1.05, tail: true })]; writeFileSync('packages/blender-kit/tests/body-fixture.json', JSON.stringify({ cases: bodies.map(body => ({ body, bones: scaleSkeleton(body) })) }, null, 1) + '\n');"
pnpm vitest run packages/bake/test/body-skeleton.test.ts packages/bake/test/skeleton.test.ts
```

Expected: PASS。

- [ ] **Step 6: 全仓测试并提交**

Run: `pnpm vitest run > .superpowers/p4b-t4.log 2>&1; tail -5 .superpowers/p4b-t4.log`
Expected: 全部 PASS。若 `spec-sections` 或 bake 其他测试因骨骼数 26 → 34 失败：凡是"遍历 `SKELETON.bones` 当作必有骨骼"的地方，在 Task 6 处理；本任务只允许改测试里写死的 26。若失败来自产品代码（例如 `visual.ts` 把可选骨骼报"缺少标准骨骼"），在本任务里先给那个循环加 `if (b.group) continue;`，Task 6 再完善。

```bash
git add packages/blender-kit/skeleton.json packages/blender-kit/tests/body-fixture.json packages/bake/src/skeleton.ts packages/bake/src/body-skeleton.ts packages/bake/test packages/bake/src/visual.ts
git commit -m "feat(skeleton): optional wing/tail bones; integer skeleton scaling by body with a shared golden fixture"
```

---

### Task 5: Blender 侧按体型建骨（arena_kit）

**Files:**
- Create: `packages/blender-kit/arena_kit/body.py`、`packages/blender-kit/tests/test_body.py`
- Modify: `packages/blender-kit/arena_kit/skeleton.py:26-46`、`packages/blender-kit/arena_kit/defaults.py`、`packages/blender-kit/arena_kit/__init__.py`、`packages/blender-kit/run_build.py:24-25`、`packages/agent-kit/blender/session_server.py:31-33,109-112`

**Interfaces:**
- Consumes: Task 4 的 `skeleton.json`（`group` 字段）与 `body-fixture.json`
- Produces（Python）：
  - `tdiv(a, b)`：向零截断整除
  - `scale_skeleton(body) -> list[dict]`：与 TS `scaleSkeleton` 输出逐项相同（`{'name','parent','head','tail'}`，毫米整数列表）
  - `body_from_dir(fighter_dir) -> dict`：读 `manifest.json` 的 `body`，返回千分整数 `{'height','arm','leg','wings','tail'}`；没有文件或没有字段时返回标准体型；不在这里做范围校验（bake 用 spec 的 `toBody` 校验）
  - `new_fighter(body=None)`：按体型建骨；`body=None` 即标准
  - `STATE['body']`：本次构建的体型（默认人偶用）

- [ ] **Step 1: 写失败的测试**

```python
# packages/blender-kit/tests/test_body.py
import json
import os
import tempfile
import unittest

import arena_kit as kit
from arena_kit.body import body_from_dir, scale_skeleton, tdiv

HERE = os.path.dirname(os.path.abspath(__file__))


class BodyTest(unittest.TestCase):
    def test_tdiv_truncates_toward_zero(self):
        self.assertEqual(tdiv(-127500, 1000), -127)
        self.assertEqual(tdiv(127500, 1000), 127)

    def test_matches_golden_fixture(self):
        with open(os.path.join(HERE, 'body-fixture.json'), encoding='utf-8') as fh:
            cases = json.load(fh)['cases']
        self.assertEqual(len(cases), 3)
        for c in cases:
            self.assertEqual(scale_skeleton(c['body']), c['bones'])

    def test_body_from_dir(self):
        d = tempfile.mkdtemp()
        self.assertEqual(body_from_dir(d), {'height': 1000, 'arm': 1000, 'leg': 1000, 'wings': False, 'tail': False})
        with open(os.path.join(d, 'manifest.json'), 'w', encoding='utf-8', newline='') as fh:
            json.dump({'specVersion': '0.3', 'name': 'x', 'body': {'height': 1.15, 'tail': True}}, fh)
        self.assertEqual(body_from_dir(d), {'height': 1150, 'arm': 1000, 'leg': 1000, 'wings': False, 'tail': True})

    def test_new_fighter_builds_scaled_bones(self):
        kit.reset()
        body = {'height': 1200, 'arm': 1150, 'leg': 850, 'wings': True, 'tail': True}
        obj = kit.new_fighter(body)
        want = {b['name']: b for b in scale_skeleton(body)}
        self.assertEqual(sorted(b.name for b in obj.data.bones), sorted(want))
        for b in obj.data.bones:
            for got, w in zip(b.head_local, want[b.name]['head']):
                self.assertAlmostEqual(got, w / 1000.0, places=5)
        self.assertEqual(kit.STATE['body'], body)

    def test_standard_new_fighter_has_no_optional_bones(self):
        kit.reset()
        obj = kit.new_fighter()
        self.assertNotIn('tail_1', obj.data.bones)
        self.assertEqual(len(obj.data.bones), 26)
```

`kit.STATE` 若未从 `__init__` 导出，测试里改用 `from arena_kit.state import STATE`。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: FAIL（Python 测试 `test_body` 失败：`No module named 'arena_kit.body'`）。

- [ ] **Step 3: 实现**

```python
# packages/blender-kit/arena_kit/body.py
"""按体型缩放标准骨架（毫米整数）。必须与 packages/bake/src/body-skeleton.ts 逐项一致。"""
import json
import os
import re

from .skeleton_data import SKELETON

STANDARD = {'height': 1000, 'arm': 1000, 'leg': 1000, 'wings': False, 'tail': False}
ARM = re.compile(r'^(upperArm|foreArm|hand)_[LR](_tip)?$')
WEAPON = re.compile(r'^weapon_[LR](_tip)?$')
LEG = re.compile(r'^(thigh|shin)_[LR]$')
FOOT = re.compile(r'^foot_[LR](_tip)?$')
ANKLE = 100
LEG_LEN = 850


def tdiv(a, b):
    """向零截断的整除（Python 的 // 向下取整，负数时与 TS 的 Math.trunc 不同）。"""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def _mm(v):
    return [int(round(x * 1000)) for x in v]


def scale_skeleton(body):
    bones = [b for b in SKELETON['bones'] if not b.get('group') or body[b['group']]]
    src = {b['name']: (_mm(b['head']), _mm(b['tail'])) for b in bones}

    def side(n):
        return 'L' if '_L' in n else 'R'

    def arm_pt(n, p):
        s = src['upperArm_' + side(n)][0]
        return [s[i] + tdiv((p[i] - s[i]) * body['arm'], 1000) for i in range(3)]

    def hand_shift(n):
        h = src['hand_' + side(n)][0]
        h2 = arm_pt(n, h)
        return [h2[i] - h[i] for i in range(3)]

    lift = tdiv(LEG_LEN * (body['leg'] - 1000), 1000)

    def tf(n, p):
        q = list(p)
        if ARM.match(n):
            q = arm_pt(n, q)
        elif WEAPON.match(n):
            d = hand_shift(n)
            q = [q[i] + d[i] for i in range(3)]
        if LEG.match(n):
            q = [q[0], q[1], ANKLE + tdiv((q[2] - ANKLE) * body['leg'], 1000)]
        elif not FOOT.match(n):
            q = [q[0], q[1], q[2] + lift]
        return [tdiv(x * body['height'], 1000) for x in q]

    return [{'name': b['name'], 'parent': b['parent'], 'head': tf(b['name'], src[b['name']][0]), 'tail': tf(b['name'], src[b['name']][1])} for b in bones]


def body_from_dir(fighter_dir):
    path = os.path.join(fighter_dir, 'manifest.json')
    if not os.path.exists(path):
        return dict(STANDARD)
    with open(path, encoding='utf-8') as fh:
        raw = (json.load(fh) or {}).get('body') or {}
    k = lambda key: int(round(raw[key] * 1000)) if key in raw else 1000
    return {'height': k('height'), 'arm': k('arm'), 'leg': k('leg'), 'wings': bool(raw.get('wings', False)), 'tail': bool(raw.get('tail', False))}
```

把 `skeleton.py` 里读 `skeleton.json` 的三行挪到新文件 `arena_kit/skeleton_data.py`（`KIT_DIR`、`SKELETON`），`skeleton.py` 与 `body.py` 都从它 import，避免循环引用；`BONE_NAMES` 保留为全部骨骼名。

`skeleton.py` 的 `new_fighter`：

```python
def new_fighter(body=None):
    """按体型（千分整数，None = 标准）创建锁定的骨架，返回骨架物体。"""
    from .body import STANDARD, scale_skeleton
    body = dict(body or STANDARD)
    STATE['body'] = body
    arm = bpy.data.armatures.new(ARMATURE)
    obj = bpy.data.objects.new(ARMATURE, arm)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    deform = {b['name']: b['deform'] for b in SKELETON['bones']}
    for b in scale_skeleton(body):
        eb = arm.edit_bones.new(b['name'])
        eb.head = Vector([v / 1000.0 for v in b['head']])
        eb.tail = Vector([v / 1000.0 for v in b['tail']])
        eb.roll = 0.0
        eb.use_deform = deform[b['name']]
        if b['parent']:
            eb.parent = arm.edit_bones[b['parent']]
            eb.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return obj
```

（`from .state import STATE, reset_state`；`state.py` 的 `STATE` 加 `'body': None`，`reset_state` 里清成 `None`。）

`defaults.py`：默认人偶部件的尺寸与偏移按所挂骨骼的缩放比例放大。在生成部件的循环里（`grep -n "make_part" packages/blender-kit/arena_kit/defaults.py` 找到调用处），对每个部件：

```python
from .body import STANDARD, scale_skeleton
def _ratios():
    body = STATE.get('body') or STANDARD
    std = {b['name']: b for b in scale_skeleton(STANDARD)}
    cur = {b['name']: b for b in scale_skeleton(body)}
    def length(b):
        return max(1, sum((b['tail'][i] - b['head'][i]) ** 2 for i in range(3)) ** 0.5)
    return {n: length(cur[n]) / length(std[n]) for n in std}
# 调用 make_part 前：k = ratios[bone]；size 的长度分量（capsule 的第 2 项、box 的第 3 项）与 offset 的 z 乘 k，其余乘 body['height'] / 1000
```

`run_build.py`：`kit.new_fighter()` 改为 `kit.new_fighter(kit.body_from_dir(fighter_dir))`。

`session_server.py`：`fresh()` 改为接收可选目录：

```python
def fresh(fighter_dir=None):
    kit.reset()
    kit.new_fighter(kit.body_from_dir(fighter_dir) if fighter_dir else None)
```

`reset` 分支里 `fresh()` → `fresh(req['dir'])`。

`__init__.py`：导出 `body_from_dir`、`scale_skeleton`。

- [ ] **Step 4: 运行 Blender 内的 Python 测试**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: PASS（含 `test_body` 全部 5 条与原有 `test_skeleton`）。若 `test_all_bones_created_with_parents_and_heads` 因 `BONE_NAMES` 含可选骨骼失败：把它的期望改为 `[b['name'] for b in kit.SKELETON['bones'] if not b.get('group')]`。

- [ ] **Step 5: 跑现有构建集成测试，确认标准角色不受影响**

Run: `pnpm test:blender -- packages/bake/test/integration/build.test.ts packages/bake/test/integration/determinism.test.ts`
Expected: PASS（mini 角色的 5L `lEff` 仍在 760–800、肩高 1420）。

- [ ] **Step 6: 提交**

```bash
git add packages/blender-kit packages/agent-kit/blender/session_server.py
git commit -m "feat(blender-kit): build the armature from manifest body (scaled bones, optional wings/tail); default puppet follows body"
```

---

### Task 6: 烘焙读体型、按缩放骨架校验、写入 frames.json

**Files:**
- Modify: `packages/bake/src/build.ts:44-100`、`packages/bake/src/visual.ts:7-60,75-82`
- Create: `packages/bake/test/integration/bodytail/{build.py,moves.json,manifest.json}`
- Test: `packages/bake/test/integration/build.test.ts`（加用例）、`packages/bake/test/visual-body.test.ts`

**Interfaces:**
- Consumes: Task 1 `toBody`、`validateManifest`、`bodyStats`、`isStandardBody`；Task 4 `scaleSkeleton`
- Produces: `checkVisual(rig, meta, body?: Body, limits?)`；`frames.json` 在非标准体型时带 `body`

- [ ] **Step 1: 写失败的单元测试（不需要 Blender）**

先看 `packages/bake/test/fixtures.ts` 里造假 rig 的函数（`grep -n "export" packages/bake/test/fixtures.ts`），用它按 `scaleSkeleton(body)` 的骨骼位置造 rig。若它只支持标准骨架，给它加一个可选参数 `bones?: ScaledBone[]`（毫米 → 米 → `toGltf`）。

```ts
// packages/bake/test/visual-body.test.ts
import { describe, it, expect } from 'vitest';
import { STANDARD_BODY, toBody } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';
import { checkVisual } from '../src/visual';
import { fakeRig, fakeMeta } from './fixtures';

const paths = (errs: { path: string }[]) => errs.map(e => e.path);

describe('按体型校验骨架', () => {
  it('缩放骨架 + 对应体型：没有骨架错误', () => {
    const body = toBody({ height: 1.2, arm: 1.1, tail: true });
    const errs = checkVisual(fakeRig({ bones: scaleSkeleton(body) }), fakeMeta(), body);
    expect(paths(errs).filter(p => p.includes('#nodes.'))).toEqual([]);
  });
  it('缩放骨架但 manifest 没声明体型：静止姿态偏离报错', () => {
    const errs = checkVisual(fakeRig({ bones: scaleSkeleton(toBody({ height: 1.2 })) }), fakeMeta(), STANDARD_BODY);
    expect(paths(errs)).toContain('fighter.glb#nodes.head');
  });
  it('有尾巴骨骼但没声明 tail：报错；声明了 wings 却缺骨骼：报错', () => {
    const e1 = checkVisual(fakeRig({ bones: scaleSkeleton(toBody({ tail: true })) }), fakeMeta(), STANDARD_BODY);
    expect(paths(e1)).toContain('fighter.glb#nodes.tail_1');
    const e2 = checkVisual(fakeRig({ bones: scaleSkeleton(STANDARD_BODY) }), fakeMeta(), toBody({ wings: true }));
    expect(paths(e2)).toContain('fighter.glb#nodes.wing_L');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/bake/test/visual-body.test.ts`
Expected: FAIL（`checkVisual` 不认第三个参数，缩放骨架被报偏离）。

- [ ] **Step 3: 实现**

`visual.ts`：

```ts
import { bodyStats, STANDARD_BODY, type Body } from '@arena/spec';
import { scaleSkeleton } from './body-skeleton';

export function checkVisual(rig: Rig, meta: AnimMeta, body: Body = STANDARD_BODY, limits = VISUAL_LIMITS): ValidationError[] {
  // ……
  // 1. 骨架：按体型缩放后的骨架；可选组必须与 manifest 的 body.wings / body.tail 一致
  const want = new Map(scaleSkeleton(body).map(b => [b.name, b]));
  for (const b of SKELETON.bones) {
    const p = rest.pos.get(b.name);
    if (b.group && !want.has(b.name)) {
      if (p) add(`fighter.glb#nodes.${b.name}`, '存在', `manifest.json 的 body.${b.group} 为 false 时不能有这根骨骼`, `要用${b.group === 'wings' ? '翅膀' : '尾巴'}就在 manifest.json 的 body 里写 "${b.group}": true`);
      continue;
    }
    if (!p) { add(`fighter.glb#nodes.${b.name}`, undefined, b.group ? `body.${b.group} 为 true 时必须有整组骨骼` : '缺少标准骨骼'); continue; }
    const parent = rig.nodes.get(b.name)!.getParentNode()?.getName() ?? null;
    if (parent !== (b.parent ?? 'Armature')) add(`fighter.glb#nodes.${b.name}`, parent, `父节点必须是 ${b.parent ?? 'Armature'}`);
    if (b.movable) continue;
    const head = toGltf(want.get(b.name)!.head.map(v => v / 1000));
    const d = Math.hypot(p[0] - head[0], p[1] - head[1], p[2] - head[2]);
    if (d > limits.restTolerance) add(`fighter.glb#nodes.${b.name}`, `偏离 ${(d * 1000).toFixed(1)} mm`, '骨架静止姿态必须等于按 manifest.json 的 body 缩放后的骨架（武器末端除外）', '体型只能通过 manifest.json 的 body 改，不要直接改骨骼');
  }
```

包围盒检查（第 75–82 行附近）里 `1700` 与 `600` 换成 `const hs = bodyStats(body).hurt.stand;` 的 `hs.h`、`hs.w`。

`build.ts`：在读完 `moves.json` 之后、启动 Blender 之前：

```ts
  // manifest.json 的体型：先校验，坏了不必启动 Blender
  let body = STANDARD_BODY;
  const manPath = join(fighterDir, 'manifest.json');
  if (existsSync(manPath)) {
    let manRaw: unknown;
    try { manRaw = JSON.parse(readFileSync(manPath, 'utf8')); } catch (e) { return fail([{ path: 'manifest.json', actual: String(e), allowed: 'manifest.json 必须是合法的 JSON' }]); }
    const mr = validateManifest(manRaw);
    if (!mr.ok) return fail(mr.errors);
    body = toBody(mr.manifest!.body);
  }
```

烘焙后：

```ts
    const visual = checkVisual(rig, meta, body);
    const { frames, errors: bakeErrors } = bakeFrames(parsed.data as MovesFile, rig, meta, glbHash);
    if (!isStandardBody(body)) frames.body = body;
    writeFileSync(join(outDir, 'frames.json'), JSON.stringify(frames));
```

- [ ] **Step 4: 单元测试通过**

Run: `pnpm vitest run packages/bake`
Expected: PASS。

- [ ] **Step 5: 加集成测试角色并写失败的集成测试**

`packages/bake/test/integration/bodytail/manifest.json`：

```json
{ "specVersion": "0.3", "name": "尾巴测试", "body": { "height": 1.15, "arm": 1.1, "tail": true } }
```

`moves.json`：从 `mini/moves.json` 复制，再把 `5H` 的 `attackParts` 改为 `[{ "from": "tail_3", "to": "tail_tip" }]`（字段名照 mini 里 5H 的写法，只换骨骼名）。

`build.py`：

```python
# 体型测试角色：标准动作出拳，5H 用尾巴横扫
PUNCH = {'upperArm_R': {'pitch': 90}}
SWEEP = {'tail_1': {'yaw': 60}, 'tail_2': {'yaw': 30}}
for slot in ('5L', '2L', 'j.H'):
    kit.make_action('move_' + slot, 53, [(1, {}), (21, PUNCH), (23, PUNCH), (53, {})], active=(21, 23))
kit.make_action('move_5H', 53, [(1, {}), (21, SWEEP), (23, SWEEP), (53, {})], active=(21, 23))
```

（`yaw` 关键字以 `arena_kit/pose.py` 实际支持的旋转键为准：`grep -n "pitch\|yaw\|roll" packages/blender-kit/arena_kit/pose.py | head`。）

`build.test.ts` 加：

```ts
  it('体型角色：缩放骨架通过校验，frames.json 带 body，手长了 5L 打得更远，尾巴能作攻击部位', async () => {
    const BT = fileURLToPath(new URL('./bodytail/', import.meta.url));
    const r = await buildFighter(BT, { blender: blender!, outDir: join(tmp, 'bodytail') });
    expect(r.errors).toEqual([]);
    const frames = JSON.parse(readFileSync(join(tmp, 'bodytail', 'frames.json'), 'utf8'));
    expect(frames.body).toEqual({ height: 1150, arm: 1100, leg: 1000, wings: false, tail: true });
    const mini = JSON.parse(readFileSync(join(tmp, 'mini', 'frames.json'), 'utf8'));
    expect(frames.moves['5L'].lEff).toBeGreaterThan(mini.moves['5L'].lEff * 1.2);
    expect(frames.moves['5H'].hit.length).toBeGreaterThan(0);
  });
```

注意：bal-0 下非标准体型校验会失败（裁定 4），所以这条测试在 Task 10 之前会因 `frames.json#body` 报错。为此本用例临时只断言 `r.errors.map(e => e.path)` 恰好等于 `['frames.json#body']`；Task 10 切换后改回 `toEqual([])`（Task 10 有对应步骤）。

- [ ] **Step 6: 跑集成测试**

Run: `pnpm test:blender -- packages/bake/test/integration/build.test.ts`
Expected: PASS（mini 原样通过；bodytail 只有 `frames.json#body` 一条错误，frames 带 body，5L 更远，5H 有判定）。

- [ ] **Step 7: 全仓测试并提交**

Run: `pnpm vitest run > .superpowers/p4b-t6.log 2>&1; tail -5 .superpowers/p4b-t6.log`
Expected: 全部 PASS。

```bash
git add packages/bake
git commit -m "feat(bake): read manifest body, check the rest pose against the scaled skeleton and optional groups, write body into frames.json"
```

---

### Task 7: AI 观测与回放画面带上体型

**Files:**
- Modify: `packages/ai-runtime/src/types.ts:6-19`、`packages/ai-runtime/src/observe.ts`（`fighterObs`）、`packages/render/src/debug.ts:16`
- Test: `packages/ai-runtime/test/observe-body.test.ts`、`packages/render/test/debug-body.test.ts`

**Interfaces:**
- Consumes: Task 3 `statsOf`；Task 1 `STANDARD_BODY`
- Produces: `FighterObs.body: { height: number; arm: number; leg: number; wings: boolean; tail: boolean; hurtW: number; hurtH: number; walkF: number; throwRange: number }`（千分 / u）

- [ ] **Step 1: 写失败的测试**

```ts
// packages/ai-runtime/test/observe-body.test.ts
import { describe, it, expect } from 'vitest';
import { bodyStats, toBody } from '@arena/spec';
import { createWorld } from '@arena/sim';
import { Observer } from '../src/observe';
import { testFighter } from './helpers';

describe('观测里的体型', () => {
  it('双方都带体型与推出的关键属性（对手的体型不受延迟影响也无妨：体型不变）', () => {
    const body = toBody({ height: 1.2, tail: true });
    const big = { ...testFighter('big'), body, stats: bodyStats(body) };
    const w = createWorld(big, testFighter('std'));
    const o = new Observer(10);
    o.record(w);
    const obs = o.observe(w, 1);
    expect(obs.opponent.body).toEqual({ height: 1200, arm: 1000, leg: 1000, wings: false, tail: true, hurtW: 720, hurtH: 2040, walkF: 33, throwRange: 1080 });
    expect(obs.self.body.height).toBe(1000);
  });
});
```

把 `Observer` / `record` / `testFighter` 换成 `observe.ts` 与 ai-runtime 测试辅助里的实际名字（`grep -n "export class\|  [a-z]*(w: World" packages/ai-runtime/src/observe.ts`；`ls packages/ai-runtime/test`）。

```ts
// packages/render/test/debug-body.test.ts —— 照 render 现有 debug 测试的写法（grep -rn "debugShapes\|kind: 'push'" packages/render/test）
// 断言：体型 height 1.2 的角色，push 框宽度 = 2 × 300
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/ai-runtime/test/observe-body.test.ts packages/render/test/debug-body.test.ts`
Expected: FAIL（`body` 未定义；push 框宽 500）。

- [ ] **Step 3: 实现**

`types.ts` 的 `FighterObs` 末尾：

```ts
  /** 体型（千分）与由它推出的属性（u）：受击框宽高（站立）、前走速度、投技距离 */
  body: { height: number; arm: number; leg: number; wings: boolean; tail: boolean; hurtW: number; hurtH: number; walkF: number; throwRange: number };
```

`observe.ts` 的 `fighterObs(f)` 返回值加：

```ts
    body: (() => { const b = f.def.body ?? STANDARD_BODY; const s = statsOf(f); return { ...b, hurtW: s.hurt.stand.w, hurtH: s.hurt.stand.h, walkF: s.walkF, throwRange: s.throwRange }; })(),
```

`debug.ts:16`：`RULES.pushHalf` → `statsOf(f).pushHalf`（`import { statsOf } from '@arena/sim'`）。

- [ ] **Step 4: 通过；全仓测试**

Run: `pnpm vitest run > .superpowers/p4b-t7.log 2>&1; tail -5 .superpowers/p4b-t7.log`
Expected: 全部 PASS。若 brain 沙箱的观测序列化有快照（`grep -rn "toMatchSnapshot" packages/ai-runtime/test`），新增的 `body` 字段会改变快照：这是预期变化，用 `-u` 更新**这些**快照，并在提交说明里写明。

- [ ] **Step 5: 提交**

```bash
git add packages/ai-runtime packages/render
git commit -m "feat(ai-runtime,render): observations carry each side's body and derived stats; debug push box follows body"
```

---

### Task 8: 给模型的文档；AI 题拒绝改体型

**Files:**
- Modify: `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（在 `### 4.7` 一节之后、`## 5.` 之前加 `### 4.8 体型与可选骨骼`）、`packages/agent-kit/src/spec-sections.ts:13,40-45`、`packages/agent-kit/src/submit.ts:103-130`
- Test: `packages/agent-kit/test/spec-sections.test.ts`（或现有对应测试文件）、`packages/agent-kit/test/submit-ai-body.test.ts`

**Interfaces:**
- Consumes: Task 1 `toBody`、`isStandardBody`、`validateManifest`
- Produces: `arena_get_spec` 的 `pack` 节含 4.8；`skeleton` 节说明可选骨骼与体型缩放；AI 题报名在 manifest 带非标准 body 时报 `bad_input`

- [ ] **Step 1: 写失败的测试**

```ts
// 加到 spec-sections 的测试文件里（grep -rln "specSection\|SPEC_SECTIONS" packages/agent-kit/test）
it('pack 节讲体型；skeleton 节列出可选骨骼', () => {
  const pack = specSection(REPO, 'pack');
  expect(pack).toContain('### 4.8 体型与可选骨骼');
  expect(pack).toMatch(/height.*0\.85.*1\.20/s);
  const sk = specSection(REPO, 'skeleton');
  expect(sk).toContain('tail_tip');
  expect(sk).toContain('可选');
});
```

```ts
// packages/agent-kit/test/submit-ai-body.test.ts —— 照现有 AI 报名测试的搭建方式（grep -rln "submitAi\|kind: 'ai'" packages/agent-kit/test）
// 在 AI 工作区的 fighters/mirror/manifest.json 写入 { ..., "body": { "height": 1.2 } }，调用报名：
//   expect(...).rejects.toMatchObject({ code: 'bad_input', message: expect.stringMatching(/体型/) })
// 写入 { "body": { "height": 1 } }（等于标准）：报名照常成功
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test`
Expected: 新增的三条 FAIL。

- [ ] **Step 3: 实现**

规格文档 `### 4.8 体型与可选骨骼`（中文，写给模型看）：

```markdown
### 4.8 体型与可选骨骼

`manifest.json` 可以写 `body`：

| 字段 | 范围 | 步长 | 缺省 | 作用 |
|---|---|---|---|---|
| `height` | 0.85 – 1.20 | 0.05 | 1 | 整体身高 |
| `arm` | 0.85 – 1.15 | 0.05 | 1 | 手臂长 |
| `leg` | 0.85 – 1.15 | 0.05 | 1 | 腿长 |
| `wings` | true / false | — | false | 带翅膀骨骼 `wing_L` / `wing_L_tip` / `wing_R` / `wing_R_tip` |
| `tail` | true / false | — | false | 带尾巴骨骼 `tail_1` – `tail_3` / `tail_tip` |

- 构建时骨架按 body 缩放（手臂以肩为原点、腿段按比例且上身随之抬升、最后整体乘身高），骨架依然锁定：只能通过 body 改体型。
- 体型改变公共属性：身高越大，受击框越大、走路冲刺越慢、投技越远；腿越长走得稍快。手和腿越长，招式的攻击距离越远，最小帧数和成本随之上涨（见第 5 节）。
- 体型偏离标准要从预算扣点，变大变小都扣（系数见 `arena_get_spec balance` 的 `cost.body`）。
- 翅膀、尾巴可以作为招式的攻击部位（`attackParts`），判定和成本照常计算；它们不算进受击框。带翅膀不能飞。
```

`spec-sections.ts`：`pack` 的 headings 加 `'### 4.8'`；`skeleton()` 的说明文字改为：

```ts
  return [`骨架 ${s.id}，单位 ${s.units}；上 ${s.up}，前 ${s.forward}，左 ${s.left}。骨架是锁定的：不能增删骨骼、不能直接改骨骼位置；体型只能通过 manifest.json 的 body 改（见 pack 节 4.8），下表是标准体型。标"可选"的骨骼只在 body.wings / body.tail 为 true 时出现，且必须整组出现。`, '', '| 骨骼 | 父骨骼 | 头部 | 尾部 | 可选 |', '|---|---|---|---|---|', ...rows].join('\n');
```

（`rows` 每行末尾加 `| ${b.group ? `可选（${b.group}）` : ''} |`，类型里加 `group?: string`；章节标题 `'标准骨架：26 根骨骼…'` 改为 `'标准骨架：26 根骨骼 + 8 根可选骨骼、父子关系、坐标约定'`。）

`submit.ts` 的 AI 报名函数里，复制完 `manifest.json` 之后：

```ts
  const man = existsSync(join(clean, 'manifest.json')) ? validateManifest(JSON.parse(readFileSync(join(clean, 'manifest.json'), 'utf8'))) : null;
  if (man?.manifest?.body && !isStandardBody(toBody(man.manifest.body))) {
    throw new KitError('bad_input', '本题角色是公共的：manifest.json 里不能改体型（body）。删掉 body 或把它改回标准值再报名');
  }
```

- [ ] **Step 4: 通过；全仓测试**

Run: `pnpm vitest run > .superpowers/p4b-t8.log 2>&1; tail -5 .superpowers/p4b-t8.log`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md packages/agent-kit
git commit -m "docs(agent-kit): spec 4.8 body shape and optional bones; AI-only submissions refuse a changed body"
```

---

### Task 9: 体型成本标定（成对对照）

**Files:**
- Create: `packages/balance/src/body.ts`、`docs/balance/bal-2-body.md`
- Modify: `packages/balance/src/cli.ts`（加 `body` 子命令）、`packages/spec/src/balance.ts`（写入标定后的 `BAL_2.cost.body`）
- Test: `packages/balance/test/body.test.ts`

**Interfaces:**
- Consumes: Task 2 `BAL_2`；Task 1 `toBody`、`Body`；现有 `randomGenome`、`fitBudget`、`evaluate`、`packOf`（`genome.ts`）、`planPairs`、`runJobs`、`scoreFor`
- Produces:
  - `BODY_CASES: { id: string; body: Body }[]`（14 种）
  - `scaleGenome(g: Genome, body: Body): Genome`：合成几何按体型放大（`y < 600` 的招按腿 `h × l`，其余按手 `h × a`；`y` 乘 `h`；`spawn` 同理）
  - `bodyProbe(o: { bal: BalanceParams; count: number; seed: number; workers: number; startXs: number[]; repeats: number }): Promise<{ id: string; body: Body; mean: number; games: number }[]>`
  - CLI：`pnpm balance body [--bal bal-2] [--count 40] [--workers N]`，打印每种体型的胜率并写 `docs/balance/bal-2-body.md` 的数据表

**方法（写进 `bal-2-body.md`）：** 每个随机招式基因做两份：标准体型版、目标体型版（几何按体型放大、`frames.body = body`，用 `fitBudget` 在 bal-2 下压进预算——体型成本会让它压掉一部分伤害）。两份互打（双方都用 `generic:balanced`，起点 1500 / 2500，各 2 次，左右各一边），目标体型版的得分率按基因等权平均。成对设计只留下体型本身的影响。验收：14 种体型的平均得分率都在 45%–55%。

- [ ] **Step 1: 写失败的测试**

```ts
// packages/balance/test/body.test.ts
import { describe, it, expect } from 'vitest';
import { BAL_2, STANDARD_BODY, toBody } from '@arena/spec';
import { BODY_CASES, scaleGenome } from '../src/body';
import { randomGenome } from '../src/genome';

describe('体型标定', () => {
  it('14 种体型：6 个单旋钮极端 + 8 个三旋钮角', () => {
    expect(BODY_CASES).toHaveLength(14);
    expect(BODY_CASES.map(c => c.id)).toContain('h1200-a1150-l850');
    expect(BODY_CASES.every(c => c.body.height !== 1000 || c.body.arm !== 1000 || c.body.leg !== 1000)).toBe(true);
  });
  it('标准体型不改几何；身高 1.2、手 1.15：高位招的 reach 乘 1.38', () => {
    const g = randomGenome(7, BAL_2);
    expect(scaleGenome(g, STANDARD_BODY)).toEqual(g);
    const s = scaleGenome(g, toBody({ height: 1.2, arm: 1.15 }));
    const hi = Object.keys(g).find(k => g[k as keyof typeof g]!.geo.y >= 600) as keyof typeof g;
    expect(s[hi]!.geo.reach).toBe(Math.trunc(g[hi]!.geo.reach * 1380 / 1000));
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/balance/test/body.test.ts`
Expected: FAIL，找不到 `../src/body`。

- [ ] **Step 3: 实现**

```ts
// packages/balance/src/body.ts
import { mixSeed } from '@arena/ai-runtime';
import { planPairs, runJobs, type BatchEntrant } from '@arena/harness';
import { compileMoves, toBody, type BalanceParams, type Body, type CompiledFighter, bodyStats } from '@arena/spec';
import { fitBudget, packOf, randomGenome, type Genome } from './genome';
import { scoreFor } from './probe';

const K = [850, 1200] as const;
export const BODY_CASES: { id: string; body: Body }[] = (() => {
  const id = (b: Body) => `h${b.height}-a${b.arm}-l${b.leg}`;
  const out: Body[] = [
    toBody({ height: 0.85 }), toBody({ height: 1.2 }), toBody({ arm: 0.85 }), toBody({ arm: 1.15 }), toBody({ leg: 0.85 }), toBody({ leg: 1.15 }),
  ];
  for (const h of K) for (const a of [850, 1150]) for (const l of [850, 1150]) out.push({ height: h, arm: a, leg: l, wings: false, tail: false });
  return out.map(body => ({ id: id(body), body }));
})();

const t = (v: number, k: number) => Math.trunc((v * k) / 1000);
export function scaleGenome(g: Genome, b: Body): Genome {
  const out = structuredClone(g);
  for (const src of Object.values(out)) {
    if (!src) continue;
    const limb = src.geo.y < 600 ? b.leg : b.arm;
    const k = t(b.height, limb);
    src.geo.reach = t(src.geo.reach, k);
    src.geo.y = t(src.geo.y, b.height);
    if (src.geo.spawn) src.geo.spawn = { x: t(src.geo.spawn.x, k), y: t(src.geo.spawn.y, b.height) };
  }
  return out;
}

/** 先按体型放大几何，再在 bal 下（含体型成本）压进预算 */
function fighterWith(id: string, g: Genome, body: Body, bal: BalanceParams): CompiledFighter | null {
  const fit = fitBudget(g, bal, body);
  if (!fit) return null;
  const { moves, frames } = packOf(fit, bal);
  return { id, moves: compileMoves(moves.moves, frames.moves), body, stats: bodyStats(body) };
}
```

`genome.ts` 改动（体型成本要参与"压进预算"）：

```ts
import { isStandardBody, STANDARD_BODY, type Body } from '@arena/spec';

export function evaluate(g: Genome, bal: BalanceParams, body: Body = STANDARD_BODY) {
  const p = packOf(g, bal);
  const frames = isStandardBody(body) ? p.frames : { ...p.frames, body };
  return { ...p, report: validateFighter(p.moves, frames, bal) };
}

export function fitBudget(g: Genome, bal: BalanceParams, body: Body = STANDARD_BODY): Genome | null {
  const cur = structuredClone(g);
  for (let i = 0; i < 300; i++) {
    const { report } = evaluate(cur, bal, body);
    // ……其余与原函数相同
```

（现有调用 `evaluate(g, bal)`、`fitBudget(g, bal)` 不传 body，行为不变；`import` 里去掉本文件没用到的 `evaluate`。）

`bodyProbe`：

```ts
export async function bodyProbe(o: { bal: BalanceParams; count: number; seed: number; workers: number; startXs: number[]; repeats: number; cases?: typeof BODY_CASES }) {
  const cases = o.cases ?? BODY_CASES;
  const pairs: [BatchEntrant, BatchEntrant][] = [];
  const meta: { caseId: string; a: string; b: string }[] = [];
  for (let i = 0; i < o.count; i++) {
    const g = randomGenome(mixSeed(o.seed, 2000 + i), o.bal);
    const std = fighterWith(`g${i}-std`, g, toBody(undefined), o.bal);
    if (!std) continue;
    for (const c of cases) {
      const big = fighterWith(`g${i}-${c.id}`, scaleGenome(g, c.body), c.body, o.bal);
      if (!big) continue;
      const e = (f: CompiledFighter): BatchEntrant => ({ key: f.id, dir: '', brain: 'generic:balanced', inline: { fighter: f } });
      pairs.push([e(big), e(std)]);
      meta.push({ caseId: c.id, a: big.id, b: std.id });
    }
  }
  const jobs = planPairs(pairs, { startXs: o.startXs, repeats: o.repeats, seed: o.seed, balance: o.bal.version });
  const res = await runJobs(jobs, { workers: o.workers });
  return cases.map(c => {
    const ms = meta.filter(m => m.caseId === c.id).map(m => scoreFor(res, m.a, m.b)).filter(s => s.games > 0);
    return { id: c.id, body: c.body, games: ms.reduce((a, s) => a + s.games, 0), mean: ms.reduce((a, s) => a + s.score / s.games, 0) / Math.max(1, ms.length) };
  });
}
```

`cli.ts` 加 `body` 子命令：解析 `--bal`（缺省 `bal-2`）、`--count`（40）、`--workers`（`os.availableParallelism() - 1`）、`--seed`（20261130），调用 `bodyProbe({ startXs: [1500, 2500], repeats: 2, ... })`，按 `mean` 打印 `id  mean  games  ✓/✗（45%–55%）`，全部 ✓ 时退出码 0，否则 1。

- [ ] **Step 4: 单元测试通过**

Run: `pnpm vitest run packages/balance`
Expected: PASS。

- [ ] **Step 5: 标定（本地计算，不花钱）**

Run: `pnpm balance body --count 40 > .superpowers/p4b-body-r1.log 2>&1; tail -20 .superpowers/p4b-body-r1.log`

按单旋钮的 6 个极端调系数，每轮只动越界的那几项：
- 某个"变大"极端（如 `h1200-a1000-l1000`）的得分率 > 55%：对应的 `…Up` 系数 +4；< 45%：−4（不低于 0）。
- "变小"极端同理调 `…Down`。
- 改 `packages/spec/src/balance.ts` 的 `BAL_2.cost.body`，重跑，最多 8 轮。
- 6 个单旋钮极端都在区间内后，看 8 个角：若有角越界，再按它偏离方向把涉及的三个系数各 ±2，重跑。

Expected: 14 种体型都在 45%–55%，退出码 0。**若某个体型在系数已为 0 时仍 < 45%（体型本身太弱，降成本也救不回来），停下，不再调，把数据写进 `bal-2-body.md` 并作为 Ruling 记账，交给用户决定（例如放宽该旋钮的范围下限）。**

- [ ] **Step 6: 写标定记录并提交**

`docs/balance/bal-2-body.md`：方法（上文"方法"一段）、每轮系数与 14 行结果表、最终系数、未达标项（如有）。更新 `packages/spec/test/body-validate.test.ts` 里断言 `BAL_2.cost.body` 的期望为最终系数，以及 `bodyCost` 那条 `4 * 8` 的期望。

Run: `pnpm vitest run > .superpowers/p4b-t9.log 2>&1; tail -5 .superpowers/p4b-t9.log`
Expected: 全部 PASS。

```bash
git add packages/balance packages/spec/src/balance.ts packages/spec/test/body-validate.test.ts docs/balance/bal-2-body.md
git commit -m "feat(balance): paired body-cost calibration (14 body cases vs standard twins) and calibrated bal-2 body coefficients"
```

---

### Task 10: 赛季切换：rules-0.4 / bal-2 生效，旧回放兼容

**Files:**
- Modify: `packages/spec/src/balance.ts:88-91`、`packages/sim/src/replay.ts:8,44-46`、`packages/bake/test/integration/build.test.ts`（bodytail 用例改回无错误）、`docs/specs/2026-11-30-p4b-body-shape-design.md` 第 7 节（`bal-1` → `bal-2`）、`eval/README.md`（加一节"赛季"）
- Test: `packages/sim/test/replay-compat.test.ts`

**Interfaces:**
- Consumes: Task 3 `statsOf`；Task 1 `isStandardBody`、`STANDARD_BODY`
- Produces: `RULES_VERSION = 'rules-0.4'`；`COMPATIBLE_RULES = ['rules-0.3', 'rules-0.4']`；`ACTIVE_BALANCE = BAL_2`

- [ ] **Step 1: 写失败的测试**

```ts
// packages/sim/test/replay-compat.test.ts
import { describe, it, expect } from 'vitest';
import { bodyStats, toBody } from '@arena/spec';
import { playReplay, runMatch, RULES_VERSION } from '../src';
import { testFighter } from './helpers';

const idle = () => [{ dir: 5, buttons: 0 }, { dir: 5, buttons: 0 }] as const;

describe('赛季切换', () => {
  it('新回放标 rules-0.4', () => {
    expect(RULES_VERSION).toBe('rules-0.4');
    expect(runMatch(testFighter('a'), testFighter('b'), idle, { maxFrames: 120 }).replay.rules).toBe('rules-0.4');
  });
  it('rules-0.3 的回放：双方标准体型时照常重放，检查点一致', () => {
    const a = testFighter('a'), b = testFighter('b');
    const { replay } = runMatch(a, b, idle, { maxFrames: 600 });
    const old = { ...replay, rules: 'rules-0.3' };
    expect(playReplay(a, b, old).checkpoints).toEqual(replay.checkpoints);
  });
  it('rules-0.3 的回放配带体型的角色：拒绝', () => {
    const body = toBody({ tail: true });
    const t = { ...testFighter('t'), body, stats: bodyStats(body) };
    const { replay } = runMatch(t, testFighter('b'), idle, { maxFrames: 120 });
    expect(() => playReplay(t, testFighter('b'), { ...replay, rules: 'rules-0.3' })).toThrow(/rules-0\.3.*体型/);
  });
  it('未知规则版本：拒绝', () => {
    const { replay } = runMatch(testFighter('a'), testFighter('b'), idle, { maxFrames: 60 });
    expect(() => playReplay(testFighter('a'), testFighter('b'), { ...replay, rules: 'rules-0.2' })).toThrow(/不一致|不支持/);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/sim/test/replay-compat.test.ts`
Expected: FAIL（版本仍是 rules-0.3）。

- [ ] **Step 3: 实现**

`replay.ts`：

```ts
export const RULES_VERSION = 'rules-0.4';
/** rules-0.4 只是把公共属性改成随体型推出；标准体型下与 rules-0.3 逐帧相同 */
export const COMPATIBLE_RULES = ['rules-0.3', 'rules-0.4'] as const;

export function playReplay(p1: CompiledFighter, p2: CompiledFighter, r: Replay): { world: World; checkpoints: string[] } {
  if (!(COMPATIBLE_RULES as readonly string[]).includes(r.rules)) throw new Error(`回放的规则版本 ${r.rules} 与当前版本 ${RULES_VERSION} 不一致（支持 ${COMPATIBLE_RULES.join('、')}）`);
  if (r.rules === 'rules-0.3' && [p1, p2].some(f => !isStandardBody(f.body ?? STANDARD_BODY))) throw new Error('rules-0.3 的回放只能配标准体型的角色（那时还没有体型）');
  // ……其余不变
```

`index.ts` 导出 `COMPATIBLE_RULES`。`balance.ts`：`export const ACTIVE_BALANCE: BalanceParams = BAL_2;`，注释改为"当前生效：bal-2（bal-0 + 体型成本，见 docs/balance/bal-2-body.md）"。

- [ ] **Step 4: 跑全仓，修正写死的旧版本号**

Run: `pnpm vitest run > .superpowers/p4b-t10.log 2>&1; grep -E "FAIL|✗|×" .superpowers/p4b-t10.log | head -40`

对每个失败：
- 断言"当前生效版本"的（例如 `expect(r.balanceVersion).toBe('bal-0')`、`expect(rec.rules).toBe('rules-0.3')`，且该值来自当前代码产出）：改为 `BALANCE_VERSION` / `RULES_VERSION` 常量。
- 作为**数据**写死在夹具里的旧版本（例如 publish、board-model 测试里构造的旧回放 `rules: 'rules-0.3'`）：不改。
- 其他失败：按 systematic-debugging 查原因，不许改快照凑过。

Expected: 全部 PASS，`determinism.test.ts` 快照不变。

`build.test.ts` 的 bodytail 用例：把"恰好只有 `frames.json#body` 一条错误"改回 `expect(r.errors).toEqual([]); expect(r.ok).toBe(true);`，再跑 `pnpm test:blender -- packages/bake/test/integration/build.test.ts`，Expected: PASS。

- [ ] **Step 5: 核对全部已发布回放（旧回放逐帧一致）**

在主检出的战役目录上对每场比赛跑 `pnpm fight verify`（worktree 里执行，读 `E:/arena-runs` 的比赛文件，只读）：

```bash
for f in /e/arena-runs/runs/campaigns/p3d-mirror/tournament-own/matches/*.json; do pnpm -s fight verify "$f" || echo "BAD $f"; done > .superpowers/p4b-verify-p3d.log 2>&1
grep -c "✓" .superpowers/p4b-verify-p3d.log; grep "BAD\|✗" .superpowers/p4b-verify-p3d.log | head
```

p2-first 的比赛文件在 `E:/fightinggame/runs/campaigns/p2-first/tournament-*/matches/`（若路径不同：`ls -d /e/fightinggame/runs/campaigns/p2-first/tournament-*`），同样跑一遍写 `p4b-verify-p2.log`。

Expected: p3d-mirror 540 个 ✓、0 个 BAD；p2-first 全部 ✓、0 个 BAD。有 BAD 就停下排查，这说明标准体型的行为变了。

- [ ] **Step 6: 文档并提交**

`eval/README.md` 加一节：

```markdown
## 赛季

- **rules-0.3 / bal-0**：p2-first、p3d-mirror。
- **rules-0.4 / bal-2**（P4b 起）：角色可以改体型（manifest.json 的 body）、带翅膀尾巴；受击框、推挤、走路冲刺、投技距离随体型推出，体型从预算扣点。标准体型下与 rules-0.3 逐帧相同，旧回放照常重放。
- 跨赛季的分数不可比：排行榜按战役分开，不混排。
```

设计文档第 7 节 `bal-1` 改为 `bal-2`（并注明原因：`bal-1` 名字已被 P1d 的一次未采用校准占用）。

```bash
git add packages docs/specs/2026-11-30-p4b-body-shape-design.md eval/README.md
git commit -m "feat: season rules-0.4 / bal-2 — body shapes live; rules-0.3 replays still play when both fighters are standard"
```

---

### Task 11: 构建镜像与端到端验收

**Files:**
- Modify: 无产品代码（只跑命令；若发现缺陷按 TDD 修）
- Test: `packages/agent-kit/test/integration/container-build.test.ts`（加用例）

- [ ] **Step 1: 停下问用户：重建 Docker 构建镜像**

镜像 `arena-build:4.5.10` 里拷贝了 `packages/`，Python 骨架代码改了必须重建。`pnpm docker:image` 用本地缓存的 Blender 包（不重新下载），但镜像内 `pnpm install --frozen-lockfile` 会从 npm 拉依赖。**按"下载前先问"的约束，向用户说明后等待同意**，同意后：

Run: `pnpm docker:image > .superpowers/p4b-image.log 2>&1; tail -5 .superpowers/p4b-image.log`
Expected: 镜像构建成功。

- [ ] **Step 2: 写失败的容器构建测试**

`container-build.test.ts` 加一条：用容器模式构建 `packages/bake/test/integration/bodytail`，断言 `ok === true`、`frames.json` 的 `body.tail === true`。

Run: `pnpm test:blender -- packages/agent-kit/test/integration/container-build.test.ts`
Expected: 新镜像下 PASS（旧镜像下会 FAIL：骨架不认 body——如果 Step 1 之前先跑，可以看到 RED）。

- [ ] **Step 3: 体型角色上场对打**

```bash
pnpm fight match <mini 构建产物目录> <bodytail 构建产物目录> --out .superpowers/p4b-match.json
pnpm fight verify .superpowers/p4b-match.json
```

（`pnpm fight match` 的参数以 `pnpm fight` 打印的用法为准；构建产物目录用 Task 6 集成测试的 `outDir`，或用 `pnpm --filter @arena/bake exec tsx src/cli.ts build <角色目录> <输出目录>` 单独构建。）

Expected: 比赛正常结束、无出错；`verify` 打印 ✓。

- [ ] **Step 4: 全仓测试 + 类型检查 + Blender 集成测试**

Run: `pnpm vitest run > .superpowers/p4b-final.log 2>&1; tail -5 .superpowers/p4b-final.log; pnpm typecheck; pnpm test:blender > .superpowers/p4b-blender.log 2>&1; tail -5 .superpowers/p4b-blender.log`
Expected: 全部 PASS，类型检查无错误。

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/test/integration/container-build.test.ts
git commit -m "test: container build and a match with a body-shaped, tailed fighter"
```

画面上的验收（回放页里大个子 / 尾巴角色的样子）放到第一个 rules-0.4 战役：那需要付费跑模型，另行估算、征得同意。
