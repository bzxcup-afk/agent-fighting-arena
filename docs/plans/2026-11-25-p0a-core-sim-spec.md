# P0a 规则内核与角色协议 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用纯 TypeScript 实现确定性的 2.5D 格斗规则内核（`@arena/sim`）和角色包协议、平衡校验器（`@arena/spec`），全部在 Node 中用单元测试驱动，不依赖 Blender 或渲染层。

**Architecture:** 采用 pnpm 单仓库，包含两个包。
- `@arena/spec`：定义 `moves.json`（玩法数据）和 `frames.json`（烘焙帧表）的类型与 Schema，实现最小帧数公式、预算计算、无限连检查、校验器，并提供合成测试角色。
- `@arena/sim`：只依赖 spec 的类型，以 60Hz 整数逻辑帧推进对局，运行时只查烘焙好的整数帧表。P0b（Blender 与烘焙）和 P0c（Babylon 渲染）都会基于本计划确定的接口来开发。

**Tech Stack:** Node 24、pnpm 11、TypeScript 5（strict）、Vitest 3、Zod 3。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（重点是 §3 擂台规则、§4.2–4.4 协议与烘焙、§5 平衡）

## P0 的拆分

v0.3 第 10 节定义的 P0 包含三个相互独立、各自可测的部分，所以拆成三份计划，按顺序执行：

| 计划 | 内容 | 依赖 |
|---|---|---|
| **P0a（本计划）** | `spec` + `sim`：规则、协议、校验、确定性、回放 | 无 |
| P0b | `blender-kit`（模板、`arena_kit`、默认通用动作、默认人偶）+ `bake`（GLB → `frames.json`）+ 两个示例角色的 `build.py` | P0a 的 `BakedMove` / `FramesFile` 格式 |
| P0c | `render`（Babylon 加载 GLB、按模拟帧驱动、特效、HUD、调试层）+ 本地键盘双人对战 | P0a 的 `World` / `step`，P0b 的 GLB |

P0b 和 P0c 的计划在 P0a 完成之后再写，那时它们依赖的接口已经固定，并且经过了测试。

## Global Constraints

- Node ≥ 24，pnpm 11，TypeScript `strict: true`。
- `@arena/sim` **只允许整数运算**：不用 `Math.random`、`Date`、`performance`，不用浮点常数；整数除法一律使用 `idiv`。
- `@arena/sim` 和 `@arena/spec` 不得依赖任何渲染库或 Blender。
- 长度单位为 u（1 m = 1000 u），逻辑帧率为 60 帧/秒。
- 版本号：`specVersion` 固定为 `'0.3'`，平衡版本为 `'bal-0'`，规则版本为 `'rules-0.3'`。
- 面向参赛模型的校验错误一律用中文，路径格式为 `<文件名>#<JSON 路径>`，例如 `frames.json#moves.5H.startup`。
- 招式槽位固定为：`5L 5H 2L j.H`（必填）、`5SP 6SP 2SP`（可选）、`super`（可选）。
- spec 中没有给出、由本计划定下的数值（推挤框垂直阈值 600 u、跳跃初速 140 和重力 7、浮空初速 100 / 70、落地硬直 3 帧、投技收招 20 帧等）统一写在 `packages/sim/src/rules.ts`，属于规则版本 `rules-0.3` 的一部分。

## Review Focus

下面五种输入或失败情形，spec 隐含要求了，但很容易漏测。对应的测试已经加进负责该部分代码的任务里：

1. **同一帧里打击和投技同时生效**时，打击优先：被打中的一方投技作废。测试在 Task 13。
2. **打击停顿期间按下的键**要被缓冲，停顿结束后照常生效（取消必杀依赖这一点）。测试在 Task 10。
3. **防守方背靠墙被打**时，击退距离转移到攻方身上，攻方被推开，不能出现贴墙无限压制。测试在 Task 9。
4. **飞行道具的施放者在生成帧之前被打断**时，不生成飞行道具。测试在 Task 11。
5. **跳过对手头顶落地后**，双方朝向自动翻转，方向输入也按新的朝向解释。测试在 Task 8。

---

## 文件结构

```
E:\fightinggame\
  package.json  pnpm-workspace.yaml  tsconfig.base.json  tsconfig.json  vitest.config.ts  .gitignore
  packages/spec/
    package.json
    src/index.ts       导出入口（SPEC_VERSION 及各模块）
    src/slots.ts       槽位常量与判定
    src/types.ts       MoveDef / BakedMove / CompiledMove 等类型
    src/schema.ts      Zod Schema（moves.json / frames.json）
    src/balance.ts     LIMITS、minFrames、frameAdvantage、moveCost
    src/compile.ts     compileMoves：合并玩法数据与帧表
    src/testing.ts     合成测试角色（bakeFor / DUMMY_MOVES / makeTestFighter）
    src/combo.ts       findInfiniteCombo
    src/validate.ts    validateFighter / compileFighter
    test/*.test.ts
  packages/sim/
    package.json
    src/rules.ts       规则数值表
    src/math.ts        idiv / clamp / share
    src/input.ts       输入：方向镜像、按键缓冲、冲刺识别
    src/types.ts       Mode / Fighter / Projectile / World / SimEvent
    src/fighter.ts     setMode / toNeutral / startMove / gain 等
    src/world.ts       createWorld / startRound
    src/geometry.ts    受击区、圆与盒相交、受击延伸
    src/tick.ts        计时器与状态迁移
    src/act.ts         读取输入、发起动作
    src/motion.ts      位移、重力、推挤、墙、朝向
    src/combat.ts      命中收集与结算
    src/projectile.ts  飞行道具
    src/throw.ts       投技与拆投
    src/round.ts       回合与比赛结算
    src/hash.ts        状态哈希
    src/replay.ts      录制与回放
    src/step.ts        单帧推进的编排
    src/index.ts       导出入口
    test/helpers.ts  test/*.test.ts
```

---

### Task 1: 单仓库脚手架与 git 初始化

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`
- Create: `packages/spec/package.json`, `packages/spec/src/index.ts`, `packages/spec/test/version.test.ts`
- Create: `packages/sim/package.json`

**Interfaces:**
- Produces: `SPEC_VERSION = '0.3'`（`@arena/spec`）；命令 `pnpm test`、`pnpm typecheck`。

- [ ] **Step 1: 初始化 git**

```bash
cd /e/fightinggame && git init && git checkout -b main
```

- [ ] **Step 2: 写根配置文件**

`package.json`:
```json
{
  "name": "agent-fighting-arena",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@11.1.1",
  "engines": { "node": ">=24" },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc -p tsconfig.json"
  },
  "devDependencies": {
    "typescript": "^5.6.0",
    "vitest": "^3.2.0"
  }
}
```

`pnpm-workspace.yaml`:
```yaml
packages:
  - packages/*
onlyBuiltDependencies:
  - esbuild
```

`tsconfig.base.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noEmit": true,
    "allowImportingTsExtensions": true,
    "isolatedModules": true,
    "skipLibCheck": true
  }
}
```

`tsconfig.json`:
```json
{
  "extends": "./tsconfig.base.json",
  "include": ["packages/*/src/**/*.ts", "packages/*/test/**/*.ts", "vitest.config.ts"]
}
```

`vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['packages/*/test/**/*.test.ts'] },
});
```

`.gitignore`:
```
node_modules/
dist/
coverage/
*.log
```

- [ ] **Step 3: 写两个包的 package.json**

`packages/spec/package.json`:
```json
{
  "name": "@arena/spec",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts", "./testing": "./src/testing.ts" },
  "dependencies": { "zod": "^3.25.0" }
}
```

`packages/sim/package.json`:
```json
{
  "name": "@arena/sim",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "dependencies": { "@arena/spec": "workspace:*" }
}
```

- [ ] **Step 4: 先写失败测试**

`packages/spec/test/version.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { SPEC_VERSION } from '../src/index';

describe('spec 版本', () => {
  it('固定为 0.3', () => {
    expect(SPEC_VERSION).toBe('0.3');
  });
});
```

- [ ] **Step 5: 安装依赖并运行，确认失败**

Run: `pnpm install && pnpm test`
Expected: FAIL，提示无法解析 `../src/index`。

- [ ] **Step 6: 写实现**

`packages/spec/src/index.ts`:
```ts
export const SPEC_VERSION = '0.3' as const;
```

- [ ] **Step 7: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 1 个测试 PASS；tsc 无报错。

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "chore: scaffold pnpm monorepo with spec and sim packages

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: 槽位、类型与 Schema（`@arena/spec`）

**Files:**
- Create: `packages/spec/src/slots.ts`, `packages/spec/src/types.ts`, `packages/spec/src/schema.ts`
- Modify: `packages/spec/src/index.ts`
- Test: `packages/spec/test/schema.test.ts`

**Interfaces:**
- Produces:
  - `NORMAL_SLOTS`、`SPECIAL_SLOTS`、`ALL_SLOTS`、`type Slot`、`isNormal(s)`、`isSpecial(s)`
  - 类型 `Guard`、`Knockdown`、`CancelTarget`、`AttackPart`、`Invuln`、`StrikeData`、`MoveDef`、`BlockType`、`MovesFile`、`Circle`、`BakedMove`、`FramesFile`、`CompiledMove`、`CompiledFighter`
  - `movesFileSchema`、`framesFileSchema`（Zod）

- [ ] **Step 1: 写失败测试**

`packages/spec/test/schema.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { movesFileSchema, framesFileSchema } from '../src/schema';
import { isNormal, isSpecial, ALL_SLOTS } from '../src/slots';

const strike = {
  block: 'strike', attackParts: [{ from: 'foreArm_R', to: 'hand_R', radius: 100 }],
  damage: 40, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1,
};

describe('槽位', () => {
  it('共 8 个槽位，普通技与必杀可区分', () => {
    expect(ALL_SLOTS).toEqual(['5L', '5H', '2L', 'j.H', '5SP', '6SP', '2SP', 'super']);
    expect(isNormal('j.H')).toBe(true);
    expect(isSpecial('6SP')).toBe(true);
    expect(isSpecial('super')).toBe(false);
  });
});

describe('moves.json Schema', () => {
  it('接受合法的打击招式', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5L': strike } });
    expect(r.success).toBe(true);
  });
  it('拒绝非法段位，并给出路径', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5L': { ...strike, guard: 'middle' } } });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]!.path).toEqual(['moves', '5L', 'guard']);
  });
  it('拒绝未知字段（strict）', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5L': { ...strike, laser: true } } });
    expect(r.success).toBe(false);
  });
  it('飞行道具积木必须带 projectile 参数', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5SP': { ...strike, block: 'projectile' } } });
    expect(r.success).toBe(false);
  });
  it('拒绝未知槽位', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5M': strike } });
    expect(r.success).toBe(false);
  });
});

describe('frames.json Schema', () => {
  it('接受合法的烘焙帧表', () => {
    const r = framesFileSchema.safeParse({
      specVersion: '0.3', glbHash: 'abc',
      moves: { '5L': { startup: 8, active: 1, recovery: 12, hit: [[{ x: 600, y: 1300, r: 100 }]], hurtExt: [], lEff: 700, windup: { angleDeg: 40, travel: 200 } } },
    });
    expect(r.success).toBe(true);
  });
  it('拒绝非整数坐标', () => {
    const r = framesFileSchema.safeParse({
      specVersion: '0.3', glbHash: 'abc',
      moves: { '5L': { startup: 8, active: 1, recovery: 12, hit: [[{ x: 600.5, y: 1300, r: 100 }]], hurtExt: [], lEff: 700, windup: { angleDeg: 40, travel: 200 } } },
    });
    expect(r.success).toBe(false);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/spec/test/schema.test.ts`
Expected: FAIL，提示无法解析 `../src/schema`。

- [ ] **Step 3: 写 `slots.ts`**

```ts
export const NORMAL_SLOTS = ['5L', '5H', '2L', 'j.H'] as const;
export const SPECIAL_SLOTS = ['5SP', '6SP', '2SP'] as const;
export type NormalSlot = (typeof NORMAL_SLOTS)[number];
export type SpecialSlot = (typeof SPECIAL_SLOTS)[number];
export type Slot = NormalSlot | SpecialSlot | 'super';
export const ALL_SLOTS: readonly Slot[] = [...NORMAL_SLOTS, ...SPECIAL_SLOTS, 'super'];

export const isNormal = (s: Slot): s is NormalSlot => (NORMAL_SLOTS as readonly string[]).includes(s);
export const isSpecial = (s: Slot): s is SpecialSlot => (SPECIAL_SLOTS as readonly string[]).includes(s);
```

- [ ] **Step 4: 写 `types.ts`**

```ts
import type { Slot } from './slots';

export type Guard = 'high' | 'mid' | 'low';
export type Knockdown = 'none' | 'soft' | 'hard' | 'launch';
export type CancelTarget = 'special' | 'super';

/** 攻击部位：从骨骼 from 到骨骼/挂点 to 的线段，带判定半径（u） */
export interface AttackPart { from: string; to: string; radius: number }
/** 无敌：kind=air 只对空中攻击无敌，kind=all 全身无敌；frames 从招式第 1 帧开始计 */
export interface Invuln { kind: 'air' | 'all'; frames: number }

export interface StrikeData {
  attackParts: AttackPart[];
  damage: number;
  hitstun: number;
  blockstun: number;
  guard: Guard;
  knockdown: Knockdown;
  pushback: number;
  juggle: number;
  cancel?: CancelTarget[];
  invuln?: Invuln;
}
export interface ProjectileParams { speed: number; radius: number; lifetime: number; hits: number }
export interface RushParams { distance: number; fromFrame: number; toFrame: number }
export interface AntiAirParams { rise: number }

export type MoveDef =
  | ({ block: 'strike' } & StrikeData)
  | ({ block: 'projectile'; projectile: ProjectileParams } & StrikeData)
  | ({ block: 'rush'; rush: RushParams } & StrikeData)
  | ({ block: 'anti_air'; antiAir: AntiAirParams } & StrikeData);
export type BlockType = MoveDef['block'];

export interface MovesFile { specVersion: '0.3'; moves: Partial<Record<Slot, MoveDef>> }

/** 整数圆，坐标以角色原点为基准、面朝右 */
export interface Circle { x: number; y: number; r: number }

/** 烘焙产物：招式第 f 帧（从 1 开始）。前摇 = 1..startup，生效 = startup+1..startup+active，其余为收招 */
export interface BakedMove {
  startup: number;
  active: number;
  recovery: number;
  /** 长度 = active；hit[k] 是第 startup+1+k 帧的攻击圆 */
  hit: Circle[][];
  /** 长度 = 总帧数；hurtExt[f-1] 是第 f 帧的受击延伸圆 */
  hurtExt: Circle[][];
  /** 胸口中心到攻击圆最远边缘的水平距离（u） */
  lEff: number;
  windup: { angleDeg: number; travel: number };
  /** 飞行道具：在第 frame 帧于 (x, y) 生成 */
  spawn?: { frame: number; x: number; y: number };
}
export interface FramesFile { specVersion: '0.3'; glbHash: string; moves: Partial<Record<Slot, BakedMove>> }

export type CompiledMove = MoveDef & BakedMove & { slot: Slot };
export interface CompiledFighter { id: string; moves: Partial<Record<Slot, CompiledMove>> }
```

- [ ] **Step 5: 写 `schema.ts`**

```ts
import { z } from 'zod';
import { ALL_SLOTS, type Slot } from './slots';

const int = z.number().int();
const nonneg = int.nonnegative();
const slotKey = z.enum(ALL_SLOTS as unknown as [Slot, ...Slot[]]);

const attackPart = z.object({ from: z.string().min(1), to: z.string().min(1), radius: int.min(20).max(400) }).strict();
const strike = {
  attackParts: z.array(attackPart).max(4),
  damage: int.min(1),
  hitstun: int.min(1).max(60),
  blockstun: int.min(1).max(40),
  guard: z.enum(['high', 'mid', 'low']),
  knockdown: z.enum(['none', 'soft', 'hard', 'launch']),
  pushback: nonneg.max(1500),
  juggle: nonneg.max(6),
  cancel: z.array(z.enum(['special', 'super'])).optional(),
  invuln: z.object({ kind: z.enum(['air', 'all']), frames: int.min(1) }).strict().optional(),
};

export const moveDefSchema = z.discriminatedUnion('block', [
  z.object({ block: z.literal('strike'), ...strike }).strict(),
  z.object({
    block: z.literal('projectile'), ...strike,
    projectile: z.object({ speed: int.min(20).max(150), radius: int.min(50).max(400), lifetime: int.min(1).max(120), hits: int.min(1).max(5) }).strict(),
  }).strict(),
  z.object({
    block: z.literal('rush'), ...strike,
    rush: z.object({ distance: int.min(500).max(3000), fromFrame: int.min(1), toFrame: int.min(1) }).strict(),
  }).strict(),
  z.object({
    block: z.literal('anti_air'), ...strike,
    antiAir: z.object({ rise: int.min(0).max(2000) }).strict(),
  }).strict(),
]);

export const movesFileSchema = z.object({
  specVersion: z.literal('0.3'),
  moves: z.record(slotKey, moveDefSchema),
}).strict();

const circle = z.object({ x: int, y: int, r: int.positive() }).strict();
export const bakedMoveSchema = z.object({
  startup: int.min(1),
  active: int.min(1),
  recovery: nonneg,
  hit: z.array(z.array(circle)),
  hurtExt: z.array(z.array(circle)),
  lEff: nonneg,
  windup: z.object({ angleDeg: z.number().nonnegative(), travel: nonneg }).strict(),
  spawn: z.object({ frame: int.min(1), x: int, y: int }).strict().optional(),
}).strict();

export const framesFileSchema = z.object({
  specVersion: z.literal('0.3'),
  glbHash: z.string(),
  moves: z.record(slotKey, bakedMoveSchema),
}).strict();
```

- [ ] **Step 6: 更新导出入口**

`packages/spec/src/index.ts`:
```ts
export const SPEC_VERSION = '0.3' as const;
export * from './slots';
export * from './types';
export * from './schema';
```

- [ ] **Step 7: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS，无类型错误。

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "feat(spec): slots, pack types and zod schemas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: 最小帧数、帧数优势与成本（`balance.ts`）

**Files:**
- Create: `packages/spec/src/balance.ts`
- Modify: `packages/spec/src/index.ts`（加一行导出）
- Test: `packages/spec/test/balance.test.ts`

**Interfaces:**
- Consumes: `Slot`、`isNormal`、`MoveDef`、`BakedMove`
- Produces:
  - `BALANCE_VERSION = 'bal-0'`
  - `LIMITS`、`type Limits`
  - `slotClass(slot): 'normal' | 'special' | 'super'`
  - `minFrames(slot, move, lEff): { startup: number; recovery: number }`
  - `frameAdvantage(stun, { active, recovery }): number`：攻方在对手恢复前多出的可行动帧数，负数表示攻方吃亏
  - `moveCost(slot, move, baked): number`

- [ ] **Step 1: 写失败测试**

`packages/spec/test/balance.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { minFrames, moveCost, frameAdvantage, slotClass, LIMITS } from '../src/balance';
import type { MoveDef, BakedMove } from '../src/types';

const strike = (over: Partial<MoveDef> = {}): MoveDef => ({
  block: 'strike', attackParts: [{ from: 'a', to: 'b', radius: 100 }],
  damage: 120, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1, ...over,
} as MoveDef);
const baked = (over: Partial<BakedMove> = {}): BakedMove => ({
  startup: 15, active: 3, recovery: 23, hit: [], hurtExt: [], lEff: 1100, windup: { angleDeg: 0, travel: 0 }, ...over,
});

describe('minFrames（bal-0）', () => {
  it('spec 示例：伤害 120、L_eff 1.10 m → 前摇 15、收招 23', () => {
    expect(minFrames('5H', strike(), 1100)).toEqual({ startup: 15, recovery: 23 });
  });
  it('超必杀的伤害按一半计算', () => {
    expect(minFrames('super', strike({ damage: 200 }), 500).startup).toBe(8);
    expect(minFrames('5H', strike({ damage: 200 }), 500).startup).toBe(13);
  });
  it('有下限：前摇 ≥ 3，收招 ≥ 6', () => {
    expect(minFrames('5L', strike({ damage: 1 }), 0)).toEqual({ startup: 3, recovery: 6 });
  });
  it('地面下段加 2/2，空中招式不加段位附加', () => {
    const mid = minFrames('2L', strike({ damage: 30 }), 750);
    const low = minFrames('2L', strike({ damage: 30, guard: 'low' }), 750);
    expect(low.startup - mid.startup).toBe(2);
    expect(low.recovery - mid.recovery).toBe(2);
    expect(minFrames('j.H', strike({ guard: 'high' }), 1100)).toEqual(minFrames('j.H', strike(), 1100));
  });
  it('突进距离计入附加：每 500 u 加 1/1', () => {
    const r = { block: 'rush', rush: { distance: 1500, fromFrame: 1, toFrame: 5 } } as const;
    const a = minFrames('6SP', strike({ damage: 90, ...r } as Partial<MoveDef>), 800);
    const b = minFrames('6SP', strike({ damage: 90 }), 800);
    expect(a.startup - b.startup).toBe(3);
  });
});

describe('frameAdvantage', () => {
  it('= 硬直 − 生效 − 收招', () => {
    expect(frameAdvantage(12, { active: 3, recovery: 12 })).toBe(-3);
  });
});

describe('moveCost', () => {
  it('普通技成本有下限 30', () => {
    expect(moveCost('5L', strike({ damage: 1, blockstun: 1, hitstun: 1 }), baked({ startup: 15, active: 1, recovery: 20, lEff: 0 }))).toBe(30);
  });
  it('超必杀成本减半，下限 80', () => {
    expect(moveCost('super', strike({ damage: 1, blockstun: 1, hitstun: 1 }), baked({ startup: 15, active: 1, recovery: 20, lEff: 0 }))).toBe(80);
  });
  it('伤害越高成本越高', () => {
    expect(moveCost('5H', strike({ damage: 150 }), baked())).toBeGreaterThan(moveCost('5H', strike({ damage: 60 }), baked()));
  });
  it('slotClass 分类正确', () => {
    expect([slotClass('2L'), slotClass('2SP'), slotClass('super')]).toEqual(['normal', 'special', 'super']);
    expect(LIMITS.budget).toBe(1000);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/spec/test/balance.test.ts`
Expected: FAIL，提示无法解析 `../src/balance`。

- [ ] **Step 3: 写实现**

`packages/spec/src/balance.ts`:
```ts
import { isNormal, type Slot } from './slots';
import type { BakedMove, MoveDef } from './types';

export const BALANCE_VERSION = 'bal-0';

export const LIMITS = {
  minStartup: 3,
  minRecovery: 6,
  maxActive: 12,
  maxDamage: { normal: 150, special: 220, super: 350 },
  maxLEff: 1800,
  budget: 1000,
  windupFrames: 18,
  windupAngle: 35,
  windupTravel: 300,
  projectile: { minStartup: 10, minRecovery: 20 },
  invulnRecovery: 24,
};
export type Limits = typeof LIMITS;

export const slotClass = (s: Slot): 'normal' | 'special' | 'super' => (s === 'super' ? 'super' : isNormal(s) ? 'normal' : 'special');

/** 词条附加帧，单位为千分之一帧，保证全程整数运算 */
function tagMilli(slot: Slot, m: MoveDef): { s: number; r: number } {
  let s = 0;
  let r = 0;
  const air = slot === 'j.H';
  if (!air && m.guard === 'low') { s += 2000; r += 2000; }
  if (!air && m.guard === 'high') s += 3000;
  if (m.knockdown === 'soft') r += 2000;
  if (m.knockdown === 'hard') { s += 2000; r += 4000; }
  if (m.knockdown === 'launch') { s += 3000; r += 4000; }
  if (m.cancel?.includes('special')) s += 1000;
  if (m.invuln) {
    if (m.invuln.kind === 'air') r += 6000;
    else { s += 2000; r += 10000; }
  }
  if (m.block === 'projectile') { s += 6000; r += 8000; }
  if (m.block === 'rush') { s += 2 * m.rush.distance; r += 2 * m.rush.distance; }
  if (m.block === 'anti_air') r += Math.ceil((5 * m.antiAir.rise) / 2);
  return { s, r };
}

/** MinStartup = ⌈3 + 0.05·D + 10·(L−0.5) + 附加⌉；MinRecovery = ⌈6 + 0.08·D + 12·(L−0.5) + 附加⌉；超必杀的 D 按一半 */
export function minFrames(slot: Slot, m: MoveDef, lEff: number): { startup: number; recovery: number } {
  const sup = slot === 'super';
  const t = tagMilli(slot, m);
  const s = 3000 + (sup ? 25 : 50) * m.damage + 10 * (lEff - 500) + t.s;
  const r = 6000 + (sup ? 40 : 80) * m.damage + 12 * (lEff - 500) + t.r;
  return {
    startup: Math.max(LIMITS.minStartup, Math.ceil(s / 1000)),
    recovery: Math.max(LIMITS.minRecovery, Math.ceil(r / 1000)),
  };
}

/** 招式在第一个生效帧接触后，攻方比对手早几帧恢复行动（负数 = 攻方吃亏） */
export const frameAdvantage = (stun: number, b: { active: number; recovery: number }): number => stun - b.active - b.recovery;

export function moveCost(slot: Slot, m: MoveDef, b: BakedMove): number {
  let c = Math.floor(m.damage / 2);
  c += Math.floor((b.lEff * 3) / 100);
  c += 2 * b.active;
  c += 3 * Math.max(0, frameAdvantage(m.blockstun, b) + 10);
  const hitAdv = m.knockdown === 'none' ? frameAdvantage(m.hitstun, b) : m.knockdown === 'soft' ? 20 : 30;
  c += Math.floor((3 * Math.max(0, hitAdv)) / 2);
  c += 2 * Math.max(0, 15 - b.startup);
  const air = slot === 'j.H';
  if (!air && m.guard === 'low') c += 10;
  if (!air && m.guard === 'high') c += 15;
  if (m.cancel?.includes('special')) c += 15;
  if (m.cancel?.includes('super')) c += 5;
  if (m.invuln) c += m.invuln.kind === 'air' ? 20 : 35;
  if (m.block === 'projectile') c += 40 + Math.floor(m.projectile.speed / 5) + Math.floor(m.projectile.lifetime / 10) + 10 * (m.projectile.hits - 1);
  if (m.block === 'rush') c += Math.floor(m.rush.distance / 50);
  if (m.block === 'anti_air') c += Math.floor(m.antiAir.rise / 100);
  const cls = slotClass(slot);
  const floor = cls === 'normal' ? 30 : cls === 'special' ? 50 : 80;
  return Math.max(floor, cls === 'super' ? Math.floor(c / 2) : c);
}
```

- [ ] **Step 4: 加导出**

在 `packages/spec/src/index.ts` 末尾追加：
```ts
export * from './balance';
```

- [ ] **Step 5: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "feat(spec): bal-0 min-frame formula, frame advantage and move cost

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 合并工具与合成测试角色（`compile.ts`、`testing.ts`）

**Files:**
- Create: `packages/spec/src/compile.ts`, `packages/spec/src/testing.ts`
- Modify: `packages/spec/src/index.ts`
- Test: `packages/spec/test/testing.test.ts`

**Interfaces:**
- Consumes: `minFrames`、`LIMITS`、类型
- Produces:
  - `compileMoves(moves, frames): Partial<Record<Slot, CompiledMove>>`
  - `@arena/spec/testing` 入口：`interface Geo`、`interface MoveSrc { def; geo }`、`bakeFor(slot, def, geo): BakedMove`、`DUMMY_MOVES: Record<Slot, MoveSrc>`、`makeTestPack(overrides?) → { moves: MovesFile; frames: FramesFile }`、`makeTestFighter(id?, overrides?) → CompiledFighter`
  - 合成角色的帧数**自动取最小帧数**。测试里需要具体帧数时，从 `fighter.moves[slot]` 读取，不要硬编码。

- [ ] **Step 1: 写失败测试**

`packages/spec/test/testing.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { DUMMY_MOVES, makeTestFighter, makeTestPack } from '../src/testing';
import { minFrames } from '../src/balance';
import { ALL_SLOTS } from '../src/slots';

describe('合成测试角色', () => {
  it('8 个槽位齐全，帧数满足最小帧数', () => {
    const f = makeTestFighter('dummy');
    for (const s of ALL_SLOTS) {
      const m = f.moves[s]!;
      const mf = minFrames(s, DUMMY_MOVES[s].def, m.lEff);
      expect(m.startup).toBeGreaterThanOrEqual(mf.startup);
      expect(m.recovery).toBeGreaterThanOrEqual(mf.recovery);
      expect(m.hit.length).toBe(m.active);
      expect(m.hurtExt.length).toBe(m.startup + m.active + m.recovery);
      expect(m.slot).toBe(s);
    }
  });
  it('攻击圆最远边缘 = reach，L_eff = reach', () => {
    const m = makeTestFighter().moves['5L']!;
    expect(m.hit[0]![0]).toEqual({ x: 600, y: 1300, r: 100 });
    expect(m.lEff).toBe(700);
  });
  it('飞行道具有 spawn，且没有近身攻击圆', () => {
    const m = makeTestFighter().moves['5SP']!;
    expect(m.spawn).toEqual({ frame: m.startup + 1, x: 600, y: 1200 });
    expect(m.hit.every(f => f.length === 0)).toBe(true);
  });
  it('受击延伸从"前摇最后 4 帧"开始', () => {
    const m = makeTestFighter().moves['5H']!;
    expect(m.hurtExt[m.startup - 5]).toEqual([]);
    expect(m.hurtExt[m.startup - 4]!.length).toBe(1);
  });
  it('覆盖项可以删除槽位', () => {
    const { moves, frames } = makeTestPack({ super: null });
    expect(moves.moves.super).toBeUndefined();
    expect(frames.moves.super).toBeUndefined();
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/spec/test/testing.test.ts`
Expected: FAIL，提示无法解析 `../src/testing`。

- [ ] **Step 3: 写 `compile.ts`**

```ts
import { ALL_SLOTS, type Slot } from './slots';
import type { BakedMove, CompiledMove, MoveDef } from './types';

export function compileMoves(
  moves: Partial<Record<Slot, MoveDef>>,
  frames: Partial<Record<Slot, BakedMove>>,
): Partial<Record<Slot, CompiledMove>> {
  const out: Partial<Record<Slot, CompiledMove>> = {};
  for (const s of ALL_SLOTS) {
    const m = moves[s];
    const b = frames[s];
    if (m && b) out[s] = { ...m, ...b, slot: s } as CompiledMove;
  }
  return out;
}
```

- [ ] **Step 4: 写 `testing.ts`**

```ts
import { LIMITS, minFrames } from './balance';
import { compileMoves } from './compile';
import type { Slot } from './slots';
import type { BakedMove, Circle, CompiledFighter, FramesFile, MoveDef, MovesFile } from './types';

/** 合成几何：攻击圆贴在 reach 处（圆的最远边缘 = reach），高度 y，半径 r */
export interface Geo {
  reach: number;
  y: number;
  r: number;
  active: number;
  extraStartup?: number;
  extraRecovery?: number;
  spawn?: { x: number; y: number };
}
export interface MoveSrc { def: MoveDef; geo: Geo }

/** 不经过 Blender，直接生成满足最小帧数规则的烘焙帧表 */
export function bakeFor(slot: Slot, m: MoveDef, g: Geo): BakedMove {
  const lEff = m.block === 'projectile' && g.spawn ? g.spawn.x + m.projectile.radius : g.reach;
  const mf = minFrames(slot, m, lEff);
  let startup = mf.startup + (g.extraStartup ?? 0);
  let recovery = mf.recovery + (g.extraRecovery ?? 0);
  if (m.block === 'projectile') {
    startup = Math.max(startup, LIMITS.projectile.minStartup);
    recovery = Math.max(recovery, LIMITS.projectile.minRecovery);
  }
  if (m.block === 'anti_air' && m.invuln) recovery = Math.max(recovery, LIMITS.invulnRecovery);
  const total = startup + g.active + recovery;
  const proj = m.block === 'projectile';
  const c: Circle = { x: g.reach - g.r, y: g.y, r: g.r };
  const ext: Circle = { x: c.x, y: c.y, r: Math.floor((c.r * 6) / 5) };
  const baked: BakedMove = {
    startup,
    active: g.active,
    recovery,
    hit: Array.from({ length: g.active }, () => (proj ? [] : [c])),
    hurtExt: Array.from({ length: total }, (_, i) => (!proj && i + 1 >= startup - 3 ? [ext] : [])),
    lEff,
    windup: { angleDeg: 90, travel: 500 },
  };
  if (proj) baked.spawn = { frame: startup + 1, x: g.spawn!.x, y: g.spawn!.y };
  return baked;
}

const part = (from: string, to: string, radius: number) => [{ from, to, radius }];

/** 标准测试角色：均衡型，8 个槽位全部填满，预算约 940 */
export const DUMMY_MOVES: Record<Slot, MoveSrc> = {
  '5L': {
    def: { block: 'strike', attackParts: part('foreArm_R', 'hand_R', 100), damage: 40, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1, cancel: ['special'] },
    geo: { reach: 700, y: 1300, r: 100, active: 3 },
  },
  '5H': {
    def: { block: 'strike', attackParts: part('foreArm_R', 'hand_R', 120), damage: 100, hitstun: 22, blockstun: 16, guard: 'mid', knockdown: 'none', pushback: 450, juggle: 1, cancel: ['special'] },
    geo: { reach: 1000, y: 1250, r: 120, active: 4 },
  },
  '2L': {
    def: { block: 'strike', attackParts: part('shin_R', 'foot_R', 100), damage: 30, hitstun: 15, blockstun: 11, guard: 'low', knockdown: 'none', pushback: 300, juggle: 1 },
    geo: { reach: 750, y: 150, r: 100, active: 3 },
  },
  'j.H': {
    def: { block: 'strike', attackParts: part('thigh_R', 'foot_R', 130), damage: 80, hitstun: 18, blockstun: 14, guard: 'high', knockdown: 'none', pushback: 300, juggle: 1 },
    geo: { reach: 800, y: 300, r: 130, active: 6 },
  },
  '5SP': {
    def: { block: 'projectile', attackParts: [], damage: 60, hitstun: 18, blockstun: 14, guard: 'mid', knockdown: 'none', pushback: 400, juggle: 1, projectile: { speed: 60, radius: 150, lifetime: 90, hits: 1 } },
    geo: { reach: 0, y: 0, r: 0, active: 2, spawn: { x: 600, y: 1200 } },
  },
  '6SP': {
    def: { block: 'rush', attackParts: part('upperArm_R', 'hand_R', 130), damage: 90, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 500, juggle: 1, rush: { distance: 1500, fromFrame: 4, toFrame: 16 } },
    geo: { reach: 800, y: 1200, r: 130, active: 4 },
  },
  '2SP': {
    def: { block: 'anti_air', attackParts: part('foreArm_R', 'hand_R', 150), damage: 110, hitstun: 20, blockstun: 12, guard: 'mid', knockdown: 'hard', pushback: 300, juggle: 2, invuln: { kind: 'air', frames: 8 }, antiAir: { rise: 800 } },
    geo: { reach: 600, y: 1700, r: 150, active: 6 },
  },
  super: {
    def: { block: 'rush', attackParts: part('upperArm_R', 'hand_R', 160), damage: 250, hitstun: 30, blockstun: 20, guard: 'mid', knockdown: 'hard', pushback: 600, juggle: 2, invuln: { kind: 'all', frames: 10 }, rush: { distance: 2000, fromFrame: 6, toFrame: 24 } },
    geo: { reach: 1000, y: 1200, r: 160, active: 5 },
  },
};

export function makeTestPack(overrides: Partial<Record<Slot, MoveSrc | null>> = {}): { moves: MovesFile; frames: FramesFile } {
  const src: Partial<Record<Slot, MoveSrc | null>> = { ...DUMMY_MOVES, ...overrides };
  const moves: MovesFile = { specVersion: '0.3', moves: {} };
  const frames: FramesFile = { specVersion: '0.3', glbHash: 'test', moves: {} };
  for (const [s, v] of Object.entries(src) as [Slot, MoveSrc | null][]) {
    if (!v) continue;
    moves.moves[s] = v.def;
    frames.moves[s] = bakeFor(s, v.def, v.geo);
  }
  return { moves, frames };
}

export function makeTestFighter(id = 'dummy', overrides: Partial<Record<Slot, MoveSrc | null>> = {}): CompiledFighter {
  const { moves, frames } = makeTestPack(overrides);
  return { id, moves: compileMoves(moves.moves, frames.moves) };
}
```

- [ ] **Step 5: 加导出（只导出 compile，testing 走独立入口）**

在 `packages/spec/src/index.ts` 末尾追加：
```ts
export * from './compile';
```

- [ ] **Step 6: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 7: 提交**

```bash
git add -A
git commit -m "feat(spec): compileMoves and synthetic test fighter

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: 无限连检查与校验器（`combo.ts`、`validate.ts`）

**Files:**
- Create: `packages/spec/src/combo.ts`, `packages/spec/src/validate.ts`
- Modify: `packages/spec/src/index.ts`
- Test: `packages/spec/test/combo.test.ts`, `packages/spec/test/validate.test.ts`

**Interfaces:**
- Consumes: Task 2–4 的全部导出
- Produces:
  - `HITSTUN_FLOOR = 6`
  - `findInfiniteCombo(moves: Partial<Record<Slot, CompiledMove>>): Slot[] | null`：返回环上的槽位序列，首尾相同
  - `interface ValidationError { path: string; actual: unknown; allowed: string; hint?: string }`
  - `interface ValidationReport { ok; errors; costs; total; budget; minFrames; balanceVersion }`
  - `validateFighter(movesRaw: unknown, framesRaw: unknown, limits?: Limits): ValidationReport`
  - `compileFighter(id: string, movesRaw: unknown, framesRaw: unknown): CompiledFighter`：校验失败时抛出中文错误

- [ ] **Step 1: 写失败测试（无限连检查）**

`packages/spec/test/combo.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { findInfiniteCombo } from '../src/combo';
import type { CompiledMove } from '../src/types';

const cm = (over: Partial<CompiledMove>): CompiledMove => ({
  slot: '5L', block: 'strike', attackParts: [], damage: 10, hitstun: 20, blockstun: 10, guard: 'mid', knockdown: 'none',
  pushback: 0, juggle: 1, startup: 3, active: 1, recovery: 0, hit: [[]], hurtExt: [], lEff: 0, windup: { angleDeg: 0, travel: 0 }, ...over,
} as CompiledMove);

describe('findInfiniteCombo', () => {
  it('收招为 0 的快招可以自我连接 → 视为无限连', () => {
    expect(findInfiniteCombo({ '5L': cm({}) })).toEqual(['5L', '5L']);
  });
  it('收招 ≥ 6 时，硬直递减到下限后无法再连接', () => {
    expect(findInfiniteCombo({ '5L': cm({ recovery: 6 }) })).toBeNull();
  });
  it('普通技 → 必杀 → 超必杀 的取消链不构成环', () => {
    expect(findInfiniteCombo({
      '5L': cm({ cancel: ['special'], recovery: 10 }),
      '5SP': cm({ slot: '5SP', cancel: ['super'], recovery: 10 }),
      super: cm({ slot: 'super', recovery: 10 }),
    })).toBeNull();
  });
});
```

- [ ] **Step 2: 写失败测试（校验器）**

`packages/spec/test/validate.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { validateFighter, compileFighter } from '../src/validate';
import { makeTestPack } from '../src/testing';
import { LIMITS } from '../src/balance';

const err = (path: string) => expect.objectContaining({ path });

describe('validateFighter', () => {
  it('合成测试角色通过校验，总成本不超过预算', () => {
    const { moves, frames } = makeTestPack();
    const r = validateFighter(moves, frames);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.total).toBeLessThanOrEqual(1000);
    expect(r.balanceVersion).toBe('bal-0');
  });
  it('Schema 错误给出 <文件>#<路径>', () => {
    const { moves, frames } = makeTestPack();
    (moves.moves['5L'] as { guard: string }).guard = 'middle';
    const r = validateFighter(moves, frames);
    expect(r.ok).toBe(false);
    expect(r.errors).toContainEqual(expect.objectContaining({ path: 'moves.json#moves.5L.guard', actual: 'middle' }));
  });
  it('动画前摇短于最小帧数时报错，并给出允许值', () => {
    const { moves, frames } = makeTestPack();
    frames.moves['5H']!.startup = 10;
    const r = validateFighter(moves, frames);
    expect(r.errors).toContainEqual(expect.objectContaining({ path: 'frames.json#moves.5H.startup', actual: 10, allowed: '≥ 14' }));
  });
  it('缺少必填普通技时报错', () => {
    const { moves, frames } = makeTestPack({ '2L': null });
    expect(validateFighter(moves, frames).errors).toContainEqual(err('moves.json#moves.2L'));
  });
  it('空中攻击必须是上段', () => {
    const { moves, frames } = makeTestPack();
    moves.moves['j.H']!.guard = 'mid';
    expect(validateFighter(moves, frames).errors).toContainEqual(err('moves.json#moves.j.H.guard'));
  });
  it('超出预算时报错', () => {
    const { moves, frames } = makeTestPack();
    expect(validateFighter(moves, frames, { ...LIMITS, budget: 500 }).errors).toContainEqual(err('budget'));
  });
  it('前摇 ≥ 18 帧却没有蓄力动作时报错', () => {
    const { moves, frames } = makeTestPack();
    frames.moves.super!.windup = { angleDeg: 10, travel: 50 };
    expect(validateFighter(moves, frames).errors).toContainEqual(err('frames.json#moves.super.windup'));
  });
  it('只有普通技可以取消成必杀', () => {
    const { moves, frames } = makeTestPack();
    moves.moves['5SP']!.cancel = ['special'];
    expect(validateFighter(moves, frames).errors).toContainEqual(err('moves.json#moves.5SP.cancel'));
  });
  it('非 anti_air 的必杀不能带无敌', () => {
    const { moves, frames } = makeTestPack();
    moves.moves['6SP']!.invuln = { kind: 'all', frames: 3 };
    expect(validateFighter(moves, frames).errors).toContainEqual(err('moves.json#moves.6SP.invuln'));
  });
  it('compileFighter 遇到非法角色包时抛出中文错误', () => {
    const { moves, frames } = makeTestPack({ '5L': null });
    expect(() => compileFighter('bad', moves, frames)).toThrow(/校验失败/);
  });
  it('compileFighter 对合法角色包返回编译结果', () => {
    const { moves, frames } = makeTestPack();
    expect(compileFighter('ok', moves, frames).moves['5L']!.slot).toBe('5L');
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm test packages/spec/test/combo.test.ts packages/spec/test/validate.test.ts`
Expected: FAIL，提示无法解析 `../src/combo` 和 `../src/validate`。

- [ ] **Step 4: 写 `combo.ts`**

```ts
import { frameAdvantage } from './balance';
import { isNormal, isSpecial, type Slot } from './slots';
import type { CompiledMove } from './types';

/** 连段超过 90 帧后，受击硬直会递减到这个下限；无限连检查按这个最坏情况来判断 */
export const HITSTUN_FLOOR = 6;

/**
 * 在"取消"和"按硬直下限计算的目押连接"两类边上找环。
 * 空中普通技 j.H 只能作为连段起手，不参与环的检测。
 */
export function findInfiniteCombo(moves: Partial<Record<Slot, CompiledMove>>): Slot[] | null {
  const slots = (Object.keys(moves) as Slot[]).filter(s => s !== 'j.H');
  const edges = new Map<Slot, Slot[]>();
  for (const a of slots) {
    const A = moves[a]!;
    const out: Slot[] = [];
    for (const b of slots) {
      const B = moves[b]!;
      const cancel = (isNormal(a) && isSpecial(b) && !!A.cancel?.includes('special'))
        || (a !== 'super' && b === 'super' && !!A.cancel?.includes('super'));
      const link = A.knockdown === 'none' && frameAdvantage(Math.min(A.hitstun, HITSTUN_FLOOR), A) > B.startup;
      if (cancel || link) out.push(b);
    }
    edges.set(a, out);
  }
  const state = new Map<Slot, 1 | 2>();
  const stack: Slot[] = [];
  const dfs = (s: Slot): Slot[] | null => {
    state.set(s, 1);
    stack.push(s);
    for (const n of edges.get(s)!) {
      if (state.get(n) === 1) return [...stack.slice(stack.indexOf(n)), n];
      if (!state.has(n)) {
        const c = dfs(n);
        if (c) return c;
      }
    }
    stack.pop();
    state.set(s, 2);
    return null;
  };
  for (const s of slots) {
    if (!state.has(s)) {
      const c = dfs(s);
      if (c) return c;
    }
  }
  return null;
}
```

- [ ] **Step 5: 写 `validate.ts`**

```ts
import { BALANCE_VERSION, LIMITS, minFrames, moveCost, slotClass, type Limits } from './balance';
import { findInfiniteCombo } from './combo';
import { compileMoves } from './compile';
import { framesFileSchema, movesFileSchema } from './schema';
import { ALL_SLOTS, NORMAL_SLOTS, type Slot } from './slots';
import type { BakedMove, CompiledFighter, FramesFile, MoveDef, MovesFile } from './types';

export interface ValidationError { path: string; actual: unknown; allowed: string; hint?: string }
export interface ValidationReport {
  ok: boolean;
  errors: ValidationError[];
  costs: Partial<Record<Slot, number>>;
  total: number;
  budget: number;
  minFrames: Partial<Record<Slot, { startup: number; recovery: number }>>;
  balanceVersion: string;
}

const getAt = (o: unknown, path: (string | number)[]): unknown =>
  path.reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string | number, unknown>)[k] : undefined), o);

function checkMove(s: Slot, m: MoveDef, b: BakedMove, L: Limits, errors: ValidationError[]) {
  const p = (f: string) => `moves.json#moves.${s}.${f}`;
  const q = (f: string) => `frames.json#moves.${s}.${f}`;
  const add = (path: string, actual: unknown, allowed: string, hint?: string) => errors.push(hint ? { path, actual, allowed, hint } : { path, actual, allowed });
  const cls = slotClass(s);
  const total = b.startup + b.active + b.recovery;

  if (cls === 'normal' && m.block !== 'strike') add(p('block'), m.block, '普通技只能使用 strike 积木');
  if (s === 'j.H' && m.guard !== 'high') add(p('guard'), m.guard, 'high（空中攻击一律为上段）');
  if (m.damage > L.maxDamage[cls]) add(p('damage'), m.damage, `≤ ${L.maxDamage[cls]}`);
  if (m.cancel?.includes('special') && cls !== 'normal') add(p('cancel'), m.cancel, '只有普通技可以取消成必杀');
  if (m.cancel?.includes('super') && cls === 'super') add(p('cancel'), m.cancel, '超必杀不能再取消');
  if (m.invuln) {
    if (m.block !== 'anti_air' && cls !== 'super') add(p('invuln'), m.invuln, '只有 anti_air 积木或超必杀可以带无敌');
    else {
      const max = cls === 'super' ? b.startup : b.startup + 2;
      if (m.invuln.frames > max) add(p('invuln.frames'), m.invuln.frames, `≤ ${max}`);
    }
  }
  if (m.block !== 'projectile' && m.attackParts.length === 0) add(p('attackParts'), m.attackParts, '至少 1 个攻击部位');

  if (b.active > L.maxActive) add(q('active'), b.active, `≤ ${L.maxActive}`);
  if (b.hit.length !== b.active) add(q('hit'), b.hit.length, `长度 = active（${b.active}）`);
  if (b.hurtExt.length !== total) add(q('hurtExt'), b.hurtExt.length, `长度 = 总帧数（${total}）`);
  if (b.lEff > L.maxLEff) add(q('lEff'), b.lEff, `≤ ${L.maxLEff}`, '缩短武器或攻击部位');

  const mf = minFrames(s, m, b.lEff);
  if (b.startup < mf.startup) add(q('startup'), b.startup, `≥ ${mf.startup}`, `按伤害 ${m.damage} 和 L_eff ${(b.lEff / 1000).toFixed(2)} m 计算；可以延长动作前摇，也可以缩短攻击部位或降低伤害`);
  if (b.recovery < mf.recovery) add(q('recovery'), b.recovery, `≥ ${mf.recovery}`, '延长动作的收招段');

  if (m.block === 'projectile') {
    if (b.startup < L.projectile.minStartup) add(q('startup'), b.startup, `≥ ${L.projectile.minStartup}（飞行道具）`);
    if (b.recovery < L.projectile.minRecovery) add(q('recovery'), b.recovery, `≥ ${L.projectile.minRecovery}（飞行道具）`);
    if (!b.spawn) add(q('spawn'), undefined, '飞行道具招式需要 spawn 标记', '在 Blender 动作中添加 spawn 时间轴标记');
    else if (b.spawn.frame > total) add(q('spawn.frame'), b.spawn.frame, `1..${total}`);
  }
  if (m.block === 'anti_air' && m.invuln && b.recovery < L.invulnRecovery) add(q('recovery'), b.recovery, `≥ ${L.invulnRecovery}（带无敌的对空技）`);
  if (m.block === 'rush') {
    const r = m.rush;
    if (r.fromFrame > r.toFrame || r.toFrame > b.startup + b.active) add(p('rush'), r, `1 ≤ fromFrame ≤ toFrame ≤ ${b.startup + b.active}`);
  }
  if (b.startup >= L.windupFrames && b.windup.angleDeg < L.windupAngle && b.windup.travel < L.windupTravel) {
    add(q('windup'), b.windup, `前摇 ≥ ${L.windupFrames} 帧时需要蓄力：转角 ≥ ${L.windupAngle}° 或末端位移 ≥ ${L.windupTravel} u`);
  }
}

export function validateFighter(movesRaw: unknown, framesRaw: unknown, limits: Limits = LIMITS): ValidationReport {
  const errors: ValidationError[] = [];
  const costs: Partial<Record<Slot, number>> = {};
  const mins: Partial<Record<Slot, { startup: number; recovery: number }>> = {};
  let total = 0;
  const report = (): ValidationReport => ({ ok: errors.length === 0, errors, costs, total, budget: limits.budget, minFrames: mins, balanceVersion: BALANCE_VERSION });

  const mp = movesFileSchema.safeParse(movesRaw);
  const fp = framesFileSchema.safeParse(framesRaw);
  if (!mp.success) for (const i of mp.error.issues) errors.push({ path: `moves.json#${i.path.join('.')}`, actual: getAt(movesRaw, i.path), allowed: i.message });
  if (!fp.success) for (const i of fp.error.issues) errors.push({ path: `frames.json#${i.path.join('.')}`, actual: getAt(framesRaw, i.path), allowed: i.message });
  if (!mp.success || !fp.success) return report();

  const moves = mp.data.moves as Partial<Record<Slot, MoveDef>>;
  const frames = fp.data.moves as Partial<Record<Slot, BakedMove>>;
  for (const s of NORMAL_SLOTS) if (!moves[s]) errors.push({ path: `moves.json#moves.${s}`, actual: undefined, allowed: '必填的普通技槽位' });

  for (const s of ALL_SLOTS) {
    const m = moves[s];
    const b = frames[s];
    if (!m && !b) continue;
    if (m && !b) { errors.push({ path: `frames.json#moves.${s}`, actual: undefined, allowed: '每个招式都需要烘焙数据', hint: `在 Blender 中创建动作 move_${s}` }); continue; }
    if (!m && b) { errors.push({ path: `moves.json#moves.${s}`, actual: undefined, allowed: '这份烘焙数据没有对应的招式定义' }); continue; }
    checkMove(s, m!, b!, limits, errors);
    mins[s] = minFrames(s, m!, b!.lEff);
    costs[s] = moveCost(s, m!, b!);
    total += costs[s]!;
  }
  if (total > limits.budget) errors.push({ path: 'budget', actual: total, allowed: `≤ ${limits.budget}`, hint: '降低伤害或臂展，或者留空某个必杀槽位' });
  if (errors.length === 0) {
    const cyc = findInfiniteCombo(compileMoves(moves, frames));
    if (cyc) errors.push({ path: 'combo', actual: cyc.join(' → '), allowed: '不允许存在无限连' });
  }
  return report();
}

export function compileFighter(id: string, movesRaw: unknown, framesRaw: unknown): CompiledFighter {
  const r = validateFighter(movesRaw, framesRaw);
  if (!r.ok) {
    throw new Error(`角色 ${id} 校验失败：\n` + r.errors.map(e => `${e.path}: ${JSON.stringify(e.actual)}（允许：${e.allowed}）`).join('\n'));
  }
  const mv = movesRaw as MovesFile;
  const fr = framesRaw as FramesFile;
  return { id, moves: compileMoves(mv.moves, fr.moves) };
}
```

- [ ] **Step 6: 加导出**

在 `packages/spec/src/index.ts` 末尾追加：
```ts
export * from './combo';
export * from './validate';
```

- [ ] **Step 7: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。如果"合成测试角色通过校验"失败并报 `budget` 错误，说明 `DUMMY_MOVES` 的成本超了：把 `DUMMY_MOVES.super.def.damage` 从 250 下调到 220，然后重新运行（预期总成本约 940）。

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "feat(spec): infinite-combo check and fighter validator

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: 规则表、整数工具与输入（`@arena/sim`）

**Files:**
- Create: `packages/sim/src/rules.ts`, `packages/sim/src/math.ts`, `packages/sim/src/input.ts`
- Test: `packages/sim/test/input.test.ts`

**Interfaces:**
- Produces:
  - `RULES`：规则数值表
  - `idiv(a, b)`、`clamp(v, lo, hi)`、`share(total, n, k)`：第 k 份（从 1 开始），n 份之和恰好等于 total
  - 输入：
    - `BTN = { L: 1, H: 2, SP: 4, G: 8 }`、`type Button`
    - `interface FrameInput { dir: number; buttons: number }`：dir 用小键盘记法，**屏幕绝对方向**（6 = 屏幕右）
    - `relDir(dir, facing)`
    - `interface InputState`、`newInputState()`
    - `feedInput(state, input, facing, af)`：每个真实帧都要调用，打击停顿期间也调用
    - `available(state, button, af)`、`consume(state, button)`

- [ ] **Step 1: 写失败测试**

`packages/sim/test/input.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { relDir, newInputState, feedInput, available, consume, BTN } from '../src/input';
import { share, idiv } from '../src/math';

describe('relDir', () => {
  it('朝右时不变，朝左时左右镜像', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => relDir(d, 1))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => relDir(d, -1))).toEqual([3, 2, 1, 6, 5, 4, 9, 8, 7]);
  });
});

describe('按键缓冲', () => {
  it('按下后 5 个有效帧内可用，过期后不可用', () => {
    const s = newInputState();
    feedInput(s, { dir: 5, buttons: BTN.L }, 1, 10);
    expect(available(s, 'L', 10)).toBe(true);
    expect(available(s, 'L', 14)).toBe(true);
    expect(available(s, 'L', 15)).toBe(false);
  });
  it('持续按住不会产生新的按下', () => {
    const s = newInputState();
    feedInput(s, { dir: 5, buttons: BTN.L }, 1, 10);
    consume(s, 'L');
    feedInput(s, { dir: 5, buttons: BTN.L }, 1, 11);
    expect(available(s, 'L', 11)).toBe(false);
  });
  it('消费后不可再用，再按一次又可以用', () => {
    const s = newInputState();
    feedInput(s, { dir: 5, buttons: BTN.H }, 1, 1);
    consume(s, 'H');
    expect(available(s, 'H', 1)).toBe(false);
    feedInput(s, { dir: 5, buttons: 0 }, 1, 2);
    feedInput(s, { dir: 5, buttons: BTN.H }, 1, 3);
    expect(available(s, 'H', 3)).toBe(true);
  });
});

describe('冲刺识别', () => {
  it('10 帧内 前-松-前 识别为前冲', () => {
    const s = newInputState();
    feedInput(s, { dir: 6, buttons: 0 }, 1, 1);
    feedInput(s, { dir: 5, buttons: 0 }, 1, 2);
    feedInput(s, { dir: 6, buttons: 0 }, 1, 3);
    expect(s.dash).toBe(6);
  });
  it('间隔超过 10 帧不算冲刺', () => {
    const s = newInputState();
    feedInput(s, { dir: 6, buttons: 0 }, 1, 1);
    feedInput(s, { dir: 5, buttons: 0 }, 1, 2);
    feedInput(s, { dir: 6, buttons: 0 }, 1, 20);
    expect(s.dash).toBe(0);
  });
  it('朝左时，屏幕左方向的双击是前冲', () => {
    const s = newInputState();
    feedInput(s, { dir: 4, buttons: 0 }, -1, 1);
    feedInput(s, { dir: 5, buttons: 0 }, -1, 2);
    feedInput(s, { dir: 4, buttons: 0 }, -1, 3);
    expect(s.dash).toBe(6);
  });
});

describe('整数工具', () => {
  it('share 的各份之和精确等于总量', () => {
    let sum = 0;
    for (let k = 1; k <= 13; k++) sum += share(1500, 13, k);
    expect(sum).toBe(1500);
  });
  it('idiv 向零截断', () => {
    expect(idiv(7, 2)).toBe(3);
    expect(idiv(-7, 2)).toBe(-3);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/sim/test/input.test.ts`
Expected: FAIL，提示无法解析 `../src/input`。

- [ ] **Step 3: 写 `rules.ts`**

```ts
/** 规则版本 rules-0.3 的全部数值。长度单位 u（1 m = 1000 u），时间单位为逻辑帧（60/秒） */
export const RULES = {
  stageHalf: 5000,
  pushHalf: 250,
  /** 双方高度差小于这个值时才互相推挤（允许跳过对手头顶） */
  pushMaxDy: 600,
  roundFrames: 3600,
  roundEndPause: 60,
  winsNeeded: 2,
  maxRounds: 5,
  startX: 1500,
  hp: 1000,
  walkF: 40,
  walkB: 32,
  dashF: { frames: 18, distance: 1500 },
  dashB: { frames: 20, distance: 1200 },
  dashWindow: 10,
  prejump: 4,
  jumpVy: 140,
  gravity: 7,
  jumpVx: 50,
  landing: 3,
  hurt: { stand: { w: 600, h: 1700 }, crouch: { w: 600, h: 1100 }, air: { w: 600, h: 1400 } },
  throw: { startup: 5, active: 2, range: 900, damage: 120, tech: 7, recovery: 20, whiff: 20, techPush: 800, techRecovery: 10 },
  hitstop: { hit: 8, block: 6 },
  counter: { damagePct: 120, hitstun: 4 },
  chipPct: 10,
  scaling: { stepPct: 10, minPct: 30 },
  juggleMax: 6,
  launchVy: 100,
  juggleVy: 70,
  launchVx: 12,
  decay: { after: 90, every: 30, amount: 2, floor: 6 },
  knockdown: { soft: 20, hard: 40 },
  buffer: 5,
  simul: 2,
  meter: { max: 1000 },
  projectileRehit: 6,
  projectileMargin: 1000,
} as const;
```

- [ ] **Step 4: 写 `math.ts`**

```ts
export const idiv = (a: number, b: number): number => Math.trunc(a / b);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
/** total 平均分成 n 份时第 k 份（k 从 1 开始）的整数量；n 份之和恰好等于 total */
export const share = (total: number, n: number, k: number): number => idiv(total * k, n) - idiv(total * (k - 1), n);
```

- [ ] **Step 5: 写 `input.ts`**

```ts
import { RULES } from './rules';

export const BTN = { L: 1, H: 2, SP: 4, G: 8 } as const;
export type Button = keyof typeof BTN;
const BUTTONS = Object.keys(BTN) as Button[];

/** dir 用小键盘记法 1–9，屏幕绝对方向（6 = 屏幕右）；buttons 为 BTN 位掩码 */
export interface FrameInput { dir: number; buttons: number }

/** 转成相对朝向的方向：6 = 向前，4 = 向后 */
export const relDir = (dir: number, facing: 1 | -1): number =>
  facing === 1 ? dir : dir + (dir % 3 === 1 ? 2 : dir % 3 === 0 ? -2 : 0);

export interface InputState {
  prevButtons: number;
  prevRel: number;
  /** 最近一次按下的有效帧号 */
  press: Record<Button, number>;
  /** 最近一次被消费的那次按下的帧号 */
  used: Record<Button, number>;
  lastTap6: number;
  lastTap4: number;
  /** 本帧的相对方向 */
  dir: number;
  /** 本帧识别出的冲刺：6 前冲，4 后冲，0 无 */
  dash: 0 | 6 | 4;
}

const rec = (v: number): Record<Button, number> => ({ L: v, H: v, SP: v, G: v });
export const newInputState = (): InputState => ({
  prevButtons: 0, prevRel: 5, press: rec(-999), used: rec(-999), lastTap6: -999, lastTap4: -999, dir: 5, dash: 0,
});

/** 每个真实帧调用（打击停顿期间也调用）。af 是有效帧计数，打击停顿期间不增长，所以停顿期间的按键会被保留下来 */
export function feedInput(s: InputState, inp: FrameInput, facing: 1 | -1, af: number): void {
  const rel = relDir(inp.dir, facing);
  for (const k of BUTTONS) if (inp.buttons & BTN[k] && !(s.prevButtons & BTN[k])) s.press[k] = af;
  s.dash = 0;
  if (rel === 6 && s.prevRel !== 6) {
    if (af - s.lastTap6 <= RULES.dashWindow) { s.dash = 6; s.lastTap6 = -999; } else s.lastTap6 = af;
  }
  if (rel === 4 && s.prevRel !== 4) {
    if (af - s.lastTap4 <= RULES.dashWindow) { s.dash = 4; s.lastTap4 = -999; } else s.lastTap4 = af;
  }
  s.prevButtons = inp.buttons;
  s.prevRel = rel;
  s.dir = rel;
}

export const available = (s: InputState, b: Button, af: number): boolean => s.press[b] > s.used[b] && af - s.press[b] < RULES.buffer;
export const consume = (s: InputState, b: Button): void => { s.used[b] = s.press[b]; };
```

- [ ] **Step 6: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 7: 提交**

```bash
git add -A
git commit -m "feat(sim): rules table, integer helpers and input buffering

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: 状态类型、角色工具、世界与几何

**Files:**
- Create: `packages/sim/src/types.ts`, `packages/sim/src/fighter.ts`, `packages/sim/src/world.ts`, `packages/sim/src/geometry.ts`
- Test: `packages/sim/test/world.test.ts`

**Interfaces:**
- Consumes: `CompiledFighter`、`CompiledMove`、`Slot`（spec）；`RULES`、`clamp`、`newInputState`
- Produces:
  - `MODES`、`type Mode`、`PHASES`、`type Phase`、`type Side = 0 | 1`
  - `interface Fighter`、`interface Projectile`、`type SimEvent`、`interface World`
  - `NEUTRAL_MODES`、`FACE_MODES`
  - `moveOf(f)`、`totalFrames(m)`、`setMode(f, mode, dur?)`、`toNeutral(f)`、`startMove(f, slot)`、`gain(f, v)`
  - `interface WorldOptions { startX?: number }`、`newFighter(def)`、`createWorld(p1, p2, opts?)`、`startRound(w, n)`
  - `interface Box`、`interface C { x; y; r }`、`hurtBox(f)`、`toWorld(f, c)`、`circleBox(c, b)`、`circleCircle(a, b)`、`hurtExt(f)`、`circleTouchesFighter(c, o)`

- [ ] **Step 1: 写失败测试**

`packages/sim/test/world.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { createWorld, startRound } from '../src/world';
import { hurtBox, circleTouchesFighter, circleBox } from '../src/geometry';
import { startMove, setMode } from '../src/fighter';

const mk = (startX?: number) => createWorld(makeTestFighter('p1'), makeTestFighter('p2'), { startX });

describe('createWorld', () => {
  it('双方对称站位、面对面、满血', () => {
    const w = mk();
    const [a, b] = w.fighters;
    expect([a.x, b.x]).toEqual([-1500, 1500]);
    expect([a.facing, b.facing]).toEqual([1, -1]);
    expect([a.hp, b.hp]).toEqual([1000, 1000]);
    expect(w.round).toBe(1);
    expect(w.timer).toBe(3600);
    expect(w.phase).toBe('fight');
  });
  it('startRound 重置位置和血量，但保留能量', () => {
    const w = mk(400);
    w.fighters[0].hp = 10;
    w.fighters[0].x = 999;
    w.fighters[0].meter = 500;
    startRound(w, 2);
    expect(w.fighters[0].hp).toBe(1000);
    expect(w.fighters[0].x).toBe(-400);
    expect(w.fighters[0].meter).toBe(500);
    expect(w.round).toBe(2);
  });
});

describe('受击区', () => {
  it('站立 600×1700，蹲下 600×1100，空中 600×1400，倒地没有受击区', () => {
    const f = mk().fighters[0];
    expect(hurtBox(f)).toEqual({ x0: -1800, x1: -1200, y0: 0, y1: 1700 });
    setMode(f, 'crouch');
    expect(hurtBox(f)!.y1).toBe(1100);
    setMode(f, 'air'); f.air = true; f.y = 500;
    expect(hurtBox(f)).toEqual({ x0: -1800, x1: -1200, y0: 500, y1: 1900 });
    setMode(f, 'knockdown', 20); f.air = false; f.y = 0;
    expect(hurtBox(f)).toBeNull();
  });
  it('圆与盒相交按整数距离判断', () => {
    const b = { x0: 0, x1: 100, y0: 0, y1: 100 };
    expect(circleBox({ x: 150, y: 50, r: 50 }, b)).toBe(true);
    expect(circleBox({ x: 151, y: 50, r: 50 }, b)).toBe(false);
  });
  it('受击延伸：出招后段伸出的手脚也能被打到', () => {
    const w = mk(400);
    const p2 = w.fighters[1];
    const m = p2.def.moves['5H']!;
    startMove(p2, '5H');
    const probe = { x: 400 - (m.hurtExt[m.startup - 1]![0]!.x), y: 1250, r: 10 };
    p2.mf = 1;
    expect(circleTouchesFighter(probe, p2)).toBe(false);
    p2.mf = m.startup;
    expect(circleTouchesFighter(probe, p2)).toBe(true);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/sim/test/world.test.ts`
Expected: FAIL，提示无法解析 `../src/world`。

- [ ] **Step 3: 写 `types.ts`**

```ts
import type { CompiledFighter, Slot } from '@arena/spec';
import type { InputState } from './input';

export const MODES = [
  'stand', 'crouch', 'walk_f', 'walk_b', 'prejump', 'air', 'landing', 'dash_f', 'dash_b',
  'attack', 'throw', 'thrown', 'tech', 'recover', 'hitstun', 'blockstun', 'launched', 'knockdown', 'ko', 'win',
] as const;
export type Mode = (typeof MODES)[number];
export const PHASES = ['fight', 'roundEnd', 'matchEnd'] as const;
export type Phase = (typeof PHASES)[number];
export type Side = 0 | 1;

export interface Fighter {
  def: CompiledFighter;
  x: number; y: number; vx: number; vy: number;
  facing: 1 | -1;
  /** 是否处于跳跃或浮空的重力物理中 */
  air: boolean;
  /** 本次跳跃是否已经出过空中攻击 */
  airAtk: boolean;
  hp: number;
  meter: number;
  mode: Mode;
  /** 进入当前状态后经过的帧数（进入当帧为 0） */
  t: number;
  /** 计时类状态的持续帧数 */
  dur: number;
  crouching: boolean;
  move: Slot | null;
  /** 招式帧号（从 1 开始）；投技状态下复用为投技帧号 */
  mf: number;
  /** 本次出招是否已经接触过对手（命中或被防） */
  contact: boolean;
  airDir: -1 | 0 | 1;
  /** 作为防守方时的连段计数、连段开始的有效帧号、已用浮空点数 */
  combo: number;
  comboStart: number;
  juggle: number;
  kd: 'soft' | 'hard';
  inp: InputState;
}

export interface Projectile {
  owner: Side; slot: Slot;
  x: number; y: number; vx: number; r: number;
  life: number; hits: number; cooldown: number;
}

export type SimEvent =
  | { type: 'hit'; attacker: Side; slot: Slot | 'throw'; damage: number; counter: boolean; combo: number }
  | { type: 'block'; attacker: Side; slot: Slot; chip: number }
  | { type: 'throw_tech' }
  | { type: 'round_end'; winner: Side | null; reason: 'ko' | 'time' }
  | { type: 'match_end'; winner: Side | null };

export interface World {
  /** 真实帧计数（含打击停顿） */
  frame: number;
  /** 有效帧计数（不含打击停顿） */
  af: number;
  hitstop: number;
  startX: number;
  fighters: [Fighter, Fighter];
  projectiles: Projectile[];
  round: number;
  timer: number;
  wins: [number, number];
  draws: number;
  phase: Phase;
  pauseLeft: number;
  result: null | { winner: Side | null };
  /** 本帧产生的事件，每帧开头清空 */
  events: SimEvent[];
}
```

- [ ] **Step 4: 写 `fighter.ts`**

```ts
import type { CompiledMove, Slot } from '@arena/spec';
import { RULES } from './rules';
import type { Fighter, Mode } from './types';

export const NEUTRAL_MODES: readonly Mode[] = ['stand', 'crouch', 'walk_f', 'walk_b'];
export const FACE_MODES: readonly Mode[] = [...NEUTRAL_MODES, 'landing'];

export const moveOf = (f: Fighter): CompiledMove | null => (f.move ? f.def.moves[f.move] ?? null : null);
export const totalFrames = (m: CompiledMove): number => m.startup + m.active + m.recovery;

export function setMode(f: Fighter, mode: Mode, dur = 0): void {
  f.mode = mode;
  f.t = 0;
  f.dur = dur;
  f.move = null;
  f.mf = 0;
  f.contact = false;
  f.crouching = false;
}

/** 回到中立状态：按住下方向就蹲下，否则站立 */
export const toNeutral = (f: Fighter): void => setMode(f, f.inp.dir <= 3 ? 'crouch' : 'stand');

export function startMove(f: Fighter, slot: Slot): void {
  setMode(f, 'attack');
  f.move = slot;
  f.mf = 1;
  f.crouching = slot === '2L';
}

export const gain = (f: Fighter, v: number): void => { f.meter = Math.min(RULES.meter.max, f.meter + v); };
```

- [ ] **Step 5: 写 `world.ts`**

```ts
import type { CompiledFighter } from '@arena/spec';
import { setMode } from './fighter';
import { newInputState } from './input';
import { RULES } from './rules';
import type { Fighter, World } from './types';

export interface WorldOptions { startX?: number }

export const newFighter = (def: CompiledFighter): Fighter => ({
  def, x: 0, y: 0, vx: 0, vy: 0, facing: 1, air: false, airAtk: false, hp: RULES.hp, meter: 0,
  mode: 'stand', t: 0, dur: 0, crouching: false, move: null, mf: 0, contact: false, airDir: 0,
  combo: 0, comboStart: 0, juggle: 0, kd: 'soft', inp: newInputState(),
});

function place(f: Fighter, x: number, facing: 1 | -1): void {
  f.x = x; f.y = 0; f.vx = 0; f.vy = 0; f.facing = facing; f.air = false; f.airAtk = false;
  f.hp = RULES.hp;
  setMode(f, 'stand');
  f.combo = 0; f.comboStart = 0; f.juggle = 0;
  f.inp = newInputState();
}

export function startRound(w: World, n: number): void {
  w.round = n;
  w.timer = RULES.roundFrames;
  w.phase = 'fight';
  w.projectiles = [];
  w.hitstop = 0;
  place(w.fighters[0], -w.startX, 1);
  place(w.fighters[1], w.startX, -1);
}

export function createWorld(p1: CompiledFighter, p2: CompiledFighter, opts: WorldOptions = {}): World {
  const w: World = {
    frame: 0, af: 0, hitstop: 0, startX: opts.startX ?? RULES.startX,
    fighters: [newFighter(p1), newFighter(p2)], projectiles: [],
    round: 0, timer: 0, wins: [0, 0], draws: 0, phase: 'fight', pauseLeft: 0, result: null, events: [],
  };
  startRound(w, 1);
  return w;
}
```

- [ ] **Step 6: 写 `geometry.ts`**

```ts
import { moveOf } from './fighter';
import { clamp } from './math';
import { RULES } from './rules';
import type { Fighter } from './types';

export interface Box { x0: number; x1: number; y0: number; y1: number }
export interface C { x: number; y: number; r: number }

export function hurtBox(f: Fighter): Box | null {
  if (f.mode === 'knockdown') return null;
  const air = f.y > 0 || f.air;
  const crouch = !air && (f.mode === 'crouch' || f.crouching);
  const d = air ? RULES.hurt.air : crouch ? RULES.hurt.crouch : RULES.hurt.stand;
  return { x0: f.x - d.w / 2, x1: f.x + d.w / 2, y0: f.y, y1: f.y + d.h };
}

/** 把"面朝右、以角色原点为基准"的圆转换到世界坐标 */
export const toWorld = (f: Fighter, c: C): C => ({ x: f.x + f.facing * c.x, y: f.y + c.y, r: c.r });

export function circleBox(c: C, b: Box): boolean {
  const dx = c.x - clamp(c.x, b.x0, b.x1);
  const dy = c.y - clamp(c.y, b.y0, b.y1);
  return dx * dx + dy * dy <= c.r * c.r;
}

export function circleCircle(a: C, b: C): boolean {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const r = a.r + b.r;
  return dx * dx + dy * dy <= r * r;
}

/** 当前招式帧的受击延伸圆（世界坐标） */
export function hurtExt(f: Fighter): C[] {
  if (f.mode !== 'attack') return [];
  const m = moveOf(f)!;
  return (m.hurtExt[f.mf - 1] ?? []).map(c => toWorld(f, c));
}

export function circleTouchesFighter(c: C, o: Fighter): boolean {
  const b = hurtBox(o);
  if (b && circleBox(c, b)) return true;
  return hurtExt(o).some(e => circleCircle(c, e));
}
```

- [ ] **Step 7: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "feat(sim): world state, fighter helpers and hit geometry

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: 单帧推进骨架：计时、行动、位移、推挤、朝向

**Files:**
- Create: `packages/sim/src/tick.ts`, `packages/sim/src/act.ts`, `packages/sim/src/motion.ts`, `packages/sim/src/step.ts`
- Create: `packages/sim/test/helpers.ts`
- Test: `packages/sim/test/movement.test.ts`

**Interfaces:**
- Consumes: Task 6–7 的全部导出
- Produces:
  - `tickFighter(w, i)`
  - `act(w, i)`、`startGroundAttack(f, af): boolean`、`moveByStick(f)`、`tryAirAttack(f, af)`
  - `physics(w, i)`、`land(f)`、`wallLimit`、`separate(w)`、`faceEachOther(w)`
  - `step(w, inputs: readonly [FrameInput, FrameInput])`
  - 测试工具：`IN(dir?, ...buttons)`、`N`、`duel(startX?, p1?, p2?)`、`run(w, n, p1?, p2?)`、`until(w, pred, p1?, p2?, limit?)`、`hitEvent`、`blockEvent`

**单帧顺序**（后续任务都在这个顺序里插入）：
1. 喂输入（打击停顿期间也喂）；
2. 打击停顿期间直接返回；
3. 计时与状态迁移；
4. 读输入、发起动作；
5. 位移；
6. 推挤与墙；
7. 飞行道具（Task 11）；
8. 命中收集与结算（Task 9）；
9. 朝向；
10. 回合判定（Task 14）。

- [ ] **Step 1: 写测试工具**

`packages/sim/test/helpers.ts`:
```ts
import { makeTestFighter } from '@arena/spec/testing';
import type { CompiledFighter } from '@arena/spec';
import { BTN, type Button, type FrameInput } from '../src/input';
import { createWorld } from '../src/world';
import { step } from '../src/step';
import type { World } from '../src/types';

/** 构造一帧输入：dir 是屏幕绝对方向（P1 朝右，所以 P1 的"后"是 4；P2 朝左，P2 的"后"是 6） */
export const IN = (dir = 5, ...btns: Button[]): FrameInput => ({ dir, buttons: btns.reduce((m, b) => m | BTN[b], 0) });
export const N = IN();

export const duel = (startX = 1500, p1: CompiledFighter = makeTestFighter('p1'), p2: CompiledFighter = makeTestFighter('p2')): World =>
  createWorld(p1, p2, { startX });

export function run(w: World, n: number, p1: FrameInput = N, p2: FrameInput = N): void {
  for (let k = 0; k < n; k++) step(w, [p1, p2]);
}

export function until(w: World, pred: (w: World) => boolean, p1: FrameInput = N, p2: FrameInput = N, limit = 600): number {
  for (let k = 1; k <= limit; k++) {
    step(w, [p1, p2]);
    if (pred(w)) return k;
  }
  throw new Error('until: 条件在限制帧数内没有满足');
}

export const hitEvent = (w: World) => w.events.some(e => e.type === 'hit');
export const blockEvent = (w: World) => w.events.some(e => e.type === 'block');
```

- [ ] **Step 2: 写失败测试**

`packages/sim/test/movement.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { IN, N, duel, run, until } from './helpers';

describe('走路', () => {
  it('前走 40 u/帧，后走 32 u/帧', () => {
    const w = duel();
    run(w, 10, IN(6));
    expect(w.fighters[0].x).toBe(-1100);
    run(w, 10, IN(4));
    expect(w.fighters[0].x).toBe(-1420);
  });
  it('P2 朝左：按屏幕左方向是前进', () => {
    const w = duel();
    run(w, 10, N, IN(4));
    expect(w.fighters[1].x).toBe(1100);
    expect(w.fighters[1].mode).toBe('walk_f');
  });
  it('后退到墙边被挡住', () => {
    const w = duel();
    run(w, 300, IN(4));
    expect(w.fighters[0].x).toBe(-4750);
  });
  it('推挤：双方中心距离始终 ≥ 500', () => {
    const w = duel();
    for (let k = 0; k < 150; k++) {
      run(w, 1, IN(6));
      expect(w.fighters[1].x - w.fighters[0].x).toBeGreaterThanOrEqual(500);
    }
  });
});

describe('蹲与冲刺', () => {
  it('按住下方向进入蹲姿', () => {
    const w = duel();
    run(w, 1, IN(2));
    expect(w.fighters[0].mode).toBe('crouch');
  });
  it('前冲 18 帧，位移 1500', () => {
    const w = duel();
    run(w, 1, IN(6));
    run(w, 1, N);
    run(w, 1, IN(6));
    expect(w.fighters[0].mode).toBe('dash_f');
    run(w, 17, N);
    expect(w.fighters[0].x).toBe(-1500 + 40 + 1500);
    run(w, 1, N);
    expect(w.fighters[0].mode).toBe('stand');
  });
});

describe('跳跃', () => {
  it('垂直跳：起跳 4 帧，最高 1470，落地硬直后回到站立，水平位置不变', () => {
    const w = duel();
    run(w, 1, IN(8));
    expect(w.fighters[0].mode).toBe('prejump');
    let maxY = 0;
    until(w, ww => { maxY = Math.max(maxY, ww.fighters[0].y); return ww.fighters[0].mode === 'stand'; });
    expect(maxY).toBe(1470);
    expect(w.fighters[0].x).toBe(-1500);
  });
  it('跳过对手头顶后，落地时双方朝向翻转', () => {
    const w = duel(400);
    run(w, 1, IN(9));
    until(w, ww => ww.fighters[0].mode === 'stand');
    const [a, b] = w.fighters;
    expect(a.x).toBeGreaterThan(b.x);
    expect(a.facing).toBe(-1);
    expect(b.facing).toBe(1);
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm test packages/sim/test/movement.test.ts`
Expected: FAIL，提示无法解析 `../src/step`。

- [ ] **Step 4: 写 `tick.ts`**

```ts
import { moveOf, setMode, toNeutral, totalFrames } from './fighter';
import { RULES } from './rules';
import type { Side, World } from './types';

export function tickFighter(w: World, i: Side): void {
  const f = w.fighters[i];
  f.t++;
  switch (f.mode) {
    case 'attack':
      f.mf++;
      if (f.mf > totalFrames(moveOf(f)!)) {
        if (f.air) setMode(f, 'air');
        else toNeutral(f);
      }
      break;
    case 'prejump':
      if (f.t >= RULES.prejump) {
        setMode(f, 'air');
        f.air = true;
        f.airAtk = false;
        f.vy = RULES.jumpVy;
        f.vx = f.airDir * f.facing * RULES.jumpVx;
      }
      break;
    case 'dash_f': case 'dash_b': case 'landing': case 'recover': case 'tech':
    case 'hitstun': case 'blockstun': case 'knockdown':
      if (f.t >= f.dur) toNeutral(f);
      break;
  }
  if (f.mode !== 'hitstun' && f.mode !== 'launched') {
    f.combo = 0;
    f.juggle = 0;
  }
}
```

- [ ] **Step 5: 写 `act.ts`**

```ts
import { NEUTRAL_MODES, setMode, startMove } from './fighter';
import { available, consume } from './input';
import { RULES } from './rules';
import type { Fighter, Mode, Side, World } from './types';

export function act(w: World, i: Side): void {
  const f = w.fighters[i];
  if (f.mode === 'air') { tryAirAttack(f, w.af); return; }
  if (!NEUTRAL_MODES.includes(f.mode)) return;
  if (startGroundAttack(f, w.af)) return;
  moveByStick(f);
}

export function tryAirAttack(f: Fighter, af: number): void {
  if (f.airAtk || !available(f.inp, 'H', af)) return;
  consume(f.inp, 'H');
  if (f.def.moves['j.H']) {
    f.airAtk = true;
    startMove(f, 'j.H');
  }
}

/** 地面普通技：H → 5H（蹲下按 H 没有招式，不出招），L → 5L / 2L */
export function startGroundAttack(f: Fighter, af: number): boolean {
  const s = f.inp;
  const crouch = s.dir <= 3;
  if (available(s, 'H', af)) {
    consume(s, 'H');
    if (!crouch && f.def.moves['5H']) { startMove(f, '5H'); return true; }
  }
  if (available(s, 'L', af)) {
    consume(s, 'L');
    const slot = crouch ? '2L' : '5L';
    if (f.def.moves[slot]) { startMove(f, slot); return true; }
  }
  return false;
}

export function moveByStick(f: Fighter): void {
  const s = f.inp;
  if (s.dash === 6) { setMode(f, 'dash_f', RULES.dashF.frames); return; }
  if (s.dash === 4) { setMode(f, 'dash_b', RULES.dashB.frames); return; }
  if (s.dir >= 7) {
    setMode(f, 'prejump');
    f.airDir = s.dir === 7 ? -1 : s.dir === 9 ? 1 : 0;
    return;
  }
  const next: Mode = s.dir <= 3 ? 'crouch' : s.dir === 6 ? 'walk_f' : s.dir === 4 ? 'walk_b' : 'stand';
  if (next !== f.mode) setMode(f, next);
}
```

- [ ] **Step 6: 写 `motion.ts`**

```ts
import { FACE_MODES, setMode } from './fighter';
import { clamp, idiv, share } from './math';
import { RULES } from './rules';
import type { Fighter, Side, World } from './types';

export const wallLimit = RULES.stageHalf - RULES.pushHalf;

export function physics(w: World, i: Side): void {
  const f = w.fighters[i];
  switch (f.mode) {
    case 'walk_f': f.x += f.facing * RULES.walkF; break;
    case 'walk_b': f.x -= f.facing * RULES.walkB; break;
    case 'dash_f': f.x += f.facing * share(RULES.dashF.distance, RULES.dashF.frames, f.t + 1); break;
    case 'dash_b': f.x -= f.facing * share(RULES.dashB.distance, RULES.dashB.frames, f.t + 1); break;
  }
  if (f.air) {
    f.x += f.vx;
    f.y += f.vy;
    f.vy -= RULES.gravity;
    if (f.y <= 0) land(f);
  }
}

export function land(f: Fighter): void {
  f.y = 0; f.vy = 0; f.vx = 0; f.air = false;
  if (f.mode === 'launched') { setMode(f, 'knockdown', RULES.knockdown.soft); f.kd = 'soft'; }
  else setMode(f, 'landing', RULES.landing);
}

export function separate(w: World): void {
  const [a, b] = w.fighters;
  const min = 2 * RULES.pushHalf;
  const overlapping = () => Math.abs(a.y - b.y) < RULES.pushMaxDy && Math.abs(b.x - a.x) < min;
  const dirAB = () => (b.x !== a.x ? Math.sign(b.x - a.x) : a.facing);
  if (overlapping()) {
    const dir = dirAB();
    const ov = min - Math.abs(b.x - a.x);
    const half = idiv(ov, 2);
    a.x -= dir * half;
    b.x += dir * (ov - half);
  }
  a.x = clamp(a.x, -wallLimit, wallLimit);
  b.x = clamp(b.x, -wallLimit, wallLimit);
  if (overlapping()) {
    const dir = dirAB();
    if (Math.abs(a.x) === wallLimit) b.x = a.x + dir * min;
    else a.x = b.x - dir * min;
  }
}

export function faceEachOther(w: World): void {
  const [a, b] = w.fighters;
  for (const [f, o] of [[a, b], [b, a]] as const) {
    if (FACE_MODES.includes(f.mode) && o.x !== f.x) f.facing = o.x > f.x ? 1 : -1;
  }
}
```

- [ ] **Step 7: 写 `step.ts`**

```ts
import { act } from './act';
import { feedInput, type FrameInput } from './input';
import { faceEachOther, physics, separate } from './motion';
import { tickFighter } from './tick';
import type { World } from './types';

export function step(w: World, inputs: readonly [FrameInput, FrameInput]): void {
  w.frame++;
  w.events = [];
  feedInput(w.fighters[0].inp, inputs[0], w.fighters[0].facing, w.af);
  feedInput(w.fighters[1].inp, inputs[1], w.fighters[1].facing, w.af);
  if (w.phase === 'matchEnd') return;
  if (w.hitstop > 0) { w.hitstop--; return; }
  w.af++;
  tickFighter(w, 0); tickFighter(w, 1);
  act(w, 0); act(w, 1);
  physics(w, 0); physics(w, 1);
  separate(w);
  faceEachOther(w);
}
```

- [ ] **Step 8: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 9: 提交**

```bash
git add -A
git commit -m "feat(sim): frame step with movement, dash, jump, push and facing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: 打击命中、防御、反击、打击停顿与击退

**Files:**
- Create: `packages/sim/src/combat.ts`
- Modify: `packages/sim/src/step.ts`
- Test: `packages/sim/test/attack.test.ts`, `packages/sim/test/block.test.ts`

**Interfaces:**
- Consumes: `moveOf`、`setMode`、`gain`、`circleTouchesFighter`、`toWorld`、`wallLimit`、`isNormal`
- Produces:
  - `type HitCheck = { kind: 'strike'; attacker; slot; projectile? } | { kind: 'grab'; attacker }`
  - `type Stance = 'stand' | 'crouch' | null`
  - `blockStance(f)`、`guardAllows(guard, stance)`
  - `invulnerableTo(o, attackerAirborne, projectile)`
  - `decayedHitstun(stun, n, len)`
  - `collectHits(w)`、`resolveHits(w, hits)`
- 本任务一次性写完打击结算的全部规则：伤害递减、硬直递减、浮空和浮空点数、倒地、能量。其中连段相关的规则在 Task 10 测试。

- [ ] **Step 1: 写失败测试（命中）**

`packages/sim/test/attack.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { IN, N, duel, run } from './helpers';

describe('普通技', () => {
  it('5L 挥空：经过总帧数后回到站立', () => {
    const w = duel(2000);
    const m = w.fighters[0].def.moves['5L']!;
    const total = m.startup + m.active + m.recovery;
    run(w, 1, IN(5, 'L'));
    expect(w.fighters[0].mode).toBe('attack');
    expect(w.fighters[0].mf).toBe(1);
    run(w, total - 1);
    expect(w.fighters[0].mf).toBe(total);
    run(w, 1);
    expect(w.fighters[0].mode).toBe('stand');
  });
  it('5L 在第一个生效帧命中：扣 40 血，进入受击硬直，打击停顿 8 帧', () => {
    const w = duel(400);
    const m = w.fighters[0].def.moves['5L']!;
    run(w, 1, IN(5, 'L'));
    run(w, m.startup - 1);
    expect(w.fighters[1].hp).toBe(1000);
    run(w, 1);
    expect(w.fighters[1].hp).toBe(960);
    expect(w.fighters[1].mode).toBe('hitstun');
    expect(w.hitstop).toBe(8);
    const mf = w.fighters[0].mf;
    run(w, 8);
    expect(w.fighters[0].mf).toBe(mf);
    run(w, 1);
    expect(w.fighters[0].mf).toBe(mf + 1);
  });
  it('反击：打中处于前摇中的对手，伤害 ×1.2', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'L'), IN(5, 'H'));
    run(w, 20);
    expect(w.fighters[1].hp).toBe(952);
    expect(w.fighters[0].hp).toBe(1000);
  });
  it('同帧互中：双方都扣血，都不算反击', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'L'), IN(5, 'L'));
    run(w, 20);
    expect(w.fighters[0].hp).toBe(960);
    expect(w.fighters[1].hp).toBe(960);
  });
  it('一招对同一目标只结算一次', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'L'));
    run(w, 40);
    expect(w.fighters[1].hp).toBe(960);
  });
});
```

- [ ] **Step 2: 写失败测试（防御）**

`packages/sim/test/block.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { frameAdvantage } from '@arena/spec';
import { IN, N, duel, run, until, blockEvent } from './helpers';
import { step } from '../src/step';
import { guardAllows } from '../src/combat';

describe('防御段位', () => {
  it('段位规则：上段只能立防，下段只能蹲防，中段都能挡', () => {
    expect(guardAllows('high', 'stand')).toBe(true);
    expect(guardAllows('high', 'crouch')).toBe(false);
    expect(guardAllows('low', 'crouch')).toBe(true);
    expect(guardAllows('low', 'stand')).toBe(false);
    expect(guardAllows('mid', 'stand')).toBe(true);
    expect(guardAllows('mid', 'crouch')).toBe(true);
    expect(guardAllows('mid', null)).toBe(false);
  });
  it('5L 被立防：不扣血，进入防御硬直', () => {
    const w = duel(300);
    until(w, blockEvent, IN(5, 'L'), IN(6));
    expect(w.fighters[1].hp).toBe(1000);
    expect(w.fighters[1].mode).toBe('blockstun');
    expect(w.fighters[1].dur).toBe(12);
  });
  it('被防后的实测帧数优势 = frameAdvantage(blockstun, 招式)', () => {
    const w = duel(300);
    const m = w.fighters[0].def.moves['5L']!;
    until(w, blockEvent, IN(5, 'L'), IN(6));
    let p1Free = -1;
    let p2Free = -1;
    for (let k = 0; k < 80 && (p1Free < 0 || p2Free < 0); k++) {
      step(w, [N, N]);
      if (p1Free < 0 && w.fighters[0].mode === 'stand') p1Free = w.frame;
      if (p2Free < 0 && w.fighters[1].mode === 'stand') p2Free = w.frame;
    }
    expect(p2Free - p1Free).toBe(frameAdvantage(m.blockstun, m));
  });
  it('2L 是下段：立防挡不住，蹲防挡得住', () => {
    const a = duel(300);
    run(a, 1, IN(2, 'L'), IN(6));
    run(a, 20, N, IN(6));
    expect(a.fighters[1].hp).toBe(970);
    const b = duel(300);
    run(b, 1, IN(2, 'L'), IN(3));
    run(b, 20, N, IN(3));
    expect(b.fighters[1].hp).toBe(1000);
  });
  it('角落：防守方背靠墙时，击退转移到攻方身上', () => {
    const w = duel();
    w.fighters[0].x = 4100;
    w.fighters[1].x = 4750;
    until(w, blockEvent, IN(5, 'L'), IN(6));
    expect(w.fighters[1].x).toBe(4750);
    expect(w.fighters[0].x).toBe(3800);
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm test packages/sim/test/attack.test.ts packages/sim/test/block.test.ts`
Expected: FAIL，提示无法解析 `../src/combat`；attack.test 中的命中断言失败。

- [ ] **Step 4: 写 `combat.ts`**

```ts
import { isNormal, type Guard, type Slot } from '@arena/spec';
import { gain, moveOf, setMode } from './fighter';
import { circleTouchesFighter, toWorld } from './geometry';
import { clamp, idiv } from './math';
import { wallLimit } from './motion';
import { RULES } from './rules';
import type { Fighter, Mode, Projectile, Side, World } from './types';

export type HitCheck =
  | { kind: 'strike'; attacker: Side; slot: Slot; projectile?: Projectile }
  | { kind: 'grab'; attacker: Side };
type Strike = Extract<HitCheck, { kind: 'strike' }>;
export type Stance = 'stand' | 'crouch' | null;

/** 本帧的防御姿态：只看本帧的方向输入（按住后 = 立防，按住后下 = 蹲防）；防御硬直中保持原来的姿态 */
export function blockStance(f: Fighter): Stance {
  if (f.y > 0 || f.air) return null;
  const d = f.inp.dir;
  if (f.mode === 'blockstun') return d === 1 ? 'crouch' : d === 4 ? 'stand' : f.crouching ? 'crouch' : 'stand';
  if (f.mode !== 'stand' && f.mode !== 'crouch' && f.mode !== 'walk_f' && f.mode !== 'walk_b') return null;
  return d === 1 ? 'crouch' : d === 4 ? 'stand' : null;
}

export const guardAllows = (guard: Guard, stance: Stance): boolean =>
  stance !== null && (guard === 'mid' || (guard === 'high' && stance === 'stand') || (guard === 'low' && stance === 'crouch'));

export function invulnerableTo(o: Fighter, attackerAirborne: boolean, projectile: boolean): boolean {
  if (o.mode === 'knockdown' || o.mode === 'thrown') return true;
  const m = o.mode === 'attack' ? moveOf(o) : null;
  if (!m?.invuln || o.mf > m.invuln.frames) return false;
  return m.invuln.kind === 'all' || (attackerAirborne && !projectile);
}

/** 连段超过 90 帧后，每多 30 帧受击硬直减 2，下限 6 */
export function decayedHitstun(stun: number, n: number, len: number): number {
  if (n <= 1 || len <= RULES.decay.after) return stun;
  return Math.max(RULES.decay.floor, stun - RULES.decay.amount * idiv(len - RULES.decay.after, RULES.decay.every));
}

export function collectHits(w: World): HitCheck[] {
  const out: HitCheck[] = [];
  for (const i of [0, 1] as const) {
    const f = w.fighters[i];
    const o = w.fighters[1 - i]!;
    if (f.mode !== 'attack' || f.contact) continue;
    const m = moveOf(f)!;
    const k = f.mf - m.startup - 1;
    if (k < 0 || k >= m.active) continue;
    const circles = m.hit[k]!.map(c => toWorld(f, c));
    if (circles.length && !invulnerableTo(o, f.y > 0, false) && circles.some(c => circleTouchesFighter(c, o))) {
      out.push({ kind: 'strike', attacker: i, slot: f.move! });
    }
  }
  for (const p of w.projectiles) {
    const o = w.fighters[1 - p.owner]!;
    if (p.cooldown === 0 && p.hits > 0 && !invulnerableTo(o, false, true) && circleTouchesFighter({ x: p.x, y: p.y, r: p.r }, o)) {
      out.push({ kind: 'strike', attacker: p.owner, slot: p.slot, projectile: p });
    }
  }
  return out;
}

interface Snap { mode: Mode; y: number; air: boolean; crouch: boolean; stance: Stance; inStartup: boolean }
function snap(f: Fighter): Snap {
  const m = moveOf(f);
  return {
    mode: f.mode, y: f.y, air: f.air,
    crouch: f.mode === 'crouch' || f.crouching,
    stance: blockStance(f),
    inStartup: (f.mode === 'attack' && !!m && f.mf <= m.startup) || (f.mode === 'throw' && f.mf <= RULES.throw.startup),
  };
}

/** 同一帧的所有命中基于同一份快照同时结算 */
export function resolveHits(w: World, hits: HitCheck[]): void {
  if (hits.length === 0) return;
  const snaps = [snap(w.fighters[0]), snap(w.fighters[1])];
  let stop = 0;
  for (const h of hits) if (h.kind === 'strike') stop = Math.max(stop, applyStrike(w, h, snaps[1 - h.attacker]!));
  w.hitstop = Math.max(w.hitstop, stop);
}

function markContact(A: Fighter, p: Projectile | undefined): void {
  if (p) { p.hits--; p.cooldown = RULES.projectileRehit; } else A.contact = true;
}

/** 防守方被推 dx；若被墙挡住，近身攻击时把剩余距离反推给攻方 */
function push(A: Fighter, D: Fighter, dx: number, melee: boolean): void {
  const want = D.x + dx;
  D.x = clamp(want, -wallLimit, wallLimit);
  const over = want - D.x;
  if (melee && over !== 0) A.x = clamp(A.x - over, -wallLimit, wallLimit);
}

function launch(D: Fighter, already: boolean, dirX: 1 | -1): void {
  setMode(D, 'launched');
  D.air = true;
  D.vy = already ? RULES.juggleVy : RULES.launchVy;
  D.vx = dirX * RULES.launchVx;
}

function applyStrike(w: World, h: Strike, sd: Snap): number {
  const A = w.fighters[h.attacker];
  const D = w.fighters[1 - h.attacker]!;
  const m = A.def.moves[h.slot]!;
  const p = h.projectile;
  const dirX: 1 | -1 = p ? (p.vx < 0 ? -1 : 1) : A.facing;

  if (guardAllows(m.guard, sd.stance)) {
    markContact(A, p);
    const chip = isNormal(h.slot) ? 0 : idiv(m.damage * RULES.chipPct, 100);
    D.hp -= chip;
    setMode(D, 'blockstun', m.blockstun);
    D.crouching = sd.stance === 'crouch';
    push(A, D, dirX * m.pushback, !p);
    gain(A, idiv(m.damage, 2));
    gain(D, idiv(m.damage, 4));
    w.events.push({ type: 'block', attacker: h.attacker, slot: h.slot, chip });
    return RULES.hitstop.block;
  }

  if (sd.mode === 'launched' && D.juggle + m.juggle > RULES.juggleMax) return 0;
  markContact(A, p);
  const n = sd.mode === 'hitstun' || sd.mode === 'launched' ? D.combo + 1 : 1;
  if (n === 1) D.comboStart = w.af;
  D.combo = n;
  const counter = sd.inStartup;
  let dmg = idiv(m.damage * Math.max(RULES.scaling.minPct, 100 - RULES.scaling.stepPct * (n - 1)), 100);
  if (counter) dmg = idiv(dmg * RULES.counter.damagePct, 100);
  D.hp -= dmg;
  const stun = decayedHitstun(m.hitstun + (counter ? RULES.counter.hitstun : 0), n, w.af - D.comboStart);

  if (sd.y > 0 || sd.air || sd.mode === 'launched' || m.knockdown === 'launch') {
    D.juggle += m.juggle;
    launch(D, sd.mode === 'launched', dirX);
  } else if (m.knockdown === 'soft' || m.knockdown === 'hard') {
    setMode(D, 'knockdown', RULES.knockdown[m.knockdown]);
    D.kd = m.knockdown;
  } else {
    setMode(D, 'hitstun', stun);
    D.crouching = sd.crouch;
    push(A, D, dirX * m.pushback, !p);
  }
  gain(A, dmg);
  gain(D, idiv(dmg, 2));
  w.events.push({ type: 'hit', attacker: h.attacker, slot: h.slot, damage: dmg, counter, combo: n });
  return RULES.hitstop.hit;
}
```

- [ ] **Step 5: 把命中结算接进 `step.ts`**

用下面的内容替换 `packages/sim/src/step.ts`：
```ts
import { act } from './act';
import { collectHits, resolveHits } from './combat';
import { feedInput, type FrameInput } from './input';
import { faceEachOther, physics, separate } from './motion';
import { tickFighter } from './tick';
import type { World } from './types';

export function step(w: World, inputs: readonly [FrameInput, FrameInput]): void {
  w.frame++;
  w.events = [];
  feedInput(w.fighters[0].inp, inputs[0], w.fighters[0].facing, w.af);
  feedInput(w.fighters[1].inp, inputs[1], w.fighters[1].facing, w.af);
  if (w.phase === 'matchEnd') return;
  if (w.hitstop > 0) { w.hitstop--; return; }
  w.af++;
  tickFighter(w, 0); tickFighter(w, 1);
  act(w, 0); act(w, 1);
  physics(w, 0); physics(w, 1);
  separate(w);
  resolveHits(w, collectHits(w));
  faceEachOther(w);
}
```

- [ ] **Step 6: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 7: 提交**

```bash
git add -A
git commit -m "feat(sim): strike resolution, guard levels, counter hits, hitstop and corner push

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: 取消、必杀与超必杀的发动、能量槽，以及连段规则测试

**Files:**
- Modify: `packages/sim/src/act.ts`（整体替换 `act`，新增 `tryCancel`、`trySuper`、`trySpecial`）
- Test: `packages/sim/test/combo.test.ts`

**Interfaces:**
- Produces:
  - `trySuper(w, i): boolean`
  - `trySpecial(w, i): boolean`：方向 6 → `6SP`，方向 1/2/3 → `2SP`，其他 → `5SP`；自己的飞行道具还在场上时，不能再发动飞行道具招式

- [ ] **Step 1: 写失败测试**

`packages/sim/test/combo.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { DUMMY_MOVES, makeTestFighter } from '@arena/spec/testing';
import type { MoveDef } from '@arena/spec';
import { IN, N, duel, run, until, hitEvent, blockEvent } from './helpers';
import { decayedHitstun } from '../src/combat';

describe('取消与连段', () => {
  it('5L 命中后取消成 6SP：第二段伤害按 90% 计算', () => {
    const w = duel(400);
    until(w, hitEvent, IN(5, 'L'));
    run(w, 9, IN(6, 'SP'));
    expect(w.fighters[0].move).toBe('6SP');
    until(w, hitEvent);
    const e = w.events.find(x => x.type === 'hit');
    expect(e).toMatchObject({ slot: '6SP', damage: 81, combo: 2 });
    expect(w.fighters[1].hp).toBe(1000 - 40 - 81);
  });
  it('打击停顿期间按下的键被缓冲，停顿结束后仍能取消', () => {
    const w = duel(400);
    until(w, hitEvent, IN(5, 'L'));
    run(w, 1, IN(5, 'SP'));
    run(w, 8, N);
    expect(w.fighters[0].move).toBe('5SP');
  });
  it('挥空时不能取消', () => {
    const w = duel(2000);
    const m = w.fighters[0].def.moves['5L']!;
    run(w, 1, IN(5, 'L'));
    run(w, m.startup + m.active + 1);
    run(w, 1, IN(5, 'SP'));
    expect(w.fighters[0].move).toBe('5L');
  });
  it('必杀被防时削血 10%', () => {
    const w = duel();
    w.fighters[0].x = 4100;
    w.fighters[1].x = 4750;
    until(w, blockEvent, IN(6, 'SP'), IN(6));
    expect(w.events.find(e => e.type === 'block')).toMatchObject({ slot: '6SP', chip: 9 });
    expect(w.fighters[1].hp).toBe(991);
  });
});

describe('浮空点数上限', () => {
  const launcher = { def: { ...DUMMY_MOVES['5L'].def, knockdown: 'launch', juggle: 4 } as MoveDef, geo: DUMMY_MOVES['5L'].geo };
  const rush = (juggle: number) => ({
    def: { ...DUMMY_MOVES['6SP'].def, juggle, rush: { distance: 500, fromFrame: 4, toFrame: 16 } } as MoveDef,
    geo: DUMMY_MOVES['6SP'].geo,
  });
  it('浮空点数总和 ≤ 6 时追击命中', () => {
    const w = duel(400, makeTestFighter('p1', { '5L': launcher, '6SP': rush(2) }));
    until(w, hitEvent, IN(5, 'L'));
    expect(w.fighters[1].mode).toBe('launched');
    run(w, 9, IN(6, 'SP'));
    until(w, hitEvent);
    expect(w.fighters[1].hp).toBe(1000 - 40 - 81);
  });
  it('超过 6 点时追击不生效', () => {
    const w = duel(400, makeTestFighter('p1', { '5L': launcher, '6SP': rush(4) }));
    until(w, hitEvent, IN(5, 'L'));
    run(w, 9, IN(6, 'SP'));
    run(w, 40);
    expect(w.fighters[1].hp).toBe(960);
  });
});

describe('硬直递减', () => {
  it('连段 90 帧内不递减，之后每 30 帧减 2，下限 6', () => {
    expect(decayedHitstun(20, 1, 500)).toBe(20);
    expect(decayedHitstun(20, 2, 90)).toBe(20);
    expect(decayedHitstun(20, 2, 150)).toBe(16);
    expect(decayedHitstun(10, 3, 400)).toBe(6);
  });
});

describe('能量与超必杀', () => {
  it('命中时攻方得伤害 ×1，被打方得 ×0.5', () => {
    const w = duel(400);
    until(w, hitEvent, IN(5, 'L'));
    expect(w.fighters[0].meter).toBe(40);
    expect(w.fighters[1].meter).toBe(20);
  });
  it('能量满时 SP+H 发动超必杀并清空能量', () => {
    const w = duel(2000);
    w.fighters[0].meter = 1000;
    run(w, 1, IN(5, 'SP', 'H'));
    expect(w.fighters[0].move).toBe('super');
    expect(w.fighters[0].meter).toBe(0);
  });
  it('能量不足时 SP+H 退化为 5SP', () => {
    const w = duel(2000);
    run(w, 1, IN(5, 'SP', 'H'));
    expect(w.fighters[0].move).toBe('5SP');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/sim/test/combo.test.ts`
Expected: FAIL：取消、削血、超必杀相关断言失败（`move` 不是 `6SP` / `super` 等）；硬直递减和"命中时能量"两组测试应该已经 PASS。

- [ ] **Step 3: 修改 `act.ts`**

把 `act.ts` 顶部的 import 和 `act` 函数整体替换成下面的内容，并在文件末尾追加 `tryCancel`、`trySuper`、`trySpecial`。`tryAirAttack`、`startGroundAttack`、`moveByStick` 保持不变。
```ts
import { isNormal, type Slot } from '@arena/spec';
import { moveOf, NEUTRAL_MODES, setMode, startMove } from './fighter';
import { available, consume } from './input';
import { RULES } from './rules';
import type { Fighter, Mode, Side, World } from './types';

export function act(w: World, i: Side): void {
  const f = w.fighters[i];
  if (f.mode === 'attack') { if (f.contact && !f.air) tryCancel(w, i); return; }
  if (f.mode === 'air') { tryAirAttack(f, w.af); return; }
  if (!NEUTRAL_MODES.includes(f.mode)) return;
  if (trySuper(w, i)) return;
  if (trySpecial(w, i)) return;
  if (startGroundAttack(f, w.af)) return;
  moveByStick(f);
}
```

文件末尾追加：
```ts
function tryCancel(w: World, i: Side): void {
  const f = w.fighters[i];
  const m = moveOf(f)!;
  if (m.cancel?.includes('super') && trySuper(w, i)) return;
  if (m.cancel?.includes('special') && isNormal(f.move!)) trySpecial(w, i);
}

export function trySuper(w: World, i: Side): boolean {
  const f = w.fighters[i];
  const s = f.inp;
  if (!f.def.moves.super || f.meter < RULES.meter.max) return false;
  if (!available(s, 'SP', w.af) || !available(s, 'H', w.af) || Math.abs(s.press.SP - s.press.H) > RULES.simul) return false;
  consume(s, 'SP');
  consume(s, 'H');
  f.meter -= RULES.meter.max;
  startMove(f, 'super');
  return true;
}

export function trySpecial(w: World, i: Side): boolean {
  const f = w.fighters[i];
  const s = f.inp;
  if (!available(s, 'SP', w.af)) return false;
  const slot: Slot = s.dir === 6 ? '6SP' : s.dir <= 3 ? '2SP' : '5SP';
  const m = f.def.moves[slot];
  if (!m) return false;
  if (m.block === 'projectile' && w.projectiles.some(p => p.owner === i)) return false;
  consume(s, 'SP');
  startMove(f, slot);
  return true;
}
```

- [ ] **Step 4: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。（突进位移要到 Task 12 才实现。本任务的测试都安排成"不靠突进位移也能打中"：削血测试让防守方背靠墙；取消连段和浮空追击的距离在攻击圆的覆盖范围内。）

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "feat(sim): cancels, specials, super and meter with combo rule tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: 飞行道具

**Files:**
- Create: `packages/sim/src/projectile.ts`
- Modify: `packages/sim/src/step.ts`
- Test: `packages/sim/test/projectile.test.ts`

**Interfaces:**
- Produces:
  - `advanceProjectiles(w)`：已有的飞行道具前进 → 互相抵消 → 在 spawn 帧生成新的（新生成的当帧不前进）
  - `pruneProjectiles(w)`

- [ ] **Step 1: 写失败测试**

`packages/sim/test/projectile.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { IN, N, duel, run, until, hitEvent } from './helpers';

describe('飞行道具', () => {
  it('在 spawn 帧生成，匀速前进，命中后消失', () => {
    const w = duel(1500);
    const m = w.fighters[0].def.moves['5SP']!;
    run(w, 1, IN(5, 'SP'));
    run(w, m.spawn!.frame - 2);
    expect(w.projectiles).toHaveLength(0);
    run(w, 1);
    expect(w.projectiles).toHaveLength(1);
    expect(w.projectiles[0]).toMatchObject({ owner: 0, x: -900, y: 1200, vx: 60 });
    run(w, 1);
    expect(w.projectiles[0]!.x).toBe(-840);
    until(w, hitEvent);
    expect(w.fighters[1].hp).toBe(940);
    expect(w.projectiles).toHaveLength(0);
  });
  it('自己的飞行道具还在场上时，不能再发动', () => {
    const w = duel(1500);
    run(w, 1, IN(5, 'SP'));
    until(w, ww => ww.fighters[0].mode === 'stand');
    expect(w.projectiles).toHaveLength(1);
    run(w, 1, IN(5, 'SP'));
    expect(w.fighters[0].mode).toBe('stand');
    expect(w.projectiles).toHaveLength(1);
  });
  it('双方的飞行道具相撞后一起消失', () => {
    const w = duel(1500);
    run(w, 1, IN(5, 'SP'), IN(5, 'SP'));
    run(w, 100);
    expect(w.projectiles).toHaveLength(0);
    expect(w.fighters[0].hp).toBe(1000);
    expect(w.fighters[1].hp).toBe(1000);
  });
  it('施放者在生成帧之前被打断，就不生成飞行道具', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'SP'), IN(5, 'L'));
    run(w, 40);
    expect(w.projectiles).toHaveLength(0);
    expect(w.fighters[0].hp).toBe(952);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/sim/test/projectile.test.ts`
Expected: FAIL：没有生成飞行道具，`projectiles` 长度为 0。

- [ ] **Step 3: 写 `projectile.ts`**

```ts
import { moveOf } from './fighter';
import { circleCircle } from './geometry';
import { RULES } from './rules';
import type { World } from './types';

export function advanceProjectiles(w: World): void {
  for (const p of w.projectiles) {
    p.x += p.vx;
    p.life--;
    if (p.cooldown > 0) p.cooldown--;
  }
  for (const p of w.projectiles) {
    for (const q of w.projectiles) {
      if (p.owner === 0 && q.owner === 1 && p.hits > 0 && q.hits > 0 && circleCircle(p, q)) { p.hits = 0; q.hits = 0; }
    }
  }
  for (const i of [0, 1] as const) {
    const f = w.fighters[i];
    const m = f.mode === 'attack' ? moveOf(f) : null;
    if (m?.block === 'projectile' && m.spawn && f.mf === m.spawn.frame && !w.projectiles.some(p => p.owner === i)) {
      w.projectiles.push({
        owner: i, slot: f.move!, x: f.x + f.facing * m.spawn.x, y: f.y + m.spawn.y,
        vx: f.facing * m.projectile.speed, r: m.projectile.radius, life: m.projectile.lifetime, hits: m.projectile.hits, cooldown: 0,
      });
    }
  }
  pruneProjectiles(w);
}

export function pruneProjectiles(w: World): void {
  const lim = RULES.stageHalf + RULES.projectileMargin;
  w.projectiles = w.projectiles.filter(p => p.hits > 0 && p.life > 0 && Math.abs(p.x) <= lim);
}
```

- [ ] **Step 4: 接进 `step.ts`**

在 `step.ts` 中加 import：
```ts
import { advanceProjectiles, pruneProjectiles } from './projectile';
```
并把
```ts
  separate(w);
  resolveHits(w, collectHits(w));
```
替换为：
```ts
  separate(w);
  advanceProjectiles(w);
  resolveHits(w, collectHits(w));
  pruneProjectiles(w);
```

- [ ] **Step 5: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "feat(sim): projectiles with spawn, travel, clash and one-at-a-time rule

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: 突进与对空积木（位移、上升、无敌）

**Files:**
- Modify: `packages/sim/src/motion.ts`（`physics` 的 switch 新增 `attack` 分支）
- Test: `packages/sim/test/blocks.test.ts`

**Interfaces:**
- Produces:
  - 突进在 `fromFrame..toFrame` 内把 `distance` 平均分到每帧，向前推进；
  - 对空技在生效段把 `rise` 平均分到每帧上升，在收招段等量下降，收招结束时回到地面；
  - 无敌规则（`invulnerableTo`）在 Task 9 已经实现，这里补测试。

- [ ] **Step 1: 写失败测试**

`packages/sim/test/blocks.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { IN, N, duel, run } from './helpers';
import { startMove } from '../src/fighter';
import { invulnerableTo } from '../src/combat';

describe('突进 rush', () => {
  it('整招结束时恰好前进 distance', () => {
    const w = duel(3000);
    const m = w.fighters[0].def.moves['6SP']!;
    run(w, 1, IN(6, 'SP'));
    run(w, m.startup + m.active + m.recovery - 1);
    expect(w.fighters[0].x).toBe(-3000 + 1500);
  });
});

describe('对空 anti_air', () => {
  it('生效段上升到 rise，收招结束回到地面', () => {
    const w = duel(3000);
    const m = w.fighters[0].def.moves['2SP']!;
    run(w, 1, IN(2, 'SP'));
    let maxY = 0;
    for (let k = 0; k < m.startup + m.active + m.recovery - 1; k++) {
      run(w, 1);
      maxY = Math.max(maxY, w.fighters[0].y);
    }
    expect(maxY).toBe(800);
    expect(w.fighters[0].y).toBe(0);
    run(w, 1);
    expect(w.fighters[0].mode).toBe('stand');
  });
  it('无敌只覆盖前 8 帧，且只对空中攻击生效', () => {
    const w = duel();
    const f = w.fighters[0];
    startMove(f, '2SP');
    f.mf = 5;
    expect(invulnerableTo(f, true, false)).toBe(true);
    expect(invulnerableTo(f, false, false)).toBe(false);
    expect(invulnerableTo(f, true, true)).toBe(false);
    f.mf = 9;
    expect(invulnerableTo(f, true, false)).toBe(false);
  });
  it('超必杀的全身无敌对地面攻击也有效', () => {
    const w = duel();
    const f = w.fighters[0];
    startMove(f, 'super');
    f.mf = 3;
    expect(invulnerableTo(f, false, false)).toBe(true);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/sim/test/blocks.test.ts`
Expected: FAIL："突进"和"对空上升"两条失败（没有位移）；无敌相关断言 PASS。

- [ ] **Step 3: 修改 `motion.ts` 的 `physics`**

在 `physics` 的 `switch (f.mode)` 里，紧接 `case 'dash_b': ...` 之后加入下面的分支，并在文件顶部加上 `import { moveOf } from './fighter';`（和现有的 `FACE_MODES, setMode` 合并成一条 import）：
```ts
    case 'attack': {
      const m = moveOf(f)!;
      if (m.block === 'rush' && f.mf >= m.rush.fromFrame && f.mf <= m.rush.toFrame) {
        f.x += f.facing * share(m.rush.distance, m.rush.toFrame - m.rush.fromFrame + 1, f.mf - m.rush.fromFrame + 1);
      }
      if (m.block === 'anti_air') {
        const a0 = m.startup + 1;
        const a1 = m.startup + m.active;
        if (f.mf >= a0 && f.mf <= a1) f.y += share(m.antiAir.rise, m.active, f.mf - a0 + 1);
        else if (f.mf > a1 && m.recovery > 0) f.y -= share(m.antiAir.rise, m.recovery, f.mf - a1);
      }
      break;
    }
```

- [ ] **Step 4: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。Task 10 的连段测试在加入突进位移后仍然 PASS（突进只会让攻方更贴近）。

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "feat(sim): rush displacement and anti-air rise with invulnerability tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: 投技与拆投

**Files:**
- Create: `packages/sim/src/throw.ts`
- Modify: `packages/sim/src/tick.ts`、`packages/sim/src/act.ts`、`packages/sim/src/combat.ts`
- Test: `packages/sim/test/throw.test.ts`

**Interfaces:**
- Produces:
  - `startThrow(f)`、`canBeThrown(o)`、`grab(w, attacker)`、`tickThrown(w, i)`、`techThrow(w)`
  - 投技帧：第 1–5 帧前摇，第 6–7 帧判定，判定距离 ≤ 900；落空收招 20 帧
  - 被投方在 7 帧内按 G 拆投，否则受 120 伤害并硬倒地
  - 同一帧里，投技方如果被打中，投技作废；双方同时投中则互相拆投

- [ ] **Step 1: 写失败测试**

`packages/sim/test/throw.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { IN, N, duel, run, until, hitEvent } from './helpers';
import { collectHits, resolveHits } from '../src/combat';
import { startMove } from '../src/fighter';
import { startThrow } from '../src/throw';

describe('投技', () => {
  it('近距离投中：7 帧后造成 120 伤害并硬倒地', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'G'));
    until(w, ww => ww.fighters[1].mode === 'thrown');
    until(w, hitEvent);
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ slot: 'throw', damage: 120 });
    expect(w.fighters[1].hp).toBe(880);
    expect(w.fighters[1].mode).toBe('knockdown');
    expect(w.fighters[0].mode).toBe('recover');
  });
  it('被投方在窗口内按 G 拆投：不扣血，双方被推开', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'G'));
    until(w, ww => ww.fighters[1].mode === 'thrown');
    const gap = w.fighters[1].x - w.fighters[0].x;
    run(w, 1, N, IN(5, 'G'));
    expect(w.events.some(e => e.type === 'throw_tech')).toBe(true);
    expect(w.fighters[1].hp).toBe(1000);
    expect(w.fighters[0].mode).toBe('tech');
    expect(w.fighters[1].x - w.fighters[0].x).toBe(gap + 800);
  });
  it('距离太远时落空，收招 20 帧', () => {
    const w = duel(2000);
    run(w, 1, IN(5, 'G'));
    run(w, 7);
    expect(w.fighters[0].mode).toBe('recover');
    run(w, 20);
    expect(w.fighters[0].mode).toBe('stand');
  });
  it('不能投空中的对手', () => {
    const w = duel(400);
    run(w, 1, N, IN(8));
    run(w, 4);
    run(w, 1, IN(5, 'G'));
    let thrown = false;
    for (let k = 0; k < 10; k++) { run(w, 1); thrown ||= w.fighters[1].mode === 'thrown'; }
    expect(thrown).toBe(false);
    expect(w.fighters[1].hp).toBe(1000);
  });
  it('同一帧打击与投技：打击优先，被打中的一方投技作废', () => {
    const w = duel(400);
    const [p1, p2] = w.fighters;
    startThrow(p1);
    p1.mf = 6;
    startMove(p2, '5L');
    p2.mf = p2.def.moves['5L']!.startup + 1;
    resolveHits(w, collectHits(w));
    expect(p1.hp).toBe(960);
    expect(p1.mode).toBe('hitstun');
    expect(p2.mode).toBe('attack');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/sim/test/throw.test.ts`
Expected: FAIL，提示无法解析 `../src/throw`。

- [ ] **Step 3: 写 `throw.ts`**

```ts
import { gain, moveOf, setMode } from './fighter';
import { available, consume } from './input';
import { clamp, idiv } from './math';
import { wallLimit } from './motion';
import { RULES } from './rules';
import type { Fighter, Mode, Side, World } from './types';

const UNTHROWABLE: readonly Mode[] = ['hitstun', 'blockstun', 'launched', 'knockdown', 'thrown', 'tech', 'ko', 'win'];

export function startThrow(f: Fighter): void {
  setMode(f, 'throw');
  f.mf = 1;
}

export function canBeThrown(o: Fighter): boolean {
  if (o.y > 0 || o.air || UNTHROWABLE.includes(o.mode)) return false;
  const m = o.mode === 'attack' ? moveOf(o) : null;
  return !(m?.invuln?.kind === 'all' && o.mf <= m.invuln.frames);
}

export function grab(w: World, i: Side): void {
  w.fighters[i].contact = true;
  setMode(w.fighters[1 - i]!, 'thrown', RULES.throw.tech);
}

export function techThrow(w: World): void {
  const [a, b] = w.fighters;
  const dir = b.x !== a.x ? Math.sign(b.x - a.x) : a.facing;
  const half = idiv(RULES.throw.techPush, 2);
  a.x = clamp(a.x - dir * half, -wallLimit, wallLimit);
  b.x = clamp(b.x + dir * half, -wallLimit, wallLimit);
  setMode(a, 'tech', RULES.throw.techRecovery);
  setMode(b, 'tech', RULES.throw.techRecovery);
  w.events.push({ type: 'throw_tech' });
}

/** 被投方每帧调用：窗口内按 G 就拆投，窗口结束时投技成立 */
export function tickThrown(w: World, i: Side): void {
  const D = w.fighters[i];
  const A = w.fighters[1 - i]!;
  if (available(D.inp, 'G', w.af)) { consume(D.inp, 'G'); techThrow(w); return; }
  if (D.t < D.dur) return;
  const dmg = RULES.throw.damage;
  D.hp -= dmg;
  setMode(D, 'knockdown', RULES.knockdown.hard);
  D.kd = 'hard';
  setMode(A, 'recover', RULES.throw.recovery);
  gain(A, dmg);
  gain(D, idiv(dmg, 2));
  w.events.push({ type: 'hit', attacker: (1 - i) as Side, slot: 'throw', damage: dmg, counter: false, combo: 1 });
}
```

- [ ] **Step 4: 修改 `tick.ts`**

加 import：
```ts
import { tickThrown } from './throw';
```
在 `switch (f.mode)` 里加两个分支（放在 `case 'prejump'` 之前）：
```ts
    case 'throw':
      f.mf++;
      if (!f.contact && f.mf > RULES.throw.startup + RULES.throw.active) setMode(f, 'recover', RULES.throw.whiff);
      break;
    case 'thrown':
      tickThrown(w, i);
      break;
```

- [ ] **Step 5: 修改 `act.ts`**

加 import：
```ts
import { startThrow } from './throw';
```
在 `act` 里 `if (trySuper(w, i)) return;` 的下一行插入：
```ts
  if (available(f.inp, 'G', w.af)) { consume(f.inp, 'G'); startThrow(f); return; }
```

- [ ] **Step 6: 修改 `combat.ts`**

加 import：
```ts
import { canBeThrown, grab, techThrow } from './throw';
```
把 `collectHits` 第一个循环的循环体替换为（在打击检测之前先做投技判定）：
```ts
    const f = w.fighters[i];
    const o = w.fighters[1 - i]!;
    if (f.mode === 'throw' && !f.contact && f.mf > RULES.throw.startup && f.mf <= RULES.throw.startup + RULES.throw.active
      && canBeThrown(o) && Math.abs(o.x - f.x) <= RULES.throw.range) {
      out.push({ kind: 'grab', attacker: i });
    }
    if (f.mode !== 'attack' || f.contact) continue;
    const m = moveOf(f)!;
    const k = f.mf - m.startup - 1;
    if (k < 0 || k >= m.active) continue;
    const circles = m.hit[k]!.map(c => toWorld(f, c));
    if (circles.length && !invulnerableTo(o, f.y > 0, false) && circles.some(c => circleTouchesFighter(c, o))) {
      out.push({ kind: 'strike', attacker: i, slot: f.move! });
    }
```
把 `resolveHits` 替换为：
```ts
export function resolveHits(w: World, hits: HitCheck[]): void {
  if (hits.length === 0) return;
  const snaps = [snap(w.fighters[0]), snap(w.fighters[1])];
  let stop = 0;
  for (const h of hits) if (h.kind === 'strike') stop = Math.max(stop, applyStrike(w, h, snaps[1 - h.attacker]!));
  w.hitstop = Math.max(w.hitstop, stop);
  // 投技放在打击之后结算：投技方如果在本帧被打中或被防住，就不再处于 throw 状态，投技自然作废
  const grabs = hits.filter(h => h.kind === 'grab' && w.fighters[h.attacker].mode === 'throw' && canBeThrown(w.fighters[1 - h.attacker]!));
  if (grabs.length === 2) techThrow(w);
  else if (grabs.length === 1) grab(w, grabs[0]!.attacker);
}
```

- [ ] **Step 7: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "feat(sim): throws, throw tech and strike-beats-throw resolution

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 14: 回合与比赛、状态哈希、回放、确定性

**Files:**
- Create: `packages/sim/src/round.ts`, `packages/sim/src/hash.ts`, `packages/sim/src/replay.ts`, `packages/sim/src/index.ts`
- Modify: `packages/sim/src/step.ts`
- Test: `packages/sim/test/round.test.ts`, `packages/sim/test/determinism.test.ts`

**Interfaces:**
- Produces:
  - `checkRound(w)`、`tickRoundEnd(w)`
  - `hashWorld(w): string`（8 位十六进制，FNV-1a）
  - `RULES_VERSION = 'rules-0.3'`
  - `interface Replay`、`packInput`、`unpackInput`、`type InputSource = (w) => readonly [FrameInput, FrameInput]`
  - `runMatch(p1, p2, source, opts?) → { world, replay }`、`playReplay(p1, p2, replay) → { world, checkpoints }`
  - `@arena/sim` 导出入口：P0c 的渲染和 P1 的 harness 只通过这个入口使用内核

- [ ] **Step 1: 写失败测试（回合）**

`packages/sim/test/round.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { IN, N, duel, run, until, hitEvent } from './helpers';

describe('回合', () => {
  it('KO：赢一局，暂停后开始下一局，血量和位置重置、能量保留', () => {
    const w = duel(400);
    w.fighters[1].hp = 30;
    until(w, hitEvent, IN(5, 'L'));
    expect(w.events).toContainEqual({ type: 'round_end', winner: 0, reason: 'ko' });
    expect(w.wins).toEqual([1, 0]);
    expect(w.phase).toBe('roundEnd');
    until(w, ww => ww.phase === 'fight');
    expect(w.round).toBe(2);
    expect(w.fighters.map(f => f.hp)).toEqual([1000, 1000]);
    expect(w.fighters.map(f => f.x)).toEqual([-400, 400]);
    expect(w.fighters[0].meter).toBe(40);
  });
  it('时间到：血多的一方赢', () => {
    const w = duel();
    w.timer = 3;
    w.fighters[1].hp = 900;
    run(w, 3);
    expect(w.events).toContainEqual({ type: 'round_end', winner: 0, reason: 'time' });
  });
  it('同帧双 KO 判平局', () => {
    const w = duel(400);
    w.fighters[0].hp = 40;
    w.fighters[1].hp = 40;
    until(w, ww => ww.events.some(e => e.type === 'round_end'), IN(5, 'L'), IN(5, 'L'));
    expect(w.draws).toBe(1);
    expect(w.wins).toEqual([0, 0]);
  });
  it('先赢两局者获胜，比赛结束后不再推进', () => {
    const w = duel(400);
    w.wins = [1, 0];
    w.fighters[1].hp = 30;
    until(w, hitEvent, IN(5, 'L'));
    expect(w.phase).toBe('matchEnd');
    expect(w.result).toEqual({ winner: 0 });
    const x = w.fighters[0].x;
    run(w, 30, IN(6));
    expect(w.fighters[0].x).toBe(x);
  });
  it('打满 5 局仍平分时，比赛判平', () => {
    const w = duel(400);
    w.round = 5;
    w.wins = [1, 1];
    w.fighters[0].hp = 40;
    w.fighters[1].hp = 40;
    until(w, ww => ww.phase === 'matchEnd', IN(5, 'L'), IN(5, 'L'));
    expect(w.result).toEqual({ winner: null });
  });
});
```

- [ ] **Step 2: 写失败测试（确定性）**

`packages/sim/test/determinism.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { runMatch, playReplay, hashWorld, type InputSource, type FrameInput } from '../src/index';
import { duel } from './helpers';

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
}
function randomSource(seed: number): InputSource {
  const r = lcg(seed);
  const one = (): FrameInput => {
    const v = r();
    return { dir: 1 + (v % 9), buttons: (v >>> 8) % 100 < 15 ? (v >>> 16) & 15 : 0 };
  };
  return () => [one(), one()];
}
const P1 = makeTestFighter('p1');
const P2 = makeTestFighter('p2');

describe('确定性', () => {
  it('同一输入跑两次，每个检查点的哈希都一致', () => {
    const a = runMatch(P1, P2, randomSource(7), { maxFrames: 3000 });
    const b = runMatch(P1, P2, randomSource(7), { maxFrames: 3000 });
    expect(a.replay.checkpoints).toEqual(b.replay.checkpoints);
    expect(a.replay.checkpoints.length).toBeGreaterThan(1);
  });
  it('不同输入得到不同的结果', () => {
    const a = runMatch(P1, P2, randomSource(7), { maxFrames: 3000 });
    const b = runMatch(P1, P2, randomSource(8), { maxFrames: 3000 });
    expect(a.replay.checkpoints.at(-1)).not.toBe(b.replay.checkpoints.at(-1));
  });
  it('回放能逐个检查点复现原对局', () => {
    const a = runMatch(P1, P2, randomSource(11), { maxFrames: 3000 });
    const r = playReplay(P1, P2, JSON.parse(JSON.stringify(a.replay)));
    expect(r.checkpoints).toEqual(a.replay.checkpoints);
  });
  it('随机对局在帧数上限内能正常结束', () => {
    const a = runMatch(P1, P2, randomSource(3), { maxFrames: 40000 });
    expect(a.world.phase).toBe('matchEnd');
  });
  it('回放的角色 id 不一致时拒绝回放', () => {
    const a = runMatch(P1, P2, randomSource(1), { maxFrames: 60 });
    expect(() => playReplay(P2, P1, a.replay)).toThrow(/角色/);
  });
  it('哈希会随状态变化', () => {
    const w = duel();
    const h = hashWorld(w);
    w.fighters[0].x += 1;
    expect(hashWorld(w)).not.toBe(h);
  });
  it('金样回放：规则改动导致结果变化时，这个快照会报警', () => {
    const a = runMatch(P1, P2, randomSource(42), { maxFrames: 1200 });
    expect(a.replay.checkpoints).toMatchSnapshot();
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm test packages/sim/test/round.test.ts packages/sim/test/determinism.test.ts`
Expected: FAIL：回合相关断言失败（没有 `round_end` 事件）；determinism.test 提示无法解析 `../src/index`。

- [ ] **Step 4: 写 `round.ts`**

```ts
import { setMode } from './fighter';
import { RULES } from './rules';
import type { Side, World } from './types';
import { startRound } from './world';

export function checkRound(w: World): void {
  w.timer--;
  const [a, b] = w.fighters;
  const koA = a.hp <= 0;
  const koB = b.hp <= 0;
  if (koA || koB) { endRound(w, koA && koB ? null : koA ? 1 : 0, 'ko'); return; }
  if (w.timer <= 0) endRound(w, a.hp === b.hp ? null : a.hp > b.hp ? 0 : 1, 'time');
}

function endRound(w: World, winner: Side | null, reason: 'ko' | 'time'): void {
  if (winner === null) w.draws++;
  else w.wins[winner]++;
  w.events.push({ type: 'round_end', winner, reason });
  w.fighters.forEach((f, i) => setMode(f, winner === i ? 'win' : 'ko'));
  if (w.wins[0] >= RULES.winsNeeded || w.wins[1] >= RULES.winsNeeded || w.round >= RULES.maxRounds) {
    const mw: Side | null = w.wins[0] === w.wins[1] ? null : w.wins[0] > w.wins[1] ? 0 : 1;
    w.phase = 'matchEnd';
    w.result = { winner: mw };
    w.events.push({ type: 'match_end', winner: mw });
  } else {
    w.phase = 'roundEnd';
    w.pauseLeft = RULES.roundEndPause;
  }
}

export function tickRoundEnd(w: World): void {
  w.pauseLeft--;
  if (w.pauseLeft <= 0) startRound(w, w.round + 1);
}
```

- [ ] **Step 5: 写 `hash.ts`**

```ts
import { ALL_SLOTS } from '@arena/spec';
import { MODES, PHASES, type World } from './types';

/** 把完整状态按固定顺序展开成整数，再做 FNV-1a 32 位哈希 */
export function hashWorld(w: World): string {
  const ints: number[] = [w.frame, w.af, w.hitstop, w.round, w.timer, w.wins[0], w.wins[1], w.draws, PHASES.indexOf(w.phase), w.pauseLeft];
  for (const f of w.fighters) {
    ints.push(
      f.x, f.y, f.vx, f.vy, f.facing, f.air ? 1 : 0, f.airAtk ? 1 : 0, f.hp, f.meter, MODES.indexOf(f.mode), f.t, f.dur,
      f.crouching ? 1 : 0, f.move ? ALL_SLOTS.indexOf(f.move) : -1, f.mf, f.contact ? 1 : 0, f.airDir, f.combo, f.comboStart, f.juggle,
    );
  }
  for (const p of w.projectiles) ints.push(p.owner, p.x, p.y, p.vx, p.r, p.life, p.hits, p.cooldown);
  let h = 0x811c9dc5;
  for (const v of ints) {
    let x = v | 0;
    for (let k = 0; k < 4; k++) {
      h ^= x & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
      x >>>= 8;
    }
  }
  return h.toString(16).padStart(8, '0');
}
```

- [ ] **Step 6: 写 `replay.ts`**

```ts
import type { CompiledFighter } from '@arena/spec';
import { hashWorld } from './hash';
import type { FrameInput } from './input';
import { step } from './step';
import type { World } from './types';
import { createWorld, type WorldOptions } from './world';

export const RULES_VERSION = 'rules-0.3';
export const CHECKPOINT_EVERY = 60;

export interface Replay {
  version: 1;
  rules: string;
  p1: string;
  p2: string;
  startX: number;
  /** 每帧一项：[P1 输入, P2 输入]，每个输入打包成 dir | buttons << 4 */
  inputs: [number, number][];
  /** 每 60 帧一个状态哈希，最后再加一个终局哈希 */
  checkpoints: string[];
}
export type InputSource = (w: World) => readonly [FrameInput, FrameInput];

export const packInput = (i: FrameInput): number => i.dir | (i.buttons << 4);
export const unpackInput = (v: number): FrameInput => ({ dir: v & 15, buttons: v >> 4 });

export function runMatch(
  p1: CompiledFighter, p2: CompiledFighter, source: InputSource, opts: WorldOptions & { maxFrames?: number } = {},
): { world: World; replay: Replay } {
  const w = createWorld(p1, p2, opts);
  const replay: Replay = { version: 1, rules: RULES_VERSION, p1: p1.id, p2: p2.id, startX: w.startX, inputs: [], checkpoints: [] };
  const max = opts.maxFrames ?? 25000;
  while (w.phase !== 'matchEnd' && w.frame < max) {
    const inp = source(w);
    replay.inputs.push([packInput(inp[0]), packInput(inp[1])]);
    step(w, inp);
    if (w.frame % CHECKPOINT_EVERY === 0) replay.checkpoints.push(hashWorld(w));
  }
  replay.checkpoints.push(hashWorld(w));
  return { world: w, replay };
}

export function playReplay(p1: CompiledFighter, p2: CompiledFighter, r: Replay): { world: World; checkpoints: string[] } {
  if (r.rules !== RULES_VERSION) throw new Error(`回放的规则版本 ${r.rules} 与当前版本 ${RULES_VERSION} 不一致`);
  if (r.p1 !== p1.id || r.p2 !== p2.id) throw new Error(`回放的角色（${r.p1} vs ${r.p2}）与传入的角色（${p1.id} vs ${p2.id}）不一致`);
  const w = createWorld(p1, p2, { startX: r.startX });
  const checkpoints: string[] = [];
  for (const [a, b] of r.inputs) {
    step(w, [unpackInput(a), unpackInput(b)]);
    if (w.frame % CHECKPOINT_EVERY === 0) checkpoints.push(hashWorld(w));
  }
  checkpoints.push(hashWorld(w));
  return { world: w, checkpoints };
}
```

- [ ] **Step 7: 写 `index.ts`**

```ts
export { RULES } from './rules';
export { BTN, NEUTRAL, relDir, type Button, type FrameInput } from './input';
export { MODES, PHASES, type Fighter, type Mode, type Phase, type Projectile, type Side, type SimEvent, type World } from './types';
export { moveOf, totalFrames } from './fighter';
export { createWorld, startRound, type WorldOptions } from './world';
export { hurtBox, hurtExt, toWorld, type Box, type C } from './geometry';
export { step } from './step';
export { hashWorld } from './hash';
export { RULES_VERSION, CHECKPOINT_EVERY, packInput, unpackInput, runMatch, playReplay, type Replay, type InputSource } from './replay';
```

同时在 `packages/sim/src/input.ts` 中，紧接 `FrameInput` 接口之后追加：
```ts
export const NEUTRAL: FrameInput = { dir: 5, buttons: 0 };
```

- [ ] **Step 8: 把回合逻辑接进 `step.ts`**

用下面的内容替换 `packages/sim/src/step.ts`：
```ts
import { act } from './act';
import { collectHits, resolveHits } from './combat';
import { feedInput, type FrameInput } from './input';
import { faceEachOther, physics, separate } from './motion';
import { advanceProjectiles, pruneProjectiles } from './projectile';
import { checkRound, tickRoundEnd } from './round';
import { tickFighter } from './tick';
import type { World } from './types';

export function step(w: World, inputs: readonly [FrameInput, FrameInput]): void {
  w.frame++;
  w.events = [];
  feedInput(w.fighters[0].inp, inputs[0], w.fighters[0].facing, w.af);
  feedInput(w.fighters[1].inp, inputs[1], w.fighters[1].facing, w.af);
  if (w.phase === 'matchEnd') return;
  if (w.hitstop > 0) { w.hitstop--; return; }
  w.af++;
  if (w.phase === 'roundEnd') { tickRoundEnd(w); return; }
  tickFighter(w, 0); tickFighter(w, 1);
  act(w, 0); act(w, 1);
  physics(w, 0); physics(w, 1);
  separate(w);
  advanceProjectiles(w);
  resolveHits(w, collectHits(w));
  pruneProjectiles(w);
  faceEachOther(w);
  checkRound(w);
}
```

- [ ] **Step 9: 运行测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。首次运行会生成 `packages/sim/test/__snapshots__/determinism.test.ts.snap`（金样回放快照），这是预期行为。

- [ ] **Step 10: 再跑一次，确认快照稳定**

Run: `pnpm test`
Expected: 全部 PASS，快照没有变化（`git status` 中快照文件只出现为新增，没有改动）。

- [ ] **Step 11: 提交**

```bash
git add -A
git commit -m "feat(sim): rounds, match result, state hash, replay and determinism tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## 完成标准（对应 spec §10 中属于 P0a 的部分）

- [ ] `pnpm test` 和 `pnpm typecheck` 全部通过。
- [ ] 对应 spec 金样回放要求的测试都已覆盖：
  - 挥空：attack.test；
  - 格挡：block.test；
  - 同帧互中：attack.test；
  - 角落：block.test；
  - 超时：round.test；
  - 同一输入的哈希一致性：determinism.test。
- [ ] 校验器能拒绝"前摇短于最小帧数""超预算""无限连"的角色包：validate.test 和 combo.test。
- [ ] `@arena/sim` 的源码中没有 `Math.random`、`Date`、`performance`。可以用 `grep -rnE "Math\.random|Date|performance" packages/sim/src` 检查，结果应为空。
