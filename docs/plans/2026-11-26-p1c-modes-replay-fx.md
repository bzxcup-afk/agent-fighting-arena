# P1c 人机对战、AI 观战、回放观看与 fx.json 特效 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在浏览器里完成 spec §7 P1 的三种模式，并补上 `fx.json` 特效：
- **人机对战**：P1 用键盘，P2 由 AI 操控。
- **AI 对 AI 实时观看**：双方都由 AI 操控。
- **回放观看**：可以暂停、逐帧、拖动；任何一次命中都能说清楚来自哪一帧、哪个部位、哪条规则（spec §1 成功标准 4）。
- **`fx.json` 声明式特效**（spec §4.6）：外加当身、瞬移、增益、指令投危险闪光的统一表现。
- **浏览器里的对局能导出成回放**：导出文件用 `pnpm fight verify` 校验通过；同一种子下，浏览器里的 AI 对局和 Node 跑出的检查点逐个相同。

**Architecture:**
- **模拟（sim）**：
  - 命中和被防事件带上 `detail`（招式帧、第几个攻击圆、碰到受击框还是受击延伸、是不是飞行道具）。事件不进哈希，金样快照不变。
  - 新增 `cloneWorld`，供回放生成快照、支持拖动。
- **协议与烘焙（spec、bake）**：
  - 帧表新增可选字段 `parts`，记录每个攻击圆来自第几个攻击部位。
  - 新增 `fx.json` 的 Schema 与校验（含骨骼名），`buildFighter` 在启动 Blender 之前先校验 `fx.json`。
- **AI 运行时（ai-runtime）**：新增纯函数 `chooseBrain`，浏览器和 harness 共用同一套 AI 选择规则。
- **渲染（render）**：
  - `LocalMatch` 记录输入和检查点；`MatchDriver` 把键盘和 AI 统一成输入源；`buildRecord` 生成与 harness 相同格式的 `MatchRecord`。
  - `ReplayPlayer` 负责回放：快照、拖动、时间线、校验。
  - `explain` 把事件翻译成中文解说。
  - 特效层 `FxView`（`fx.json` 发射器与拖尾）和 `StatusFx`（增益光环、瞬移残影、当身火花）。
- **应用（app）**：
  - 按 URL 的 `mode` 分成本地双人、人机、观战、回放四种模式；Esc 打开菜单。
  - F6 导出回放；回放模式下有控制条、时间线和解说面板。

**Tech Stack:** Babylon.js 8.56（ParticleSystem、TrailMesh）、`quickjs-emscripten` 0.32（浏览器）、Vite 7、TypeScript 5、Vitest 3、Zod 3、Web Crypto（`crypto.subtle`，Node 24 与浏览器通用）。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§1 成功标准 4，§4.6 特效 `fx.json`，§7 渲染）。前序计划：`docs/plans/2026-11-26-p0c-render.md`、`2026-11-26-p1a-ai-harness.md`、`2026-11-26-p1b-blocks-sparring.md`。

## 已经实测确认的事实（2026-11-26 浏览器探针）

- 在 Vite 开发服务器里直接用 `@arena/ai-runtime` 时，QuickJS 报 `WebAssembly.instantiate(): expected magic word 00 61 73 6d, found 3c 21 64 6f`：依赖预构建把 `.wasm` 的 URL 改坏了，请求拿回的是 HTML 页面。
- 在 `vite.config.ts` 加上 `optimizeDeps: { exclude: ['quickjs-emscripten', 'quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync'] }` 后：
  - 浏览器里 `BrainSandbox.create` 约 21 ms；
  - 通用 AI 每次 `decide` 约 58 µs；
  - 连续 2000 帧没有超时、异常或非法输出。
- `import src from '@arena/ai-runtime/brains/generic.js?raw'` 可以拿到通用 AI 的源码（需要 `vite/client` 类型声明）。
- Vite 开发服务器对不存在的文件可能回退成 `index.html` 并返回 200，**不能**靠 404 判断可选文件是否存在。所以 `index.json` 改为列出每个角色实际有的可选文件。

## 与 spec 的差异（本计划的裁定）

- **`fx.json` 的数值单位**：
  - 寿命 `lifetime` 用逻辑帧（1–120）；
  - 速度 `speed` 用 u/秒（0–5000）；
  - 大小 `size` 用 u（10–400）；
  - `count` 是同时存在的粒子上限（≤ 200）；
  - 颜色 2–3 个 `#rrggbb`：依次为初始色、过渡色、消散色。
- **`fx.json` 的触发与形状**：
  - 触发时机 `on`：`startup`、`active`、`recovery`（处于该阶段时持续发射），或 `hit`、`block`（这一招命中或被防时，在挂点爆发一次）。
  - 形状 `shape`：`point`、`sphere`、`cone`。
  - 拖尾 `trail`：每招最多 1 条，挂在某根骨骼或挂点上，只在生效段显示。
- **`fx.json` 的校验**：
  - 可选文件；校验失败时角色不能上场（与 `moves.json` 同等对待），错误路径 `fx.json#…`。
  - 特效只影响画面，不进模拟、不计成本。
- **危险闪光**：只对指令投（`danger` 事件）做全屏红色闪光，超必杀不闪。
- **回放解说里的"部位"**：
  - 来自帧表的新字段 `parts`。没有这个字段的旧帧表（或单部位招式）照样能解说，多部位时只给出"第几个攻击圆"。
  - 准备脚本发现 `bake` 源码变了会自动重建角色，所以示例角色都会带上 `parts`。
- **浏览器导出的回放**：
  - `telemetry` 为空数组（战报只在 harness 里生成）；
  - 键盘一方的 `stats` 记为全 0（`frames` 为帧数），AI 名为 `keyboard`；
  - 没打完就导出时 `reason` 记为 `frame_limit`。
- **重开**：本地、人机、观战三种模式下按 Enter 重开，用整页刷新实现（AI 沙箱需要重建）；URL 里带 `seed` 时种子保持不变。
- **回放来源**：
  - 拖入文件，或者选择文件；
  - 开发模式下也可以用 `?mode=replay&src=/@fs/<绝对路径>`（Vite 允许读取工作区内的文件），便于直接打开 `runs/` 下的批量对战记录。

## Global Constraints

- **确定性**：浏览器与 Node 用同一份 AI 源码、同一套 `BrainPlayer`、`ObsHistory` 和种子规则（`mixSeed(seed, side + 1)`）。同一个 `seed`、`delay`、`startX` 下，浏览器 AI 对局的检查点必须与 `pnpm fight match` 的逐个相同。
- **渲染只读**：渲染层与应用层**不写** `World`，只有 `LocalMatch.tick`（经 `step`）和 `ReplayPlayer`（经 `step`）推进模拟。
- **金样快照不变**：sim 改动不得改变任何已有哈希；禁止 `vitest -u`。
- **AI 选择规则**（浏览器与 harness 一致）：

  | 写法 | 用哪个 AI |
  |---|---|
  | 不写或 `self` | 角色自带 `brain.js`；没有就用通用 AI；清单里有策略旋钮时名为 `generic:manifest` |
  | `generic` / `generic:<balanced\|pressure\|zoner\|counter>` | 通用 AI 的对应风格 |

  harness 额外支持文件路径。
- **URL 参数**：
  - `mode=local|cpu|watch|replay`（缺省 `local`）、`p1`、`p2`（角色 id）、`p1brain`、`p2brain`、`seed`（32 位无符号整数，缺省随机）、`delay`（缺省 10）；
  - 回放模式另有 `src`。
- **键位**：
  - 对战模式沿用 P0c 键位；F6 导出回放；Esc 打开或关闭菜单。
  - 回放模式：Space 播放或暂停；←/→ 逐帧（Shift 时一次 10 帧）；`[` / `]` 跳到上一个或下一个事件；F1 判定层。
- `index.json` 格式改为 `[{ "id": "paper-crane", "files": ["fx.json", "manifest.json"] }, …]`，`files` 只列出存在的可选文件（`brain.js`、`manifest.json`、`fx.json`）。
- 界面文字和解说一律中文。
- 提交时不要带上 `docs/project-memory/` 下的任何文件。

## Review Focus

1. **浏览器和 Node 的 AI 对局不一致**（种子、侧别、观测延迟、输入采样顺序有任何一处不同）：要逐个比较检查点。测试在 Task 5（Node 内两条代码路径对比）和 Task 9（浏览器与 CLI 对比）。
2. **回放拖动后状态不对**（快照复制不彻底，往回拖再往前播出现分叉）：任意位置 `seek` 后的哈希必须等于从头播到该帧的哈希。测试在 Task 6。
3. **回放文件与当前角色不匹配**（角色改过）：不能默默播出错误的对局，要显示"角色内容哈希不一致"和"检查点从第 N 个开始不一致"。测试在 Task 6（检查点）和 Task 10（浏览器提示）。
4. **`fx.json` 写错骨骼名或槽位**：构建时报 `fx.json#…` 错误，不能等到渲染时才静默失效。测试在 Task 3。
5. **导出的回放在命令行校验失败**（导出时多记或少记了 `matchEnd` 之后的帧）：导出的记录必须能通过 `playReplay` 复现。测试在 Task 5（Node）和 Task 9（浏览器导出后在回放模式加载并校验）。

---

## 文件结构

```
packages/sim/src/types.ts, geometry.ts, combat.ts, world.ts, index.ts   命中细节、cloneWorld
packages/sim/test/p1c.test.ts
packages/spec/src/types.ts, schema.ts, validate.ts, testing.ts          帧表 parts
packages/spec/src/fx.ts                                                 fx.json Schema 与校验
packages/spec/test/p1c.test.ts
packages/bake/src/moves.ts, build.ts                                    烘焙 parts；构建前校验 fx.json
packages/bake/test/p1c.test.ts
packages/ai-runtime/src/brainref.ts                                     chooseBrain
packages/ai-runtime/test/brainref.test.ts
packages/harness/src/pack.ts                                            改用 chooseBrain
packages/render/src/match.ts                                            LocalMatch 记录输入与检查点
packages/render/src/driver.ts                                           MatchDriver
packages/render/src/record.ts                                           sha256Hex、buildRecord
packages/render/src/replay.ts                                           ReplayPlayer
packages/render/src/explain.ts                                          事件解说
packages/render/src/fx.ts                                               fxCues（纯逻辑）
packages/render/src/fx-view.ts                                          FxView、StatusFx（Babylon）
packages/render/src/hud.ts, fighter-view.ts, effects.ts, arena-renderer.ts   小改
packages/render/test/record.test.ts, replay.test.ts, explain.test.ts, fx.test.ts
apps/arena/scripts/prepare.ts                                           复制可选文件，新 index.json
apps/arena/vite.config.ts                                               optimizeDeps.exclude
apps/arena/src/vite-env.d.ts, load.ts, play.ts, replay-ui.ts, menu.ts, main.ts, hud-dom.ts, style.css
apps/arena/index.html, README.md
fighters/*/fx.json                                                      5 个角色的特效
```

---

### Task 1: 模拟——命中细节与 `cloneWorld`

**Files:**
- Modify: `packages/sim/src/types.ts`、`geometry.ts`、`combat.ts`、`world.ts`、`index.ts`
- Test: `packages/sim/test/p1c.test.ts`

**Interfaces:**
- Produces:
  - `interface HitDetail { mf: number; circle: number; via: 'box' | 'ext'; projectile: boolean }`——`mf` 是攻方招式帧（飞行道具为 0），`circle` 是 `hit[生效帧]` 里第一个碰到的圆的下标（飞行道具为 −1），`via` 表示碰到的是受击框还是受击延伸。
  - `SimEvent` 的 `hit` 和 `block` 新增可选字段 `detail?: HitDetail`。打击命中与被防都会带上；投技和指令投不带。
  - `touchVia(c: C, o: Fighter): 'box' | 'ext' | null`（`geometry.ts`）
  - `cloneWorld(w: World): World`——深拷贝；`def`（角色定义）共享引用。

- [ ] **Step 1: 写失败测试**

`packages/sim/test/p1c.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { IN, N, duel, hitEvent, run, until } from './helpers';
import { startMove } from '../src/fighter';
import { hashWorld } from '../src/hash';
import { step } from '../src/step';
import { cloneWorld } from '../src/world';
import type { FrameInput } from '../src/input';

describe('命中细节 detail', () => {
  it('近身命中：招式帧、第几个圆、碰到受击框', () => {
    const w = duel(350);
    until(w, hitEvent, IN(5, 'L'));
    const m = w.fighters[0].def.moves['5L']!;
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ detail: { mf: m.startup + 1, circle: 0, via: 'box', projectile: false } });
  });
  it('被防也带细节', () => {
    const w = duel(350);
    const m = w.fighters[0].def.moves['5L']!;
    run(w, 1, IN(5, 'L'));
    run(w, m.startup - 1);
    run(w, 1, N, IN(6)); // 只在生效那一帧按后（P2 朝左，屏幕 6 = 后）：提前按住会走出射程
    expect(w.events.find(e => e.type === 'block')).toMatchObject({ detail: { mf: m.startup + 1, circle: 0, via: 'box' } });
  });
  it('打到对方伸出来的手（受击延伸）', () => {
    const w = duel(750);
    const [a, b] = w.fighters;
    startMove(b, '5H');
    b.mf = b.def.moves['5H']!.startup - 1;
    startMove(a, '5L');
    a.mf = a.def.moves['5L']!.startup;
    run(w, 1);
    expect(w.events.find(e => e.type === 'hit' && e.attacker === 0)).toMatchObject({ detail: { via: 'ext' } });
  });
  it('飞行道具命中：projectile 为真，circle 为 −1', () => {
    const w = duel(3000);
    w.projectiles.push({ owner: 1, slot: '5SP', x: w.fighters[0].x + 300, y: 1200, vx: -60, r: 150, life: 50, hits: 1, cooldown: 0 });
    run(w, 1);
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ detail: { projectile: true, circle: -1 } });
  });
});

describe('cloneWorld', () => {
  const noise = (k: number): [FrameInput, FrameInput] => [{ dir: 1 + (k * 7) % 9, buttons: k % 11 === 0 ? 1 : 0 }, { dir: 1 + (k * 5) % 9, buttons: k % 13 === 0 ? 2 : 0 }];
  it('拷贝和原件推进相同的输入，哈希一致', () => {
    const w = duel();
    for (let k = 0; k < 200; k++) step(w, noise(k));
    const c = cloneWorld(w);
    expect(hashWorld(c)).toBe(hashWorld(w));
    for (let k = 200; k < 600; k++) { step(w, noise(k)); step(c, noise(k)); }
    expect(hashWorld(c)).toBe(hashWorld(w));
  });
  it('修改拷贝不影响原件，角色定义共享引用', () => {
    const w = duel();
    const c = cloneWorld(w);
    c.fighters[0].x = 99;
    c.fighters[0].inp.press.L = 123;
    c.projectiles.push({ owner: 0, slot: '5SP', x: 0, y: 0, vx: 1, r: 1, life: 1, hits: 1, cooldown: 0 });
    expect(w.fighters[0].x).toBe(-1500);
    expect(w.fighters[0].inp.press.L).not.toBe(123);
    expect(w.projectiles).toHaveLength(0);
    expect(c.fighters[0].def).toBe(w.fighters[0].def);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/sim/test/p1c.test.ts`
Expected: FAIL（`cloneWorld` 不存在，事件里没有 `detail`）。

- [ ] **Step 3: 实现**

`packages/sim/src/types.ts`：在 `SimEvent` 之前加

```ts
/** 命中细节：回放解说用，不进哈希 */
export interface HitDetail { mf: number; circle: number; via: 'box' | 'ext'; projectile: boolean }
```

并把 `hit`、`block` 两种事件改为：

```ts
  | { type: 'hit'; attacker: Side; slot: Slot | 'throw'; damage: number; counter: boolean; combo: number; detail?: HitDetail }
  | { type: 'block'; attacker: Side; slot: Slot; chip: number; detail?: HitDetail }
```

`packages/sim/src/geometry.ts`：把 `circleTouchesFighter` 改为基于 `touchVia`：

```ts
/** 圆碰到对手的哪里：受击框优先，其次受击延伸；都没碰到返回 null */
export function touchVia(c: C, o: Fighter): 'box' | 'ext' | null {
  const b = hurtBox(o);
  if (b && circleBox(c, b)) return 'box';
  return hurtExt(o).some(e => circleCircle(c, e)) ? 'ext' : null;
}

export const circleTouchesFighter = (c: C, o: Fighter): boolean => touchVia(c, o) !== null;
```

`packages/sim/src/combat.ts`：

1. import 改为 `import { touchVia, toWorld } from './geometry';`（不再需要 `circleTouchesFighter`）。
2. `HitCheck` 的 `strike` 成员改为 `{ kind: 'strike'; attacker: Side; slot: Slot; projectile?: Projectile; circle: number; via: 'box' | 'ext' }`。
3. `collectHits` 里近身打击的判定改为：

```ts
    const circles = m.hit[k]!.map(c => toWorld(f, c));
    if (circles.length && !invulnerableTo(o, f.y > 0, false)) {
      let circle = -1;
      let via: 'box' | 'ext' | null = null;
      for (let j = 0; j < circles.length && !via; j++) { via = touchVia(circles[j]!, o); if (via) circle = j; }
      if (via) out.push(catching(o) ? { kind: 'catch', attacker: i } : { kind: 'strike', attacker: i, slot: f.move!, circle, via });
    }
```

4. 飞行道具那一段改为：

```ts
  for (const p of w.projectiles) {
    const o = w.fighters[1 - p.owner]!;
    if (p.cooldown !== 0 || p.hits <= 0 || invulnerableTo(o, false, true)) continue;
    const via = touchVia({ x: p.x, y: p.y, r: p.r }, o);
    if (via) out.push({ kind: 'strike', attacker: p.owner, slot: p.slot, projectile: p, circle: -1, via });
  }
```

5. `applyStrike` 开头（`const dirX …` 之后）加：

```ts
  const detail = { mf: p ? 0 : A.mf, circle: h.circle, via: h.via, projectile: !!p };
```

并在两处 `w.events.push` 里分别加上 `detail`：`{ type: 'block', attacker: h.attacker, slot: h.slot, chip, detail }` 和 `{ type: 'hit', attacker: h.attacker, slot: h.slot, damage: dmg, counter, combo: n, detail }`。

`packages/sim/src/world.ts` 末尾加：

```ts
/** 深拷贝世界（回放快照用）；角色定义只读，共享引用 */
export function cloneWorld(w: World): World {
  const defs = [w.fighters[0].def, w.fighters[1].def] as const;
  const bare = { ...w, fighters: w.fighters.map(f => ({ ...f, def: null })) };
  const c = structuredClone(bare) as unknown as World;
  c.fighters[0].def = defs[0];
  c.fighters[1].def = defs[1];
  return c;
}
```

`packages/sim/src/index.ts`：
- `createWorld, startRound` 一行改为 `export { cloneWorld, createWorld, startRound, type WorldOptions } from './world';`
- `hurtBox, hurtExt, toWorld` 一行加上 `touchVia`；
- `type SimEvent` 所在的那行加上 `type HitDetail`。

- [ ] **Step 4: 运行，确认通过；全量（金样快照不变）**

Run: `pnpm vitest run packages/sim/test/p1c.test.ts && pnpm test && pnpm typecheck`
Expected: 全部 PASS，`git diff --stat packages/sim/test/__snapshots__` 为空。

如果"受击延伸"那条没有触发，打印 P2 的 `hurtExt` 圆和 P1 的攻击圆坐标，调整测试里两人的起始距离（例如 `duel(700)`），让 P1 的圆只够得到 P2 伸出的手、够不到身体。不要改判定规则。

- [ ] **Step 5: 提交**

```bash
git add packages/sim
git commit -m "feat(sim): hit and block events carry move frame, circle index and hurtbox-vs-extension detail; cloneWorld for replay snapshots

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: 帧表记录攻击部位 `parts`

**Files:**
- Modify: `packages/spec/src/types.ts`、`schema.ts`、`validate.ts`、`testing.ts`；`packages/bake/src/moves.ts`
- Test: `packages/spec/test/p1c.test.ts`、`packages/bake/test/p1c.test.ts`

**Interfaces:**
- Produces:
  - `BakedMove.parts?: number[][]`——与 `hit` 同形，`parts[k][j]` 是 `hit[k][j]` 这个圆来自 `attackParts` 的第几个部位。
  - 校验：有 `parts` 时，形状必须与 `hit` 一致，并且下标 < `attackParts.length`，否则报 `frames.json#moves.<槽>.parts`。
  - 烘焙器总是输出 `parts`；`bakeFor` 输出全 0 的 `parts`。

- [ ] **Step 1: 写失败测试**

`packages/spec/test/p1c.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { validateFighter } from '../src/validate';
import { makeTestPack } from '../src/testing';

describe('帧表 parts', () => {
  it('测试角色带全 0 的 parts，并通过校验', () => {
    const { moves, frames } = makeTestPack();
    expect(frames.moves['5L']!.parts).toEqual(frames.moves['5L']!.hit.map(cs => cs.map(() => 0)));
    expect(validateFighter(moves, frames).errors).toEqual([]);
  });
  it('没有 parts 的旧帧表照样通过', () => {
    const { moves, frames } = makeTestPack();
    for (const b of Object.values(frames.moves)) delete b!.parts;
    expect(validateFighter(moves, frames).ok).toBe(true);
  });
  it('形状不一致或部位下标越界时报错', () => {
    const { moves, frames } = makeTestPack();
    frames.moves['5L']!.parts = [[0]];
    expect(validateFighter(moves, frames).errors).toContainEqual(expect.objectContaining({ path: 'frames.json#moves.5L.parts' }));
    const q = makeTestPack();
    q.frames.moves['5H']!.parts = q.frames.moves['5H']!.hit.map(cs => cs.map(() => 3));
    expect(validateFighter(q.moves, q.frames).errors).toContainEqual(expect.objectContaining({ path: 'frames.json#moves.5H.parts' }));
  });
});
```

`packages/bake/test/p1c.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import type { MoveDef } from '@arena/spec';
import { readRig } from '../src/gltf';
import { bakeMove } from '../src/moves';
import { makeRigGlb, metaFor, swingBy } from './fixtures';

const twoParts: MoveDef = {
  block: 'strike',
  attackParts: [{ from: 'upperArm_R', to: 'foreArm_R', radius: 100 }, { from: 'hand_R', to: 'hand_R_tip', radius: 100 }],
  damage: 60, hitstun: 18, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1,
};

describe('烘焙 parts', () => {
  it('每个攻击圆记下它来自第几个部位', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5H', frames: 30, rot: { upperArm_R: swingBy(90) } }] }));
    const b = bakeMove('5H', twoParts, rig, metaFor([{ name: 'move_5H', frames: 30, markers: { active_start: 14, active_end: 15 } }]), [])!;
    expect(b.parts).toHaveLength(b.hit.length);
    b.parts!.forEach((ps, k) => expect(ps).toHaveLength(b.hit[k]!.length));
    expect(b.parts![0]![0]).toBe(0);
    expect(b.parts![0]!.at(-1)).toBe(1);
    expect(b.parts![0]).toEqual([...b.parts![0]!].sort((x, y) => x - y));
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/spec/test/p1c.test.ts packages/bake/test/p1c.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`packages/spec/src/types.ts` 的 `BakedMove`，在 `hit` 之后加：

```ts
  /** 与 hit 同形：每个攻击圆来自 attackParts 的第几个部位（旧帧表可能没有） */
  parts?: number[][];
```

`packages/spec/src/schema.ts` 的 `bakedMoveSchema` 在 `hit` 之后加：`parts: z.array(z.array(nonneg)).optional(),`

`packages/spec/src/validate.ts` 的 `checkMove`，在 `if (b.hit.length !== b.active) …` 之后加：

```ts
  if (b.parts && (b.parts.length !== b.hit.length
    || b.parts.some((ps, k) => ps.length !== b.hit[k]!.length || ps.some(i => i >= m.attackParts.length)))) {
    add(q('parts'), '与 hit 不一致', 'parts 必须与 hit 同形，且每个值都是 attackParts 的下标');
  }
```

`packages/spec/src/testing.ts` 的 `bakeFor`：在 `const baked: BakedMove = { … }` 里 `hit` 之后加一行 `parts: Array.from({ length: g.active }, () => (noCircles ? [] : [0])),`

`packages/bake/src/moves.ts`：在 `const hit = …` 之后加：

```ts
  const parts = Array.from({ length: active }, (_, k) => (noCircles ? [] :
    def.attackParts.flatMap((p, idx) => segmentCircles(poses[startup + k]!, p, p.radius).map(() => idx))));
```

并在 `const baked: BakedMove = { startup, active, recovery, hit, hurtExt, lEff, windup };` 里 `hit` 后加上 `parts`。

- [ ] **Step 4: 运行，确认通过；全量**

Run: `pnpm vitest run packages/spec/test packages/bake/test && pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/spec packages/bake
git commit -m "feat(spec,bake): frames record which attack part each hit circle comes from

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: `fx.json` 的 Schema、校验与构建接入

**Files:**
- Create: `packages/spec/src/fx.ts`
- Modify: `packages/spec/src/schema.ts`（导出 `slotKey`）、`packages/spec/src/index.ts`、`packages/bake/src/build.ts`、`apps/arena/scripts/prepare.ts`
- Test: `packages/spec/test/p1c.test.ts`（追加）、`packages/bake/test/p1c.test.ts`（追加）

**Interfaces:**
- Produces:
  - `fxEmitterSchema`、`fxTrailSchema`、`fxFileSchema`
  - `type FxEmitter = { bone: string; on: 'startup' | 'active' | 'recovery' | 'hit' | 'block'; colors: string[]; count: number; lifetime: number; speed: number; size: number; shape: 'point' | 'sphere' | 'cone' }`
  - `type FxTrail = { bone: string; color: string; width: number; length: number }`
  - `type FxFile = { specVersion: '0.3'; moves: Partial<Record<Slot, { emitters?: FxEmitter[]; trail?: FxTrail }>> }`
  - `validateFx(raw: unknown, moves: MovesFile, bones?: ReadonlySet<string>): { ok: boolean; errors: ValidationError[]; fx: FxFile | null }`
  - `buildFighter`：角色目录里有 `fx.json` 时，在启动 Blender 之前校验，失败就直接返回 `fx.json#…` 错误。
  - 准备脚本：复制存在的 `brain.js`、`manifest.json`、`fx.json`；`index.json` 改为 `{ id, files }[]`。

- [ ] **Step 1: 写失败测试**

在 `packages/spec/test/p1c.test.ts` 末尾追加：

```ts
import { validateFx } from '../src/fx';

const em = { bone: 'hand_R_tip', on: 'active', colors: ['#ffffff', '#ff8800'], count: 60, lifetime: 20, speed: 1500, size: 60, shape: 'sphere' };

describe('fx.json', () => {
  const { moves } = makeTestPack();
  it('合法特效通过', () => {
    const r = validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [em], trail: { bone: 'hand_R_tip', color: '#88ccff', width: 80, length: 10 } } } }, moves);
    expect(r.errors).toEqual([]);
    expect(r.fx!.moves['5L']!.emitters).toHaveLength(1);
  });
  it('每招最多 3 个发射器，粒子数 ≤ 200', () => {
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [em, em, em, em] } } }, moves).ok).toBe(false);
    const r = validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...em, count: 201 }] } } }, moves);
    expect(r.errors[0]!.path).toBe('fx.json#moves.5L.emitters.0.count');
  });
  it('槽位必须是角色真的有的招式', () => {
    const { moves: few } = makeTestPack({ '6SP': null });
    expect(validateFx({ specVersion: '0.3', moves: { '6SP': { emitters: [em] } } }, few).errors).toContainEqual(expect.objectContaining({ path: 'fx.json#moves.6SP' }));
  });
  it('给出骨骼表时检查骨骼名', () => {
    const bones = new Set(['hand_R', 'hand_R_tip']);
    const r = validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...em, bone: 'tail' }], trail: { bone: 'claw', color: '#ffffff', width: 50, length: 5 } } } }, moves, bones);
    expect(r.errors.map(e => e.path)).toEqual(['fx.json#moves.5L.emitters.0.bone', 'fx.json#moves.5L.trail.bone']);
  });
  it('颜色必须是 #rrggbb，2–3 个', () => {
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...em, colors: ['red', '#ffffff'] }] } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...em, colors: ['#ffffff'] }] } } }, moves).ok).toBe(false);
  });
});
```

在 `packages/bake/test/p1c.test.ts` 末尾追加：

```ts
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';
import { buildFighter } from '../src/build';

const tmp = mkdtempSync(join(tmpdir(), 'arena-fx-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('构建前校验 fx.json', () => {
  it('骨骼名写错：不启动 Blender，直接报 fx.json 错误', async () => {
    const dir = join(tmp, 'f');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'build.py'), '# empty\n');
    writeFileSync(join(dir, 'moves.json'), JSON.stringify({ specVersion: '0.3', moves: { '5L': { block: 'strike', attackParts: [{ from: 'hand_R', to: 'hand_R_tip', radius: 100 }], damage: 30, hitstun: 15, blockstun: 10, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1 } } }));
    writeFileSync(join(dir, 'fx.json'), JSON.stringify({ specVersion: '0.3', moves: { '5L': { emitters: [{ bone: 'tail', on: 'hit', colors: ['#ffffff', '#000000'], count: 10, lifetime: 10, speed: 100, size: 50, shape: 'point' }] } } }));
    const r = await buildFighter(dir, { blender: join(tmp, 'no-blender.exe'), outDir: join(tmp, 'out') });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('fx.json#moves.5L.emitters.0.bone');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/spec/test/p1c.test.ts packages/bake/test/p1c.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`packages/spec/src/schema.ts`：把 `const slotKey = …` 改为 `export const slotKey = …`。

`packages/spec/src/fx.ts`：

```ts
import { z } from 'zod';
import { slotKey } from './schema';
import type { Slot } from './slots';
import type { MovesFile } from './types';
import type { ValidationError } from './validate';

const int = z.number().int();
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const fxEmitterSchema = z.object({
  bone: z.string().min(1),
  on: z.enum(['startup', 'active', 'recovery', 'hit', 'block']),
  colors: z.array(hex).min(2).max(3),
  count: int.min(1).max(200),
  /** 粒子寿命（逻辑帧） */
  lifetime: int.min(1).max(120),
  /** 初速度（u/秒） */
  speed: int.min(0).max(5000),
  /** 粒子大小（u） */
  size: int.min(10).max(400),
  shape: z.enum(['point', 'sphere', 'cone']),
}).strict();

export const fxTrailSchema = z.object({
  bone: z.string().min(1),
  color: hex,
  /** 拖尾宽度（u） */
  width: int.min(20).max(300),
  /** 拖尾长度（逻辑帧） */
  length: int.min(2).max(30),
}).strict();

export const fxFileSchema = z.object({
  specVersion: z.literal('0.3'),
  moves: z.record(slotKey, z.object({ emitters: z.array(fxEmitterSchema).max(3).optional(), trail: fxTrailSchema.optional() }).strict()),
}).strict();

export type FxEmitter = z.infer<typeof fxEmitterSchema>;
export type FxTrail = z.infer<typeof fxTrailSchema>;
export type FxFile = z.infer<typeof fxFileSchema>;

/** 校验 fx.json；bones 给出时同时检查骨骼名（烘焙器传入标准骨架） */
export function validateFx(raw: unknown, moves: MovesFile, bones?: ReadonlySet<string>): { ok: boolean; errors: ValidationError[]; fx: FxFile | null } {
  const r = fxFileSchema.safeParse(raw);
  if (!r.success) {
    return { ok: false, fx: null, errors: r.error.issues.map(i => ({ path: `fx.json#${i.path.join('.')}`, actual: undefined, allowed: i.message })) };
  }
  const errors: ValidationError[] = [];
  for (const [slot, spec] of Object.entries(r.data.moves) as [Slot, NonNullable<FxFile['moves'][Slot]>][]) {
    if (!moves.moves[slot]) { errors.push({ path: `fx.json#moves.${slot}`, actual: slot, allowed: '只能给角色已有的招式配特效' }); continue; }
    if (!bones) continue;
    spec.emitters?.forEach((e, i) => {
      if (!bones.has(e.bone)) errors.push({ path: `fx.json#moves.${slot}.emitters.${i}.bone`, actual: e.bone, allowed: '标准骨骼或挂点的名字' });
    });
    if (spec.trail && !bones.has(spec.trail.bone)) errors.push({ path: `fx.json#moves.${slot}.trail.bone`, actual: spec.trail.bone, allowed: '标准骨骼或挂点的名字' });
  }
  return { ok: errors.length === 0, errors, fx: errors.length ? null : r.data };
}
```

`packages/spec/src/index.ts` 末尾加：`export * from './fx';`

`packages/bake/src/build.ts`：
1. import 加 `validateFx`（从 `@arena/spec`）和 `SKELETON`（`import { SKELETON } from './skeleton';`）。
2. 在 `const parsed = movesFileSchema.safeParse(movesRaw); if (!parsed.success) { … }` 之后、查找 Blender 之前加：

```ts
  // fx.json 只影响画面，但写错了同样不能上场；在启动 Blender 之前先校验
  const fxPath = join(fighterDir, 'fx.json');
  if (existsSync(fxPath)) {
    let fxRaw: unknown;
    try { fxRaw = JSON.parse(readFileSync(fxPath, 'utf8')); } catch (e) { return fail([{ path: 'fx.json', actual: String(e), allowed: 'fx.json 必须是合法的 JSON' }]); }
    const fx = validateFx(fxRaw, parsed.data as MovesFile, new Set(SKELETON.bones.map(b => b.name)));
    if (!fx.ok) return fail(fx.errors);
  }
```

`apps/arena/scripts/prepare.ts`：
1. 在复制 `moves.json` 那一行之后加：

```ts
  const files = ['brain.js', 'manifest.json', 'fx.json'].filter(f => existsSync(join(dir, f)));
  for (const f of files) copyFileSync(join(dir, f), join(dst, f));
```

2. `ok.push(id);` 改为 `ok.push({ id, files });`，`ok` 的类型改为 `{ id: string; files: string[] }[]`。
3. 打印行改为 `console.log(`✓ ${id}${files.length ? `（${files.join('、')}）` : ''}`);`

- [ ] **Step 4: 运行，确认通过；全量**

Run: `pnpm vitest run packages/spec/test packages/bake/test && pnpm test && pnpm typecheck`
Expected: 全部 PASS。（`apps/arena/src/main.ts` 读 `index.json` 的代码在 Task 9 才改，所以这一步之后、Task 9 之前页面暂时打不开，属正常。）

- [ ] **Step 5: 提交**

```bash
git add packages/spec packages/bake apps/arena/scripts
git commit -m "feat(spec,bake): fx.json schema and validation, checked before Blender; prepare copies optional fighter files

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 统一的 AI 选择规则 `chooseBrain`

**Files:**
- Create: `packages/ai-runtime/src/brainref.ts`
- Modify: `packages/ai-runtime/src/index.ts`、`packages/harness/src/pack.ts`
- Test: `packages/ai-runtime/test/brainref.test.ts`

**Interfaces:**
- Consumes: `GENERIC_STYLES`、`isGenericStyle`。
- Produces:
  - `interface BrainChoice { name: string; source: string; strategy: Record<string, number> }`
  - `chooseBrain(spec: string | undefined, own: { source: string | null; strategy: Record<string, number> }, genericSource: string): BrainChoice`
    - `undefined` 或 `'self'`：有自带源码就用它（名为 `brain.js`，策略 = 清单旋钮）；否则用通用 AI，清单有旋钮时名为 `generic:manifest`、策略为均衡加清单，否则名为 `generic:balanced`。
    - `'generic'` 或 `'generic:<风格>'`：通用 AI 对应风格；未知风格抛错。
    - 其他写法抛错（文件路径由 harness 在调用前处理）。
  - harness 的 `loadPack` 和 `resolveBrain` 改用 `chooseBrain`，对外行为不变。

- [ ] **Step 1: 写失败测试**

`packages/ai-runtime/test/brainref.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { chooseBrain } from '../src/brainref';
import { GENERIC_STYLES } from '../src/styles';

const G = '/* generic */';
const OWN = 'export function decide(){ return { dir: 5 }; }';

describe('chooseBrain', () => {
  it('自带 AI 优先，策略取清单旋钮', () => {
    expect(chooseBrain(undefined, { source: OWN, strategy: { k: 1 } }, G)).toEqual({ name: 'brain.js', source: OWN, strategy: { k: 1 } });
    expect(chooseBrain('self', { source: OWN, strategy: {} }, G).name).toBe('brain.js');
  });
  it('没有自带 AI：通用 AI；清单有旋钮时叠加并改名', () => {
    expect(chooseBrain(undefined, { source: null, strategy: {} }, G)).toEqual({ name: 'generic:balanced', source: G, strategy: GENERIC_STYLES.balanced });
    expect(chooseBrain(undefined, { source: null, strategy: { range: 2600 } }, G)).toEqual({ name: 'generic:manifest', source: G, strategy: { ...GENERIC_STYLES.balanced, range: 2600 } });
  });
  it('指定通用风格', () => {
    expect(chooseBrain('generic:zoner', { source: OWN, strategy: {} }, G)).toEqual({ name: 'generic:zoner', source: G, strategy: GENERIC_STYLES.zoner });
    expect(chooseBrain('generic', { source: OWN, strategy: {} }, G).name).toBe('generic:balanced');
  });
  it('未知写法报错', () => {
    expect(() => chooseBrain('generic:ninja', { source: null, strategy: {} }, G)).toThrow(/ninja/);
    expect(() => chooseBrain('http://x/brain.js', { source: null, strategy: {} }, G)).toThrow(/AI/);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/ai-runtime/test/brainref.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`packages/ai-runtime/src/brainref.ts`：

```ts
import { GENERIC_STYLES, isGenericStyle } from './styles';

export interface BrainChoice { name: string; source: string; strategy: Record<string, number> }

/** 浏览器与 harness 共用的 AI 选择规则（文件路径由 harness 在调用前处理） */
export function chooseBrain(
  spec: string | undefined,
  own: { source: string | null; strategy: Record<string, number> },
  genericSource: string,
): BrainChoice {
  if (spec === undefined || spec === 'self') {
    if (own.source !== null) return { name: 'brain.js', source: own.source, strategy: { ...own.strategy } };
    const custom = Object.keys(own.strategy).length > 0;
    return {
      name: custom ? 'generic:manifest' : 'generic:balanced',
      source: genericSource,
      strategy: { ...GENERIC_STYLES.balanced, ...own.strategy },
    };
  }
  if (spec === 'generic' || spec.startsWith('generic:')) {
    const style = spec.split(':')[1] ?? 'balanced';
    if (!isGenericStyle(style)) throw new Error(`未知的通用 AI 风格 "${style}"，可选：${Object.keys(GENERIC_STYLES).join('、')}`);
    return { name: `generic:${style}`, source: genericSource, strategy: { ...GENERIC_STYLES[style] } };
  }
  throw new Error(`无法识别的 AI 写法 "${spec}"：可用 self、generic 或 generic:<风格>`);
}
```

`packages/ai-runtime/src/index.ts` 追加 `export * from './brainref';`

`packages/harness/src/pack.ts`：
1. import 改为 `import { chooseBrain } from '@arena/ai-runtime';`（删掉对 `GENERIC_STYLES`、`isGenericStyle` 的导入）。
2. 把 `genericBrain` 改为：

```ts
export function genericBrain(style = 'balanced'): BrainRef {
  const c = chooseBrain(`generic:${style}`, { source: null, strategy: {} }, readGenericBrain());
  return { ...c, hash: sha(c.source) };
}
```

3. `loadPack` 里决定 `brain` 的那段改为：

```ts
  const bPath = join(dir, 'brain.js');
  const own = { source: existsSync(bPath) ? readFileSync(bPath, 'utf8') : null, strategy: strategyDefaults(manifest) };
  const c = chooseBrain(undefined, own, readGenericBrain());
  const brain: BrainRef = { ...c, hash: sha(c.source) };
```

4. `resolveBrain` 改为：

```ts
export function resolveBrain(pack: FighterPack, spec?: string): BrainRef {
  if (spec === undefined || spec === 'self') return pack.brain;
  if (spec === 'generic' || spec.startsWith('generic:')) {
    const c = chooseBrain(spec, { source: null, strategy: {} }, readGenericBrain());
    return { ...c, hash: sha(c.source) };
  }
  const source = readFileSync(spec, 'utf8');
  return { name: basename(spec), source, hash: sha(source), strategy: strategyDefaults(pack.manifest) };
}
```

- [ ] **Step 4: 运行，确认通过；全量（harness 现有测试不变）**

Run: `pnpm vitest run packages/ai-runtime/test packages/harness/test && pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/ai-runtime packages/harness
git commit -m "refactor(ai-runtime,harness): shared chooseBrain rules for browser and harness

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: 录制对局、键盘与 AI 统一驱动、生成回放记录

**Files:**
- Create: `packages/render/src/driver.ts`、`packages/render/src/record.ts`
- Modify: `packages/render/src/match.ts`、`packages/render/src/index.ts`、`packages/render/package.json`
- Test: `packages/render/test/record.test.ts`

**Interfaces:**
- Consumes: `@arena/ai-runtime` 的 `BrainPlayer`、`ObsHistory`、`REACTION_DELAY`、`BrainStats`；`@arena/harness` 的类型 `MatchRecord`、`SideMeta`（仅类型导入）；`@arena/sim` 的 `sanitizeInput`、`packInput`、`hashWorld`、`CHECKPOINT_EVERY`、`RULES_VERSION`、`RULES`、`Replay`；`@arena/spec` 的 `BALANCE_VERSION`。
- Produces:
  - `LocalMatch`：
    - 构造函数增加可选参数 `startX`（缺省 `RULES.startX`）。
    - 新字段 `inputs: [number, number][]`、`checkpoints: string[]`。
    - `tick` 在 `matchEnd` 之后不再推进，否则记录 sanitize 后的输入，每 60 帧记一个检查点。
    - `replay(): Replay`——检查点末尾追加当前哈希，与 `runMatch` 的格式一致。
  - `type Controller = { kind: 'human'; keys: KeyMap } | { kind: 'brain'; player: BrainPlayer }`
  - `class MatchDriver { constructor(match: LocalMatch, ctrl: [Controller, Controller], delay?: number); readonly history: ObsHistory; step(down: ReadonlySet<string>): void }`——每帧先 `history.push(w)`，再按侧别取输入，最后 `match.tick`（顺序与 `brainInputs` 一致）。
  - `sha256Hex(text: string): Promise<string>`（Web Crypto）
  - `buildRecord(m: LocalMatch, o: { seed: number; delay: number; sides: [SideMeta, SideMeta]; stats: [BrainStats | null, BrainStats | null] }): MatchRecord`——`null` 的统计记为键盘一方（全 0，`frames` = 输入帧数）。

- [ ] **Step 1: 依赖**

`packages/render/package.json` 的 `dependencies` 增加 `"@arena/ai-runtime": "workspace:*"`；`devDependencies` 增加 `"@arena/harness": "workspace:*"`（只做类型导入，打包时会被擦除）。

Run: `pnpm install`

- [ ] **Step 2: 写失败测试**

`packages/render/test/record.test.ts`：

```ts
import { afterEach, describe, it, expect } from 'vitest';
import { BrainPlayer, GENERIC_STYLES, REACTION_DELAY } from '@arena/ai-runtime';
import { readGenericBrain } from '@arena/ai-runtime/node';
import { playReplay, RULES } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { runBrainMatch, type FighterPack } from '@arena/harness';
import { LocalMatch } from '../src/match';
import { MatchDriver } from '../src/driver';
import { buildRecord, sha256Hex } from '../src/record';
import { P1_KEYS } from '../src/keyboard';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
const G = readGenericBrain();
const live: BrainPlayer[] = [];
afterEach(() => { while (live.length) live.pop()!.dispose(); });
async function brain(side: 0 | 1, seed: number, style: keyof typeof GENERIC_STYLES) {
  const p = await BrainPlayer.create(G, { side, seed });
  live.push(p);
  expect(p.init(side === 0 ? A : B, side === 0 ? B : A, REACTION_DELAY, GENERIC_STYLES[style])).toEqual({ ok: true });
  return p;
}
const side = (id: string, brainName: string) => ({ id, packHash: 'x', brain: brainName, brainHash: 'y', strategy: {} });

describe('LocalMatch 录制', () => {
  it('回放能被 playReplay 复现，检查点一致', () => {
    const m = new LocalMatch(A, B);
    for (let k = 0; k < 700; k++) m.tick([{ dir: 1 + (k % 9), buttons: k % 17 === 0 ? 1 : 0 }, { dir: 5, buttons: 0 }]);
    const r = m.replay();
    expect(r.inputs).toHaveLength(700);
    expect(playReplay(A, B, r).checkpoints).toEqual(r.checkpoints);
  });
  it('比赛结束后不再推进，也不再记录', () => {
    const m = new LocalMatch(A, B);
    let guard = 0;
    while (!m.over && guard++ < 30000) m.tick([{ dir: 5, buttons: 0 }, { dir: 5, buttons: 0 }]);
    const n = m.inputs.length;
    const f = m.w.frame;
    m.tick([{ dir: 6, buttons: 1 }, { dir: 5, buttons: 0 }]);
    expect(m.inputs).toHaveLength(n);
    expect(m.w.frame).toBe(f);
    expect(playReplay(A, B, m.replay()).checkpoints).toEqual(m.replay().checkpoints);
  });
  it('起始距离可以指定', () => {
    expect(new LocalMatch(A, B, 2500).replay().startX).toBe(2500);
    expect(new LocalMatch(A, B).replay().startX).toBe(RULES.startX);
  });
});

describe('MatchDriver', () => {
  it('人机：键盘一方按键生效，AI 一方自己行动', async () => {
    const m = new LocalMatch(A, B);
    const d = new MatchDriver(m, [{ kind: 'human', keys: P1_KEYS }, { kind: 'brain', player: await brain(1, 3, 'pressure') }]);
    for (let k = 0; k < 120; k++) d.step(new Set(['KeyD']));
    expect(m.w.fighters[0].x).toBeGreaterThan(-1500);
    expect(m.w.fighters[1].x).not.toBe(1500);
  });
  it('与 harness 的 runBrainMatch 同种子时，检查点逐个相同（两条代码路径一致）', async () => {
    const seed = 21;
    const m = new LocalMatch(A, B);
    const d = new MatchDriver(m, [{ kind: 'brain', player: await brain(0, seed, 'pressure') }, { kind: 'brain', player: await brain(1, seed, 'zoner') }]);
    for (let k = 0; k < 600; k++) d.step(new Set());
    const pack = (f: typeof A, style: keyof typeof GENERIC_STYLES): FighterPack => ({
      id: f.id, dir: '', fighter: f, manifest: null, packHash: 'x',
      brain: { name: `generic:${style}`, source: G, hash: 'h', strategy: GENERIC_STYLES[style] },
    });
    const rec = await runBrainMatch({ p1: { pack: pack(A, 'pressure') }, p2: { pack: pack(B, 'zoner') }, seed, maxFrames: 600 });
    expect(m.replay().checkpoints.slice(0, 10)).toEqual(rec.replay!.checkpoints.slice(0, 10));
  }, 60_000);
});

describe('buildRecord', () => {
  it('生成与 harness 相同格式的记录；键盘一方统计全 0', async () => {
    const m = new LocalMatch(A, B);
    const d = new MatchDriver(m, [{ kind: 'human', keys: P1_KEYS }, { kind: 'brain', player: await brain(1, 5, 'counter') }]);
    for (let k = 0; k < 300; k++) d.step(new Set());
    const r = buildRecord(m, { seed: 5, delay: REACTION_DELAY, sides: [side('a', 'keyboard'), side('b', 'generic:counter')], stats: [null, live[0]!.stats] });
    expect(r).toMatchObject({ version: 1, seed: 5, delay: 10, startX: RULES.startX, telemetry: [] });
    expect(r.result.reason).toBe('frame_limit');
    expect(r.stats[0]).toEqual({ frames: 300, timeouts: 0, errors: 0, invalid: 0, firstProblem: null });
    expect(r.stats[1].frames).toBe(300);
    expect(playReplay(A, B, r.replay!).checkpoints).toEqual(r.replay!.checkpoints);
  });
  it('sha256Hex 与 Node crypto 一致', async () => {
    const { createHash } = await import('node:crypto');
    expect(await sha256Hex('角色\n{}')).toBe(createHash('sha256').update('角色\n{}').digest('hex'));
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/record.test.ts`
Expected: FAIL。

- [ ] **Step 4: 实现**

`packages/render/src/match.ts` 整个替换为：

```ts
import {
  CHECKPOINT_EVERY, createWorld, hashWorld, packInput, RULES, RULES_VERSION, sanitizeInput, step,
  type FrameInput, type Replay, type World,
} from '@arena/sim';
import type { CompiledFighter } from '@arena/spec';
import { HudTracker } from './hud';

/** 本地对局：只有这里调用 step 改写 World；同时录制输入和检查点，格式与 runMatch 相同 */
export class LocalMatch {
  w: World;
  hud = new HudTracker();
  inputs: [number, number][] = [];
  checkpoints: string[] = [];

  constructor(readonly p1: CompiledFighter, readonly p2: CompiledFighter, readonly startX: number = RULES.startX) {
    this.w = createWorld(p1, p2, { startX });
  }

  tick(inputs: readonly [FrameInput, FrameInput]): void {
    if (this.over) return; // 与 runMatch 一致：比赛结束后不再推进
    const inp = [sanitizeInput(inputs[0]), sanitizeInput(inputs[1])] as const;
    this.inputs.push([packInput(inp[0]), packInput(inp[1])]);
    step(this.w, inp);
    if (this.w.frame % CHECKPOINT_EVERY === 0) this.checkpoints.push(hashWorld(this.w));
    this.hud.observe(this.w);
  }

  replay(): Replay {
    return {
      version: 1, rules: RULES_VERSION, p1: this.p1.id, p2: this.p2.id, startX: this.w.startX,
      inputs: this.inputs.map(([a, b]) => [a, b]),
      checkpoints: [...this.checkpoints, hashWorld(this.w)],
    };
  }

  restart(): void {
    this.w = createWorld(this.p1, this.p2, { startX: this.startX });
    this.hud = new HudTracker();
    this.inputs = [];
    this.checkpoints = [];
  }

  get over(): boolean { return this.w.phase === 'matchEnd'; }
}
```

`packages/render/src/driver.ts`：

```ts
import { ObsHistory, REACTION_DELAY, type BrainPlayer } from '@arena/ai-runtime';
import type { FrameInput } from '@arena/sim';
import { readInput, type KeyMap } from './keyboard';
import type { LocalMatch } from './match';

export type Controller = { kind: 'human'; keys: KeyMap } | { kind: 'brain'; player: BrainPlayer };

/** 把键盘和 AI 统一成每帧的输入源；顺序与 brainInputs 相同：先记观测快照，再取双方输入 */
export class MatchDriver {
  readonly history: ObsHistory;

  constructor(readonly match: LocalMatch, readonly ctrl: [Controller, Controller], delay: number = REACTION_DELAY) {
    this.history = new ObsHistory(delay);
  }

  step(down: ReadonlySet<string>): void {
    if (this.match.over) return;
    const w = this.match.w;
    this.history.push(w);
    const inputs = this.ctrl.map(c => (c.kind === 'human' ? readInput(down, c.keys) : c.player.input(w, this.history))) as [FrameInput, FrameInput];
    this.match.tick(inputs);
  }
}
```

`packages/render/src/record.ts`：

```ts
import type { BrainStats } from '@arena/ai-runtime';
import type { MatchRecord, SideMeta } from '@arena/harness';
import { BALANCE_VERSION } from '@arena/spec';
import { RULES_VERSION, type Side } from '@arena/sim';
import type { LocalMatch } from './match';

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** 生成与 harness 相同格式的对局记录；键盘一方没有 AI 统计，记为全 0 */
export function buildRecord(
  m: LocalMatch,
  o: { seed: number; delay: number; sides: [SideMeta, SideMeta]; stats: [BrainStats | null, BrainStats | null] },
): MatchRecord {
  const w = m.w;
  const frames = m.inputs.length;
  const human = (): BrainStats => ({ frames, timeouts: 0, errors: 0, invalid: 0, firstProblem: null });
  const winner: Side | null = m.over
    ? w.result?.winner ?? null
    : w.wins[0] === w.wins[1] ? null : w.wins[0] > w.wins[1] ? 0 : 1;
  return {
    version: 1, rules: RULES_VERSION, balance: BALANCE_VERSION, seed: o.seed, delay: o.delay, startX: w.startX,
    p1: o.sides[0], p2: o.sides[1],
    result: { winner, reason: m.over ? 'match' : 'frame_limit', wins: [w.wins[0], w.wins[1]], draws: w.draws, frames: w.frame, initErrors: [null, null] },
    stats: [o.stats[0] ? { ...o.stats[0] } : human(), o.stats[1] ? { ...o.stats[1] } : human()],
    telemetry: [],
    replay: m.replay(),
  };
}
```

`packages/render/src/index.ts` 追加：

```ts
export * from './driver';
export * from './record';
```

- [ ] **Step 5: 运行，确认通过；全量**

Run: `pnpm vitest run packages/render/test && pnpm test && pnpm typecheck`
Expected: 全部 PASS（`hud-match.test.ts` 里的 `LocalMatch` 用例不变）。

如果"两条代码路径一致"那条失败，逐项对照 `brainInputs`（`packages/ai-runtime/src/player.ts`）与 `MatchDriver.step`：`push` 在 `input` 之前，双方都在同一帧、同一个 `history` 上取观测，种子都用 `BrainPlayer.create(..., { side, seed })`。不要放宽断言。

- [ ] **Step 6: 提交**

```bash
git add packages/render pnpm-lock.yaml
git commit -m "feat(render): LocalMatch records replays, MatchDriver unifies keyboard and brains, buildRecord exports harness-compatible records

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: 回放播放器 `ReplayPlayer`

**Files:**
- Create: `packages/render/src/replay.ts`
- Modify: `packages/render/src/hud.ts`（`HudTracker.clone`）、`packages/render/src/index.ts`
- Test: `packages/render/test/replay.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `cloneWorld`；`@arena/sim` 的 `createWorld`、`step`、`unpackInput`、`hashWorld`、`CHECKPOINT_EVERY`。
- Produces:
  - `HudTracker.clone(): HudTracker`
  - `interface TimelineEntry { frame: number; event: SimEvent }`（`frame` = 产生该事件的那次 `step` 之后的 `w.frame`）
  - `class ReplayPlayer`：
    - `constructor(p1: CompiledFighter, p2: CompiledFighter, r: Replay, snapshotEvery?: number)`——构造时完整播一遍，建立时间线和快照，并核对检查点。
    - `readonly length: number`、`readonly timeline: TimelineEntry[]`、`readonly mismatch: number | null`（第一个不一致的检查点下标；长度不同时取较短的长度；一致为 `null`）
    - `w: World`、`hud: HudTracker`、`get pos(): number`（已推进的帧数，等于 `w.frame`）
    - `seek(n: number): void`——钳到 `[0, length]`。
    - `stepForward(): boolean`——到末尾时返回 `false`。
    - `nextEventFrame(from: number, kinds?: SimEvent['type'][]): number | null`、`prevEventFrame(from: number, kinds?): number | null`
    - `eventsUpTo(frame: number, kinds?): TimelineEntry[]`

- [ ] **Step 1: 写失败测试**

`packages/render/test/replay.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { createWorld, hashWorld, runMatch, step, unpackInput, type FrameInput, type InputSource } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { ReplayPlayer } from '../src/replay';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
function randomSource(seed: number): InputSource {
  let s = seed >>> 0;
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
  const one = (): FrameInput => { const v = r(); return { dir: 1 + (v % 9), buttons: (v >>> 8) % 100 < 20 ? (v >>> 16) & 15 : 0 }; };
  return () => [one(), one()];
}
const { replay } = runMatch(A, B, randomSource(9), { maxFrames: 2000 });
function hashAt(n: number): string {
  const w = createWorld(A, B, { startX: replay.startX });
  for (let i = 0; i < n; i++) step(w, [unpackInput(replay.inputs[i]![0]), unpackInput(replay.inputs[i]![1])]);
  return hashWorld(w);
}

describe('ReplayPlayer', () => {
  it('核对检查点：一致时 mismatch 为 null', () => {
    const p = new ReplayPlayer(A, B, replay, 300);
    expect(p.mismatch).toBeNull();
    expect(p.length).toBe(replay.inputs.length);
    expect(p.pos).toBe(0);
  });
  it('任意位置 seek 的状态，等于从头播到该帧（含往回拖、快照边界）', () => {
    const p = new ReplayPlayer(A, B, replay, 300);
    for (const n of [0, 1, 299, 300, 301, 1234, 600, 5, replay.inputs.length]) {
      p.seek(n);
      expect(p.pos, `seek ${n}`).toBe(n);
      expect(hashWorld(p.w), `seek ${n}`).toBe(hashAt(n));
    }
  });
  it('拖动之后接着逐帧播放也一致；快照没有被播放改动', () => {
    const p = new ReplayPlayer(A, B, replay, 300);
    p.seek(600);
    for (let k = 0; k < 50; k++) p.stepForward();
    expect(hashWorld(p.w)).toBe(hashAt(650));
    p.seek(600);
    expect(hashWorld(p.w)).toBe(hashAt(600));
  });
  it('到末尾时 stepForward 返回 false', () => {
    const p = new ReplayPlayer(A, B, replay);
    p.seek(p.length);
    expect(p.stepForward()).toBe(false);
  });
  it('时间线按帧排序，能找到上一个 / 下一个事件', () => {
    const p = new ReplayPlayer(A, B, replay);
    const hits = p.timeline.filter(t => t.event.type === 'hit' || t.event.type === 'block');
    expect(hits.length).toBeGreaterThan(0);
    expect(p.timeline.map(t => t.frame)).toEqual([...p.timeline.map(t => t.frame)].sort((x, y) => x - y));
    const first = hits[0]!.frame;
    expect(p.nextEventFrame(0, ['hit', 'block'])).toBe(first);
    expect(p.prevEventFrame(first, ['hit', 'block'])).toBeNull();
    expect(p.eventsUpTo(first, ['hit', 'block']).at(-1)!.frame).toBe(first);
  });
  it('检查点被篡改：报出第一个不一致的下标', () => {
    const bad = { ...replay, checkpoints: replay.checkpoints.map((c, i) => (i === 3 ? 'deadbeef' : c)) };
    expect(new ReplayPlayer(A, B, bad).mismatch).toBe(3);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/replay.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`packages/render/src/hud.ts`：在 `HudTracker` 类里加：

```ts
  clone(): HudTracker {
    const c = new HudTracker();
    c.lastEnd = this.lastEnd;
    c.combo[0] = { ...this.combo[0] };
    c.combo[1] = { ...this.combo[1] };
    return c;
  }
```

（`combo` 是 `readonly` 元组，元素本身可以重新赋值；`lastEnd` 是私有字段，在类内部可以访问。）

`packages/render/src/replay.ts`：

```ts
import { CHECKPOINT_EVERY, cloneWorld, createWorld, hashWorld, step, unpackInput, type Replay, type SimEvent, type World } from '@arena/sim';
import type { CompiledFighter } from '@arena/spec';
import { HudTracker } from './hud';

export interface TimelineEntry { frame: number; event: SimEvent }
type Kind = SimEvent['type'];

/** 回放：构造时完整播一遍（时间线、快照、核对检查点），之后可以任意拖动 */
export class ReplayPlayer {
  readonly length: number;
  readonly timeline: TimelineEntry[] = [];
  readonly mismatch: number | null;
  w!: World;
  hud!: HudTracker;
  private readonly snaps: { at: number; w: World; hud: HudTracker }[] = [];

  constructor(private readonly p1: CompiledFighter, private readonly p2: CompiledFighter, private readonly r: Replay, readonly snapshotEvery = 300) {
    this.length = r.inputs.length;
    const w = createWorld(p1, p2, { startX: r.startX });
    const hud = new HudTracker();
    const cps: string[] = [];
    this.snaps.push({ at: 0, w: cloneWorld(w), hud: hud.clone() });
    for (let i = 0; i < this.length; i++) {
      this.apply(w, i);
      hud.observe(w);
      for (const e of w.events) this.timeline.push({ frame: i + 1, event: e });
      if (w.frame % CHECKPOINT_EVERY === 0) cps.push(hashWorld(w));
      if ((i + 1) % snapshotEvery === 0) this.snaps.push({ at: i + 1, w: cloneWorld(w), hud: hud.clone() });
    }
    cps.push(hashWorld(w));
    const n = Math.min(cps.length, r.checkpoints.length);
    let bad: number | null = null;
    for (let i = 0; i < n && bad === null; i++) if (cps[i] !== r.checkpoints[i]) bad = i;
    if (bad === null && cps.length !== r.checkpoints.length) bad = n;
    this.mismatch = bad;
    this.seek(0);
  }

  private apply(w: World, i: number): void {
    const [a, b] = this.r.inputs[i]!;
    step(w, [unpackInput(a), unpackInput(b)]);
  }

  get pos(): number { return this.w.frame; }

  seek(n: number): void {
    const target = Math.max(0, Math.min(this.length, Math.floor(n)));
    let snap = this.snaps[0]!;
    for (const s of this.snaps) if (s.at <= target) snap = s;
    this.w = cloneWorld(snap.w); // 快照本身不能被播放改动
    this.hud = snap.hud.clone();
    while (this.w.frame < target) {
      this.apply(this.w, this.w.frame);
      this.hud.observe(this.w);
    }
  }

  stepForward(): boolean {
    if (this.pos >= this.length) return false;
    this.apply(this.w, this.pos);
    this.hud.observe(this.w);
    return true;
  }

  private match = (t: TimelineEntry, kinds?: Kind[]) => !kinds || kinds.includes(t.event.type);

  nextEventFrame(from: number, kinds?: Kind[]): number | null {
    return this.timeline.find(t => t.frame > from && this.match(t, kinds))?.frame ?? null;
  }

  prevEventFrame(from: number, kinds?: Kind[]): number | null {
    const before = this.timeline.filter(t => t.frame < from && this.match(t, kinds));
    return before.at(-1)?.frame ?? null;
  }

  eventsUpTo(frame: number, kinds?: Kind[]): TimelineEntry[] {
    return this.timeline.filter(t => t.frame <= frame && this.match(t, kinds));
  }
}
```

（`seek` 用的是 `w.frame` 作为输入下标：每次 `step` 都会让 `frame` 加 1，包括打击停顿期间，所以 `w.frame` 恰好等于已经消费的输入帧数。）

`packages/render/src/index.ts` 追加 `export * from './replay';`

- [ ] **Step 4: 运行，确认通过；提交**

Run: `pnpm vitest run packages/render/test/replay.test.ts && pnpm typecheck`
Expected: PASS。

```bash
git add packages/render
git commit -m "feat(render): replay player with snapshots, seeking, event timeline and checkpoint verification

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: 事件解说 `explain`

**Files:**
- Create: `packages/render/src/explain.ts`
- Modify: `packages/render/src/index.ts`
- Test: `packages/render/test/explain.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `HitDetail`；Task 2 的 `parts`。
- Produces:
  - `interface Explanation { frame: number; title: string; lines: string[] }`
  - `explain(e: SimEvent, frame: number, w: World, names: [string, string]): Explanation`——`w` 是该事件那一帧推进之后的世界。各类事件的解说规则：

    | 事件 | 标题 | 内容 |
    |---|---|---|
    | 打击命中 | `<攻方> 的 <槽> 命中 <守方>` | 依次：飞行道具 / 招式帧（生效段第几帧）、攻击部位与第几个圆、碰到受击框还是受击延伸、反击、连段递减、增益、击倒或浮空、伤害 |
    | 普通投 | `<攻方> 投技命中 <守方>` | — |
    | 指令投 | `<攻方> 的 <槽> 指令投成立` | — |
    | 被防 | `<守方> 防住了 <攻方> 的 <槽>` | 段位与防法、削血、招式帧与部位 |
    | 当身 | `<当身方> 的 <槽> 当身成立` | — |
    | `danger` | `<名字> 发动指令投 <槽>` | — |
    | `throw_tech` | 拆投 | — |
    | `round_end` | `第 N 局结束` | KO 或时间到、胜者 |
    | `match_end` | 比赛结束 | 胜者 |

- [ ] **Step 1: 写失败测试**

`packages/render/test/explain.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { createWorld, type SimEvent } from '@arena/sim';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { explain } from '../src/explain';

const N: [string, string] = ['甲', '乙'];
const W = () => createWorld(makeTestFighter('a', { '2SP': EXTRA_MOVES.cgrab }), makeTestFighter('b'));
const text = (x: { title: string; lines: string[] }) => [x.title, ...x.lines].join('\n');

describe('explain', () => {
  it('近身命中：招式帧、生效段第几帧、部位、受击框、伤害', () => {
    const w = W();
    const m = w.fighters[0].def.moves['5H']!;
    const e: SimEvent = { type: 'hit', attacker: 0, slot: '5H', damage: 100, counter: false, combo: 1, detail: { mf: m.startup + 2, circle: 0, via: 'box', projectile: false } };
    const x = explain(e, 120, w, N);
    expect(x.frame).toBe(120);
    expect(x.title).toBe('甲 的 5H 命中 乙');
    expect(text(x)).toContain(`招式第 ${m.startup + 2} 帧（生效段第 2 帧，共 ${m.active} 帧）`);
    expect(text(x)).toContain('攻击部位：foreArm_R → hand_R（第 1 个攻击圆');
    expect(text(x)).toContain('碰到对方的受击框');
    expect(text(x)).toContain('伤害 100');
  });
  it('受击延伸、反击、连段递减', () => {
    const w = W();
    const e: SimEvent = { type: 'hit', attacker: 1, slot: '5L', damage: 30, counter: true, combo: 3, detail: { mf: 9, circle: 0, via: 'ext', projectile: false } };
    const s = text(explain(e, 10, w, N));
    expect(s).toContain('受击延伸');
    expect(s).toContain('反击：对方正处于前摇，伤害 +20%，受击硬直 +4 帧');
    expect(s).toContain('连段第 3 段：伤害按 80% 计算');
  });
  it('飞行道具与增益', () => {
    const w = W();
    w.fighters[1].buff = { kind: 'damage', pct: 115, left: 100 };
    const e: SimEvent = { type: 'hit', attacker: 1, slot: '5SP', damage: 69, counter: false, combo: 1, detail: { mf: 0, circle: -1, via: 'box', projectile: true } };
    const s = text(explain(e, 10, w, N));
    expect(s).toContain('飞行道具命中');
    expect(s).toContain('攻击增益 115%');
  });
  it('普通投、指令投、被防、当身、危险信号', () => {
    const w = W();
    expect(text(explain({ type: 'hit', attacker: 0, slot: 'throw', damage: 120, counter: false, combo: 1 }, 1, w, N))).toContain('可以在 7 帧内按 G 拆投');
    expect(text(explain({ type: 'hit', attacker: 0, slot: '2SP', damage: 150, counter: false, combo: 1 }, 1, w, N))).toContain('不能防御、不能拆投');
    const b = explain({ type: 'block', attacker: 0, slot: '6SP', chip: 9, detail: { mf: 20, circle: 0, via: 'box', projectile: false } }, 1, w, N);
    expect(b.title).toBe('乙 防住了 甲 的 6SP');
    expect(text(b)).toContain('削血 9');
    expect(explain({ type: 'counter_catch', side: 1, slot: '5SP' }, 1, w, N).title).toBe('乙 的 5SP 当身成立');
    expect(explain({ type: 'danger', side: 0, slot: '2SP' }, 1, w, N).title).toBe('甲 发动指令投 2SP');
  });
  it('局与比赛结束', () => {
    const w = W();
    expect(text(explain({ type: 'round_end', winner: 0, reason: 'ko' }, 1, w, N))).toContain('KO，甲 获胜');
    expect(text(explain({ type: 'round_end', winner: null, reason: 'time' }, 1, w, N))).toContain('时间到，平局');
    expect(explain({ type: 'match_end', winner: 1 }, 1, w, N).title).toBe('比赛结束：乙 获胜');
  });
});
```

（DUMMY 的 `5H` 攻击部位是 `foreArm_R → hand_R`；测试角色的 `parts` 全为 0，所以部位一定能解析。）

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/explain.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`packages/render/src/explain.ts`：

```ts
import type { HitDetail, SimEvent, World } from '@arena/sim';
import type { CompiledMove } from '@arena/spec';

export interface Explanation { frame: number; title: string; lines: string[] }

const GUARD = { high: '上段', mid: '中段', low: '下段' } as const;

function detailLines(m: CompiledMove, d: HitDetail | undefined): string[] {
  if (!d) return [];
  if (d.projectile) return ['飞行道具命中'];
  const out = [`招式第 ${d.mf} 帧（生效段第 ${d.mf - m.startup} 帧，共 ${m.active} 帧）`];
  if (d.circle >= 0) {
    const k = d.mf - m.startup - 1;
    const c = m.hit[k]?.[d.circle];
    const pi = m.parts?.[k]?.[d.circle] ?? (m.attackParts.length === 1 ? 0 : undefined);
    const part = pi !== undefined ? m.attackParts[pi] : undefined;
    const tail = `第 ${d.circle + 1} 个攻击圆${c ? `，半径 ${c.r} u` : ''}`;
    out.push(part ? `攻击部位：${part.from} → ${part.to}（${tail}）` : `攻击圆：${tail}`);
  }
  out.push(d.via === 'ext' ? '碰到的是对方出招时伸出的部位（受击延伸），不是身体' : '碰到对方的受击框');
  return out;
}

export function explain(e: SimEvent, frame: number, w: World, names: [string, string]): Explanation {
  const ex = (title: string, lines: string[] = []): Explanation => ({ frame, title, lines });
  switch (e.type) {
    case 'hit': {
      const an = names[e.attacker];
      const dn = names[1 - e.attacker]!;
      if (e.slot === 'throw') return ex(`${an} 投技命中 ${dn}`, ['普通投：不能防御，被投方可以在 7 帧内按 G 拆投', `伤害 ${e.damage}，对手硬倒地`]);
      const A = w.fighters[e.attacker];
      const D = w.fighters[1 - e.attacker]!;
      const m = A.def.moves[e.slot]!;
      if (m.block === 'command_grab') return ex(`${an} 的 ${e.slot} 指令投成立`, ['指令投：不能防御、不能拆投', `伤害 ${e.damage}，对手硬倒地`]);
      const lines = detailLines(m, e.detail);
      if (e.counter) lines.push('反击：对方正处于前摇，伤害 +20%，受击硬直 +4 帧');
      if (e.combo >= 2) lines.push(`连段第 ${e.combo} 段：伤害按 ${Math.max(30, 100 - 10 * (e.combo - 1))}% 计算`);
      if (A.buff?.kind === 'damage') lines.push(`攻击增益 ${A.buff.pct}%`);
      if (D.buff?.kind === 'defense') lines.push(`对方防御增益 ${D.buff.pct}%`);
      if (D.mode === 'launched') lines.push('对方被打上浮空');
      else if (m.knockdown === 'soft' || m.knockdown === 'hard') lines.push(m.knockdown === 'soft' ? '软倒地' : '硬倒地');
      lines.push(`伤害 ${e.damage}`);
      return ex(`${an} 的 ${e.slot} 命中 ${dn}`, lines);
    }
    case 'block': {
      const an = names[e.attacker];
      const dn = names[1 - e.attacker]!;
      const m = w.fighters[e.attacker].def.moves[e.slot]!;
      const D = w.fighters[1 - e.attacker]!;
      const lines = [`${GUARD[m.guard]}攻击，${D.crouching ? '蹲防' : '立防'}挡住`];
      if (e.chip > 0) lines.push(`必杀技被防：削血 ${e.chip}`);
      lines.push(...detailLines(m, e.detail));
      return ex(`${dn} 防住了 ${an} 的 ${e.slot}`, lines);
    }
    case 'counter_catch':
      return ex(`${names[e.side]} 的 ${e.slot} 当身成立`, ['接住了对手的近身打击，这一击作废', '随后打出反击']);
    case 'danger':
      return ex(`${names[e.side]} 发动指令投 ${e.slot}`, ['危险：不能防御、不能拆投，只能躲开或打断前摇']);
    case 'throw_tech':
      return ex('拆投', ['双方同时投或被投方及时按 G：双方弹开']);
    case 'round_end':
      return ex(`第 ${w.round} 局结束`, [`${e.reason === 'ko' ? 'KO' : '时间到'}，${e.winner === null ? '平局' : `${names[e.winner]} 获胜`}`]);
    case 'match_end':
      return ex(`比赛结束：${e.winner === null ? '平局' : `${names[e.winner]} 获胜`}`);
  }
}
```

`packages/render/src/index.ts` 追加 `export * from './explain';`

- [ ] **Step 4: 运行，确认通过；提交**

Run: `pnpm vitest run packages/render/test/explain.test.ts && pnpm typecheck`
Expected: PASS。

```bash
git add packages/render
git commit -m "feat(render): Chinese explanations for hits, blocks, grabs, counters and round ends

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: 特效层（`fx.json`、状态特效、危险闪光回调）

**Files:**
- Create: `packages/render/src/fx.ts`、`packages/render/src/fx-view.ts`
- Modify: `packages/render/src/fighter-view.ts`（`node()`）、`effects.ts`（新火花种类）、`arena-renderer.ts`、`index.ts`
- Test: `packages/render/test/fx.test.ts`

**Interfaces:**
- Consumes: Task 3 的 `FxFile`、`FxEmitter`、`FxTrail`。
- Produces:
  - `movePhase(f: Fighter): 'startup' | 'active' | 'recovery' | null`
  - `interface FxCue { side: Side; slot: Slot; index: number }`
  - `fxCues(w: World, fx: readonly [FxFile | null, FxFile | null]): { streams: FxCue[]; bursts: FxCue[]; trails: { side: Side; slot: Slot }[] }`——`streams` 和 `trails` 由当前状态决定；`bursts` 由本帧的 `hit`、`block` 事件决定（攻方这一招 `on` 为对应事件的发射器）。
  - `FighterView.node(name: string): TransformNode | undefined`
  - `Sparks.burst(kind: 'hit' | 'block' | 'catch' | 'teleport', x, y)`
  - `sparkAt` 新增：`counter_catch` → `{ kind: 'catch', x: 当身方 x, y: 当身方 y + 1100 }`
  - `class FxView { constructor(scene: Scene, views: [FighterView, FighterView], fx: readonly [FxFile | null, FxFile | null]); update(w: World): void; onStep(w: World): void; dispose(): void }`
  - `class StatusFx { constructor(scene: Scene, views: [FighterView, FighterView]); update(w: World): void; dispose(): void }`——增益光环：攻击增益为红色，防御增益为蓝色。
  - `ArenaRenderer` 的构造参数 `opts` 新增 `fx?: readonly [FxFile | null, FxFile | null]`、`onDanger?: (side: Side) => void`；`onStep` 额外处理当身火花、瞬移残影（瞬移招式的第一个生效帧）和危险信号回调。

- [ ] **Step 1: 写失败测试**

`packages/render/test/fx.test.ts`：

```ts
import { afterEach, describe, it, expect } from 'vitest';
import { NullEngine, Scene } from '@babylonjs/core';
import { createWorld, startMove } from '@arena/sim';
import { makeTestFighter, EXTRA_MOVES } from '@arena/spec/testing';
import type { FxFile } from '@arena/spec';
import { commonActions, makeRigGlb } from '@arena/bake/testing';
import { fxCues, movePhase } from '../src/fx';
import { ArenaRenderer, sparkAt } from '../src/arena-renderer';
import { loadFighterAsset } from '../src/fighter-view';

const FX: FxFile = {
  specVersion: '0.3',
  moves: {
    '5H': {
      emitters: [
        { bone: 'hand_R', on: 'active', colors: ['#ffffff', '#ff8800'], count: 50, lifetime: 20, speed: 1000, size: 60, shape: 'sphere' },
        { bone: 'hand_R', on: 'hit', colors: ['#ffff00', '#ff0000'], count: 30, lifetime: 10, speed: 2000, size: 40, shape: 'point' },
      ],
      trail: { bone: 'hand_R', color: '#88ccff', width: 80, length: 10 },
    },
  },
};
const W = () => createWorld(makeTestFighter('a'), makeTestFighter('b', { '6SP': EXTRA_MOVES.teleportBehind }));

describe('movePhase / fxCues', () => {
  it('按招式阶段给出持续发射和拖尾', () => {
    const w = W();
    const f = w.fighters[0];
    const m = f.def.moves['5H']!;
    startMove(f, '5H');
    expect(movePhase(f)).toBe('startup');
    expect(fxCues(w, [FX, null])).toEqual({ streams: [], bursts: [], trails: [] });
    f.mf = m.startup + 1;
    expect(movePhase(f)).toBe('active');
    expect(fxCues(w, [FX, null])).toEqual({ streams: [{ side: 0, slot: '5H', index: 0 }], bursts: [], trails: [{ side: 0, slot: '5H' }] });
    f.mf = m.startup + m.active + 1;
    expect(movePhase(f)).toBe('recovery');
    expect(fxCues(w, [FX, null]).streams).toEqual([]);
  });
  it('命中事件触发攻方这一招的 hit 发射器；别人的事件不触发', () => {
    const w = W();
    w.events = [{ type: 'hit', attacker: 0, slot: '5H', damage: 100, counter: false, combo: 1 }];
    expect(fxCues(w, [FX, null]).bursts).toEqual([{ side: 0, slot: '5H', index: 1 }]);
    w.events = [{ type: 'hit', attacker: 1, slot: '5H', damage: 100, counter: false, combo: 1 }];
    expect(fxCues(w, [FX, null]).bursts).toEqual([]);
  });
  it('没有 fx.json 时什么都不发', () => {
    const w = W();
    startMove(w.fighters[0], '5H');
    w.fighters[0].mf = w.fighters[0].def.moves['5H']!.startup + 1;
    expect(fxCues(w, [null, null])).toEqual({ streams: [], bursts: [], trails: [] });
  });
});

describe('sparkAt：当身火花', () => {
  it('放在当身方身上', () => {
    const w = W();
    expect(sparkAt(w, { type: 'counter_catch', side: 1, slot: '5SP' })).toEqual({ kind: 'catch', x: 1500, y: 1100 });
  });
});

describe('ArenaRenderer 带特效配置（NullEngine）', () => {
  let engine: NullEngine | null = null;
  afterEach(() => { engine?.dispose(); engine = null; });
  it('带 fx 与 onDanger 构造、渲染、处理事件都不抛异常，危险信号会回调', async () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const asset = await loadFighterAsset(scene, await makeRigGlb({ actions: commonActions(4) }));
    const dangers: number[] = [];
    const r = new ArenaRenderer(scene, [asset, asset], { effects: false, fx: [FX, null], onDanger: s => dangers.push(s) });
    const w = W();
    r.render(w, null, 0);
    w.events = [{ type: 'danger', side: 1, slot: '2SP' }, { type: 'counter_catch', side: 0, slot: '5SP' }];
    expect(() => r.onStep(w)).not.toThrow();
    expect(dangers).toEqual([1]);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/render/test/fx.test.ts`
Expected: FAIL。

- [ ] **Step 3: 纯逻辑**

`packages/render/src/fx.ts`：

```ts
import { moveOf, type Fighter, type Side, type World } from '@arena/sim';
import type { FxFile, Slot } from '@arena/spec';

export type MovePhase = 'startup' | 'active' | 'recovery';
export interface FxCue { side: Side; slot: Slot; index: number }

export function movePhase(f: Fighter): MovePhase | null {
  if (f.mode !== 'attack') return null;
  const m = moveOf(f);
  if (!m) return null;
  return f.mf <= m.startup ? 'startup' : f.mf <= m.startup + m.active ? 'active' : 'recovery';
}

/** 本帧应该在哪些挂点发射粒子、显示拖尾，以及因命中 / 被防而爆发哪些发射器 */
export function fxCues(w: World, fx: readonly [FxFile | null, FxFile | null]) {
  const streams: FxCue[] = [];
  const bursts: FxCue[] = [];
  const trails: { side: Side; slot: Slot }[] = [];
  for (const side of [0, 1] as const) {
    const f = w.fighters[side];
    const ph = movePhase(f);
    const spec = f.move ? fx[side]?.moves[f.move] : undefined;
    if (!ph || !spec || !f.move) continue;
    spec.emitters?.forEach((e, index) => { if (e.on === ph) streams.push({ side, slot: f.move!, index }); });
    if (ph === 'active' && spec.trail) trails.push({ side, slot: f.move });
  }
  for (const e of w.events) {
    if ((e.type !== 'hit' && e.type !== 'block') || e.slot === 'throw') continue;
    fx[e.attacker]?.moves[e.slot]?.emitters?.forEach((em, index) => { if (em.on === e.type) bursts.push({ side: e.attacker, slot: e.slot as Slot, index }); });
  }
  return { streams, bursts, trails };
}
```

（`startMove` 需要从 `@arena/sim` 导出：如果 `packages/sim/src/index.ts` 还没有导出它，就把 `export { buffed, moveOf, totalFrames } from './fighter';` 改为 `export { buffed, moveOf, startMove, totalFrames } from './fighter';`。）

- [ ] **Step 4: Babylon 部分**

`packages/render/src/fighter-view.ts` 在 `worldPos` 之前加：

```ts
  /** 按骨骼名（不带前缀）取节点 */
  node(name: string): TransformNode | undefined { return this.nodes.get(name); }
```

`packages/render/src/effects.ts`：
1. `Sparks` 的 `systems` 类型改为 `Map<SparkKind, ParticleSystem>`，在文件顶部加 `export type SparkKind = 'hit' | 'block' | 'catch' | 'teleport';`。
2. `make` 的第一个参数类型改为 `SparkKind`，在两次 `make(...)` 之后加：

```ts
    make('catch', new Color4(1, 1, 0.85, 1), new Color4(1, 0.8, 0.3, 1));
    make('teleport', new Color4(0.75, 0.5, 1, 1), new Color4(0.35, 0.2, 0.8, 1));
```

3. `burst` 的参数类型改为 `SparkKind`，粒子数改为 `kind === 'hit' ? 40 : kind === 'teleport' ? 60 : kind === 'catch' ? 50 : 20`。
4. 导出 `dotTexture`（`export function dotTexture …`），供 `fx-view.ts` 复用。

`packages/render/src/fx-view.ts`：

```ts
import {
  Color3, Color4, ParticleSystem, StandardMaterial, TrailMesh, TransformNode, Vector3,
  type DynamicTexture, type Scene,
} from '@babylonjs/core';
import type { Side, World } from '@arena/sim';
import type { FxEmitter, FxFile, Slot } from '@arena/spec';
import { dotTexture } from './effects';
import { fxCues } from './fx';
import type { FighterView } from './fighter-view';

const rgb = (hex: string) => Color3.FromHexString(hex);
const rgba = (hex: string, a = 1) => { const c = rgb(hex); return new Color4(c.r, c.g, c.b, a); };

/** fx.json 的发射器与拖尾。没有 document（Node 测试）时什么都不做 */
export class FxView {
  private readonly systems = new Map<string, ParticleSystem>();
  private readonly trails = new Map<string, { gen: TransformNode; mesh: TrailMesh }>();
  private readonly tex: DynamicTexture | null;

  constructor(private readonly scene: Scene, private readonly views: [FighterView, FighterView], private readonly fx: readonly [FxFile | null, FxFile | null]) {
    this.tex = typeof document === 'undefined' ? null : dotTexture(scene);
  }

  private system(side: Side, slot: Slot, index: number): ParticleSystem | null {
    if (!this.tex) return null;
    const key = `${side}:${slot}:${index}`;
    let ps = this.systems.get(key);
    if (ps) return ps;
    const e: FxEmitter = this.fx[side]!.moves[slot]!.emitters![index]!;
    ps = new ParticleSystem(`fx_${key}`, e.count, this.scene);
    ps.particleTexture = this.tex;
    ps.emitter = Vector3.Zero();
    ps.color1 = rgba(e.colors[0]!);
    ps.color2 = rgba(e.colors[1]!);
    ps.colorDead = rgba(e.colors[2] ?? e.colors[1]!, 0);
    ps.minSize = (e.size / 1000) * 0.6;
    ps.maxSize = e.size / 1000;
    ps.minLifeTime = (e.lifetime / 60) * 0.6;
    ps.maxLifeTime = e.lifetime / 60;
    ps.minEmitPower = (e.speed / 1000) * 0.5;
    ps.maxEmitPower = e.speed / 1000;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    if (e.shape === 'sphere') ps.createSphereEmitter(e.size / 1000);
    else if (e.shape === 'cone') ps.createConeEmitter(e.size / 1000, Math.PI / 4);
    else ps.createPointEmitter(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
    ps.emitRate = 0;
    ps.manualEmitCount = 0;
    ps.start();
    this.systems.set(key, ps);
    return ps;
  }

  private placeAt(ps: ParticleSystem, side: Side, bone: string): boolean {
    if (!this.views[side].node(bone)) return false;
    (ps.emitter as Vector3).copyFrom(this.views[side].worldPos(bone));
    return true;
  }

  /** 每个显示帧调用：持续发射器跟随骨骼，拖尾在生效段显示 */
  update(w: World): void {
    const { streams, trails } = fxCues(w, this.fx);
    const on = new Set(streams.map(c => `${c.side}:${c.slot}:${c.index}`));
    for (const [key, ps] of this.systems) if (!on.has(key)) ps.emitRate = 0;
    for (const c of streams) {
      const ps = this.system(c.side, c.slot, c.index);
      const e = this.fx[c.side]!.moves[c.slot]!.emitters![c.index]!;
      if (ps && this.placeAt(ps, c.side, e.bone)) ps.emitRate = (e.count * 60) / e.lifetime;
    }
    const want = new Set(trails.map(t => `${t.side}:${t.slot}`));
    for (const [key, t] of this.trails) if (!want.has(key)) { t.mesh.dispose(); t.gen.dispose(); this.trails.delete(key); }
    for (const t of trails) {
      const key = `${t.side}:${t.slot}`;
      if (this.trails.has(key) || !this.tex) continue;
      const spec = this.fx[t.side]!.moves[t.slot]!.trail!;
      const bone = this.views[t.side].node(spec.bone);
      if (!bone) continue;
      const gen = new TransformNode(`trailgen_${key}`, this.scene);
      gen.parent = bone;
      const mesh = new TrailMesh(`trail_${key}`, gen, this.scene, spec.width / 1000, spec.length, true);
      const mat = new StandardMaterial(`trailmat_${key}`, this.scene);
      mat.emissiveColor = rgb(spec.color);
      mat.disableLighting = true;
      mat.alpha = 0.7;
      mesh.material = mat;
      this.trails.set(key, { gen, mesh });
    }
  }

  /** 每次 step 之后调用：命中 / 被防时在挂点爆发 */
  onStep(w: World): void {
    for (const c of fxCues(w, this.fx).bursts) {
      const ps = this.system(c.side, c.slot, c.index);
      const e = this.fx[c.side]!.moves[c.slot]!.emitters![c.index]!;
      if (ps && this.placeAt(ps, c.side, e.bone)) ps.manualEmitCount = e.count;
    }
  }

  dispose(): void {
    for (const ps of this.systems.values()) ps.dispose();
    for (const t of this.trails.values()) { t.mesh.dispose(); t.gen.dispose(); }
  }
}

/** 增益光环：攻击增益红色、防御增益蓝色，挂在胸口 */
export class StatusFx {
  private readonly aura: (ParticleSystem | null)[] = [null, null];

  constructor(private readonly scene: Scene, private readonly views: [FighterView, FighterView]) {
    if (typeof document === 'undefined') return;
    const tex = dotTexture(scene);
    for (const side of [0, 1] as const) {
      const ps = new ParticleSystem(`aura_${side}`, 120, scene);
      ps.particleTexture = tex;
      ps.emitter = Vector3.Zero();
      ps.createSphereEmitter(0.35);
      ps.minSize = 0.04; ps.maxSize = 0.1;
      ps.minLifeTime = 0.3; ps.maxLifeTime = 0.6;
      ps.minEmitPower = 0.2; ps.maxEmitPower = 0.6;
      ps.gravity = new Vector3(0, 1.5, 0);
      ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      ps.emitRate = 0;
      ps.start();
      this.aura[side] = ps;
    }
  }

  update(w: World): void {
    for (const side of [0, 1] as const) {
      const ps = this.aura[side];
      if (!ps) continue;
      const b = w.fighters[side].buff;
      ps.emitRate = b ? 120 : 0;
      if (!b) continue;
      const c = b.kind === 'damage' ? new Color4(1, 0.35, 0.2, 1) : new Color4(0.3, 0.6, 1, 1);
      ps.color1 = c; ps.color2 = c; ps.colorDead = new Color4(c.r, c.g, c.b, 0);
      if (this.views[side].node('chest')) (ps.emitter as Vector3).copyFrom(this.views[side].worldPos('chest'));
    }
  }

  dispose(): void { for (const ps of this.aura) ps?.dispose(); }
}
```

`packages/render/src/arena-renderer.ts`：
1. import 增加 `import type { FxFile } from '@arena/spec';`、`import { moveOf, type Side } from '@arena/sim';`、`import { FxView, StatusFx } from './fx-view';`，以及 `type SparkKind`（来自 `./effects`）。
2. `sparkAt` 改为：

```ts
export function sparkAt(w: World, e: SimEvent): { kind: SparkKind; x: number; y: number } | null {
  if (e.type === 'counter_catch') { const f = w.fighters[e.side]; return { kind: 'catch', x: f.x, y: f.y + SPARK_Y }; }
  if (e.type !== 'hit' && e.type !== 'block') return null;
  const d = w.fighters[1 - e.attacker]!;
  return { kind: e.type, x: d.x, y: d.y + SPARK_Y };
}
```

3. `pending`、`lastSparks` 里的 `kind` 类型改为 `SparkKind`；`pending` 的 `defender` 字段改名为 `owner: Side`（火花跟随哪一方的插值偏移）。`onStep` 改为：

```ts
  onStep(w: World): void {
    for (const e of w.events) {
      const s = sparkAt(w, e);
      if (s) this.pending.push({ ...s, owner: e.type === 'counter_catch' ? e.side : (1 - (e as { attacker: Side }).attacker) as Side });
      if (e.type === 'danger') this.onDanger?.(e.side);
    }
    // 瞬移：第一个生效帧在新位置放残影
    for (const side of [0, 1] as const) {
      const f = w.fighters[side];
      const m = f.mode === 'attack' ? moveOf(f) : null;
      if (m?.block === 'teleport' && f.mf === m.startup + 1 && w.hitstop === 0) this.pending.push({ kind: 'teleport', x: f.x, y: f.y + SPARK_Y, owner: side });
    }
    this.fxView?.onStep(w);
  }
```

   `render()` 里计算火花位置处把 `off[p.defender]` 改为 `off[p.owner]`。

4. 构造函数签名改为 `constructor(readonly scene: Scene, assets: [AssetContainer, AssetContainer], opts: { effects?: boolean; fx?: readonly [FxFile | null, FxFile | null]; onDanger?: (side: Side) => void } = {})`；类里新增字段 `private readonly onDanger?: (side: Side) => void;`、`private readonly fxView: FxView | null;`、`private readonly status: StatusFx | null;`，在构造函数末尾：

```ts
    this.onDanger = opts.onDanger;
    this.fxView = opts.fx ? new FxView(scene, this.views, opts.fx) : null;
    this.status = effects ? new StatusFx(scene, this.views) : null;
```

5. `render()` 末尾（`this.debugView.update(…)` 之前）加：`this.fxView?.update(w); this.status?.update(w);`

`packages/render/src/index.ts` 追加：

```ts
export * from './fx';
export * from './fx-view';
```

- [ ] **Step 5: 运行，确认通过；全量**

Run: `pnpm vitest run packages/render/test && pnpm test && pnpm typecheck`
Expected: 全部 PASS（`renderer.test.ts` 里"火花放在防守方网格的显示位置上"仍然通过）。

- [ ] **Step 6: 提交**

```bash
git add packages/render packages/sim/src/index.ts
git commit -m "feat(render): fx.json emitters and trails, buff aura, teleport afterimage, counter-catch spark and danger callback

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: 应用——本地、人机、观战模式与回放导出

**Files:**
- Create: `apps/arena/src/vite-env.d.ts`、`apps/arena/src/load.ts`、`apps/arena/src/play.ts`、`apps/arena/src/menu.ts`
- Modify: `apps/arena/src/main.ts`（改为路由）、`apps/arena/src/hud-dom.ts`、`apps/arena/src/style.css`、`apps/arena/index.html`、`apps/arena/vite.config.ts`、`apps/arena/package.json`

**Interfaces:**
- Consumes: Task 3–8 的全部导出；`@arena/ai-runtime` 的 `BrainPlayer`、`chooseBrain`、`REACTION_DELAY`；`@arena/spec` 的 `compileFighter`、`validateManifest`、`strategyDefaults`、`validateFx`。
- Produces:
  - `load.ts`：
    - `interface FighterEntry { id: string; files: string[] }`
    - `interface LoadedFighter { id: string; name: string; label: string; def: CompiledFighter; packHash: string; manifest: Manifest | null; brainSource: string | null; fx: FxFile | null; glbUrl: string }`
    - `fighterIndex(): Promise<FighterEntry[]>`、`loadFighter(e: FighterEntry): Promise<LoadedFighter>`
  - `play.ts`：`startPlay(mode: 'local' | 'cpu' | 'watch', q: URLSearchParams, index: FighterEntry[]): Promise<void>`
  - `menu.ts`：`menuUrl(s: { mode: string; p1: string; p2: string; p1brain: string; p2brain: string; seed: string }): string`、`mountMenu(index: FighterEntry[], q: URLSearchParams): void`
  - 页面调试钩子 `window.__arena = { match, driver, renderer, keys, seed, record(): MatchRecord, runFrames(n: number): void }`

- [ ] **Step 1: 配置与依赖**

`apps/arena/package.json` 的 `dependencies` 增加 `"@arena/ai-runtime": "workspace:*"`；`devDependencies` 增加 `"@arena/harness": "workspace:*"`。

`apps/arena/vite.config.ts` 改为：

```ts
import { defineConfig } from 'vite';

export default defineConfig({
  // 渲染包和应用必须共用同一份 Babylon，否则 instanceof 判断和全局注册（glTF 加载器）会失效
  resolve: { dedupe: ['@babylonjs/core', '@babylonjs/loaders'] },
  // QuickJS 的 .wasm 用 new URL(…, import.meta.url) 加载；依赖预构建会把这个 URL 改坏（实测拿到的是 HTML）
  optimizeDeps: { exclude: ['quickjs-emscripten', 'quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync'] },
  server: { host: '127.0.0.1', port: 5190, strictPort: true },
  preview: { host: '127.0.0.1', port: 5190, strictPort: true },
});
```

`apps/arena/src/vite-env.d.ts`：

```ts
/// <reference types="vite/client" />
```

Run: `pnpm install && pnpm arena:prepare`
Expected: 因为 `bake` 源码改过，5 个角色会自动重建；`index.json` 变成 `{ id, files }[]` 格式。

- [ ] **Step 2: 加载**

`apps/arena/src/load.ts`：

```ts
import { compileFighter, strategyDefaults, validateFx, validateManifest, type CompiledFighter, type FxFile, type Manifest, type MovesFile } from '@arena/spec';
import { sha256Hex } from '@arena/render';

export interface FighterEntry { id: string; files: string[] }
export interface LoadedFighter {
  id: string; name: string; label: string; def: CompiledFighter; packHash: string;
  manifest: Manifest | null; brainSource: string | null; fx: FxFile | null; glbUrl: string;
}

async function text(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`读取 ${url} 失败：HTTP ${r.status}`);
  return r.text();
}

export async function fighterIndex(): Promise<FighterEntry[]> {
  const raw = await text('/fighters/index.json').catch(() => { throw new Error('没有找到角色产物。请先运行：pnpm arena:prepare'); });
  const list = JSON.parse(raw) as FighterEntry[];
  if (!Array.isArray(list) || !list.length || typeof list[0] !== 'object') throw new Error('角色列表为空或是旧格式。请重新运行：pnpm arena:prepare');
  return list;
}

export async function loadFighter(e: FighterEntry): Promise<LoadedFighter> {
  const base = `/fighters/${encodeURIComponent(e.id)}/`;
  const has = (f: string) => e.files.includes(f);
  try {
    const [movesText, framesText] = await Promise.all([text(base + 'moves.json'), text(base + 'frames.json')]);
    const moves = JSON.parse(movesText) as MovesFile;
    const def = compileFighter(e.id, moves, JSON.parse(framesText));
    let manifest: Manifest | null = null;
    if (has('manifest.json')) {
      const v = validateManifest(JSON.parse(await text(base + 'manifest.json')));
      if (!v.ok) throw new Error('清单不合法：\n' + v.errors.map(x => `${x.path}: ${x.allowed}`).join('\n'));
      manifest = v.manifest;
    }
    let fx: FxFile | null = null;
    if (has('fx.json')) {
      const v = validateFx(JSON.parse(await text(base + 'fx.json')), moves);
      if (!v.ok) throw new Error('特效不合法：\n' + v.errors.map(x => `${x.path}: ${x.allowed}`).join('\n'));
      fx = v.fx;
    }
    const brainSource = has('brain.js') ? await text(base + 'brain.js') : null;
    const author = manifest?.author ? ` · ${manifest.author.model} / ${manifest.author.host}` : '';
    return {
      id: e.id, name: manifest?.name ?? e.id, label: `${e.id}${author}`, def,
      packHash: await sha256Hex(movesText + '\n' + framesText),
      manifest, brainSource, fx, glbUrl: base + 'fighter.glb',
    };
  } catch (err) {
    throw new Error(`角色 ${e.id} 加载失败：\n${(err as Error).message}`);
  }
}

export const ownStrategy = (f: LoadedFighter) => strategyDefaults(f.manifest);
```

- [ ] **Step 3: 对战模式**

`apps/arena/src/play.ts`：

```ts
import { Engine, Scene, type AssetContainer } from '@babylonjs/core';
import { BrainPlayer, chooseBrain, REACTION_DELAY } from '@arena/ai-runtime';
import GENERIC from '@arena/ai-runtime/brains/generic.js?raw';
import type { SideMeta } from '@arena/harness';
import {
  ArenaRenderer, buildRecord, debugRows, FixedStep, KeyTracker, loadFighterAsset, LocalMatch, MatchDriver,
  P1_KEYS, P2_KEYS, sha256Hex, snapPositions, type Controller, type PosSnap,
} from '@arena/render';
import { HudDom } from './hud-dom';
import { loadFighter, ownStrategy, type FighterEntry } from './load';

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!;

function pick(index: FighterEntry[], q: URLSearchParams): [FighterEntry, FighterEntry] {
  const ids = [q.get('p1') ?? index[0]!.id, q.get('p2') ?? index[1]?.id ?? index[0]!.id];
  return ids.map(id => {
    const e = index.find(x => x.id === id);
    if (!e) throw new Error(`没有角色 "${id}"。可选：${index.map(x => x.id).join('、')}`);
    return e;
  }) as [FighterEntry, FighterEntry];
}

function flash(): void {
  const el = document.getElementById('flash')!;
  el.classList.remove('on');
  void el.offsetWidth; // 重新触发 CSS 动画
  el.classList.add('on');
}

export async function startPlay(mode: 'local' | 'cpu' | 'watch', q: URLSearchParams, index: FighterEntry[]): Promise<void> {
  const fighters = await Promise.all(pick(index, q).map(loadFighter));
  const seed = q.get('seed') !== null ? Number(q.get('seed')) >>> 0 : randomSeed();
  const delay = q.get('delay') !== null ? Number(q.get('delay')) : REACTION_DELAY;
  const human = [mode !== 'watch', mode === 'local'];

  const ctrls: Controller[] = [];
  const sides: SideMeta[] = [];
  const players: (BrainPlayer | null)[] = [];
  for (const i of [0, 1] as const) {
    const f = fighters[i]!;
    if (human[i]) {
      ctrls.push({ kind: 'human', keys: i === 0 ? P1_KEYS : P2_KEYS });
      players.push(null);
      sides.push({ id: f.id, packHash: f.packHash, brain: 'keyboard', brainHash: '', strategy: {} });
      continue;
    }
    const c = chooseBrain(q.get(`p${i + 1}brain`) ?? undefined, { source: f.brainSource, strategy: ownStrategy(f) }, GENERIC);
    const player = await BrainPlayer.create(c.source, { side: i, seed });
    const r = player.init(f.def, fighters[1 - i]!.def, delay, c.strategy);
    if (!r.ok) throw new Error(`P${i + 1}（${f.id}）的 AI 初始化失败：${r.error}`);
    ctrls.push({ kind: 'brain', player });
    players.push(player);
    sides.push({ id: f.id, packHash: f.packHash, brain: c.name, brainHash: await sha256Hex(c.source), strategy: c.strategy });
  }

  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const cache = new Map<string, Promise<AssetContainer>>();
  const asset = (url: string) => { if (!cache.has(url)) cache.set(url, loadFighterAsset(scene, url)); return cache.get(url)!; };
  const assets = (await Promise.all(fighters.map(f => asset(f.glbUrl)))) as [AssetContainer, AssetContainer];

  const match = new LocalMatch(fighters[0]!.def, fighters[1]!.def);
  const driver = new MatchDriver(match, ctrls as [Controller, Controller], delay);
  const renderer = new ArenaRenderer(scene, assets, { fx: [fighters[0]!.fx, fighters[1]!.fx], onDanger: flash });
  renderer.reset(match.w);
  const hud = new HudDom(document.getElementById('hud')!, document.getElementById('banner')!);
  const labels: [string, string] = [0, 1].map(i => `${fighters[i]!.label} · ${sides[i]!.brain}`) as [string, string];
  const names: [string, string] = [fighters[0]!.name, fighters[1]!.name];
  const debugBox = document.getElementById('debug')!;
  document.getElementById('seed')!.textContent = `种子 ${seed}`;
  const keys = new KeyTracker();
  const clock = new FixedStep();
  let prev: PosSnap | null = null;
  let paused = false;

  const stepOnce = () => {
    prev = snapPositions(match.w);
    driver.step(keys.sample());
    renderer.onStep(match.w);
  };
  const record = () => buildRecord(match, { seed, delay, sides: [sides[0]!, sides[1]!], stats: [players[0]?.stats ?? null, players[1]?.stats ?? null] });
  const download = () => {
    const blob = new Blob([JSON.stringify(record())], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `arena-${fighters[0]!.id}-vs-${fighters[1]!.id}-${seed}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  addEventListener('keydown', e => {
    if (e.code === 'F1') { e.preventDefault(); renderer.debug = !renderer.debug; debugBox.hidden = !renderer.debug; return; }
    if (e.code === 'F2') { e.preventDefault(); paused = !paused; return; }
    if (e.code === 'F3') { e.preventDefault(); if (paused) stepOnce(); return; }
    if (e.code === 'F6') { e.preventDefault(); download(); return; }
    if (e.code === 'Enter' && match.over) { location.reload(); return; }
    if (keys.key(e.code, true)) e.preventDefault();
  });
  addEventListener('keyup', e => { if (keys.key(e.code, false)) e.preventDefault(); });
  addEventListener('blur', () => keys.clear());
  addEventListener('resize', () => engine.resize());

  let last = performance.now();
  engine.runRenderLoop(() => {
    const now = performance.now();
    const { steps, alpha } = clock.advance(paused ? 0 : now - last);
    last = now;
    for (let i = 0; i < steps; i++) stepOnce();
    renderer.render(match.w, prev, paused ? 1 : alpha);
    hud.update(match.hud.model(match.w, names), labels);
    if (renderer.debug) debugBox.textContent = debugRows(match.w).join('\n');
    scene.render();
  });

  (window as unknown as { __arena: unknown }).__arena = {
    match, driver, renderer, keys, seed, record,
    runFrames: (n: number) => { for (let i = 0; i < n; i++) stepOnce(); },
  };
}
```

`apps/arena/src/hud-dom.ts`：`update` 增加第二个参数 `labels?: [string, string]`，每侧多设置一行 `$(s, '.label').textContent = labels?.[i] ?? '';`。

- [ ] **Step 4: 菜单与路由**

`apps/arena/src/menu.ts`：

```ts
import type { FighterEntry } from './load';

export interface MenuState { mode: string; p1: string; p2: string; p1brain: string; p2brain: string; seed: string }

export function menuUrl(s: MenuState): string {
  const q = new URLSearchParams({ mode: s.mode, p1: s.p1, p2: s.p2 });
  if (s.p1brain && s.p1brain !== 'self') q.set('p1brain', s.p1brain);
  if (s.p2brain && s.p2brain !== 'self') q.set('p2brain', s.p2brain);
  if (s.seed.trim()) q.set('seed', s.seed.trim());
  return `?${q.toString()}`;
}

const MODES = [['local', '本地双人'], ['cpu', '人机对战'], ['watch', 'AI 观战'], ['replay', '回放']] as const;
const BRAINS = ['self', 'generic:balanced', 'generic:pressure', 'generic:zoner', 'generic:counter'];

/** Esc 打开 / 关闭菜单 */
export function mountMenu(index: FighterEntry[], q: URLSearchParams): void {
  const el = document.getElementById('menu')!;
  const opt = (v: string, t = v) => `<option value="${v}">${t}</option>`;
  const fighters = index.map(f => opt(f.id)).join('');
  el.innerHTML = `
    <h2>Agent 格斗台</h2>
    <label>模式 <select name="mode">${MODES.map(([v, t]) => opt(v, t)).join('')}</select></label>
    <label>P1 <select name="p1">${fighters}</select> <select name="p1brain">${BRAINS.map(b => opt(b, b === 'self' ? '自带 AI' : b)).join('')}</select></label>
    <label>P2 <select name="p2">${fighters}</select> <select name="p2brain">${BRAINS.map(b => opt(b, b === 'self' ? '自带 AI' : b)).join('')}</select></label>
    <label>种子 <input name="seed" placeholder="留空随机"></label>
    <button>开始</button>
    <p>键盘一方的 AI 选项不生效；回放模式请把记录文件拖进页面。</p>`;
  const field = (n: string) => el.querySelector(`[name="${n}"]`) as HTMLInputElement | HTMLSelectElement;
  for (const n of ['mode', 'p1', 'p2', 'p1brain', 'p2brain', 'seed']) {
    const v = q.get(n) ?? (n === 'mode' ? 'local' : n === 'p1' ? index[0]!.id : n === 'p2' ? (index[1] ?? index[0]!).id : n.endsWith('brain') ? 'self' : '');
    field(n).value = v;
  }
  el.querySelector('button')!.addEventListener('click', () => {
    const s = Object.fromEntries(['mode', 'p1', 'p2', 'p1brain', 'p2brain', 'seed'].map(n => [n, field(n).value])) as unknown as MenuState;
    location.search = menuUrl(s);
  });
  addEventListener('keydown', e => { if (e.code === 'Escape') el.hidden = !el.hidden; });
}
```

`apps/arena/src/main.ts`（整个替换）：

```ts
import { fighterIndex } from './load';
import { mountMenu } from './menu';
import { startPlay } from './play';
import { startReplay } from './replay-ui';

const errorBox = document.getElementById('error')!;
const showError = (msg: string) => { errorBox.hidden = false; errorBox.textContent = msg; };

async function main(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const index = await fighterIndex();
  mountMenu(index, q);
  const mode = q.get('mode') ?? 'local';
  if (mode === 'replay') return startReplay(q, index);
  if (mode !== 'local' && mode !== 'cpu' && mode !== 'watch') throw new Error(`未知模式 "${mode}"：可用 local、cpu、watch、replay`);
  document.body.dataset.mode = mode;
  return startPlay(mode, q, index);
}

main().catch(e => showError((e as Error).message));
```

（`replay-ui.ts` 在 Task 10 实现；本任务先建一个占位文件，只导出一个抛出"回放模式在 Task 10 实现"的 `startReplay`，保证能编译。）

`apps/arena/index.html`：
- 每侧 `.side` 里 `.name` 之后加 `<div class="label"></div>`；
- `body` 里加 `<div id="flash"></div>`、`<div id="menu" hidden></div>`、`<div id="seed"></div>`；
- `#help` 文字末尾加 `· F6 导出回放 · Esc 菜单`。

`apps/arena/src/style.css` 末尾追加：

```css
#hud .label { font-size: 11px; opacity: .7; margin-bottom: 4px; }
#flash { position: fixed; inset: 0; pointer-events: none; background: rgba(255, 40, 40, 0); }
#flash.on { animation: danger .35s ease-out; }
@keyframes danger { 0% { background: rgba(255, 40, 40, .45); } 100% { background: rgba(255, 40, 40, 0); } }
#menu { position: fixed; top: 15%; left: 50%; transform: translateX(-50%); padding: 20px 28px; background: rgba(10, 12, 20, .95); border: 1px solid #456; display: flex; flex-direction: column; gap: 10px; min-width: 420px; }
#menu h2 { margin: 0 0 6px; }
#menu p { font-size: 12px; opacity: .6; margin: 4px 0 0; }
#seed { position: fixed; top: 6px; right: 12px; font-size: 11px; opacity: .5; }
```

- [ ] **Step 5: 类型检查与构建**

Run: `pnpm typecheck && pnpm test && pnpm --filter @arena/app build`
Expected: 全部通过；构建产物里包含 QuickJS 的 `.wasm` 资源文件。

- [ ] **Step 6: 浏览器验收（预览工具）**

1. `preview_start {name: "arena"}`，导航到 `http://127.0.0.1:5190/?mode=cpu&p1=paper-crane&p2=spar-pressure&seed=7`。
   - `read_console_messages {onlyErrors: true}` 为空；
   - 截图：两个角色、HUD 第二行标签（P2 显示 `generic:manifest`）、右上角种子。
2. AI 在动：

```js
const a = window.__arena; const x0 = a.match.w.fighters[1].x;
await new Promise(r => setTimeout(r, 1500));
({ moved: a.match.w.fighters[1].x !== x0, frame: a.match.w.frame })
```

   Expected: `moved: true`。

3. **浏览器与 Node 一致**：导航到 `http://127.0.0.1:5190/?mode=watch&p1=spar-zoner&p2=spar-counter&seed=7`，执行：

```js
const a = window.__arena; a.runFrames(Math.max(0, 620 - a.match.w.frame));
a.record().replay.checkpoints.slice(0, 10)
```

   再在终端运行：

   ```bash
   pnpm fight match fighters/spar-zoner fighters/spar-counter --seed 7 --out runs/c7.json
   node -e "console.log(JSON.stringify(require('./runs/c7.json').replay.checkpoints.slice(0,10)))"
   ```

   Expected: 两边的 10 个检查点逐个相同。

4. **导出的记录格式完整**：在第 3 步的页面执行

```js
const r = window.__arena.record();
({ frames: r.replay.inputs.length, cps: r.replay.checkpoints.length, hash: r.p1.packHash.length, brains: [r.p1.brain, r.p2.brain] })
```

   Expected: `frames ≥ 620`，`cps ≥ 11`，`hash === 64`，`brains` 都是 `generic:manifest`。（复现校验在 Task 10 的回放模式里做。）

5. 指令投闪光：导航到 `?mode=watch&p1=spar-pressure&p2=paper-crane&seed=3`，执行

```js
let n = 0; const el = document.getElementById('flash');
new MutationObserver(() => { if (el.classList.contains('on')) n++; }).observe(el, { attributes: true });
window.__arena.runFrames(3000);
await new Promise(r => setTimeout(r, 0)); // MutationObserver 的回调是异步的
n
```

   Expected: `n > 0`。

6. 菜单：按 Esc，截图看到菜单；选择"人机对战"和别的角色，点击开始，URL 应随之改变。

7. `preview_logs {level: "error"}` 无错误。

- [ ] **Step 7: 提交**

```bash
git add apps/arena pnpm-lock.yaml
git commit -m "feat(app): human-vs-AI and AI-vs-AI modes in the browser, menu, replay export, danger flash; QuickJS excluded from Vite prebundling

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: 应用——回放模式

**Files:**
- Create: `apps/arena/src/replay-ui.ts`（替换占位）
- Modify: `apps/arena/index.html`、`apps/arena/src/style.css`、`apps/arena/README.md`

**Interfaces:**
- Consumes: Task 6 的 `ReplayPlayer`；Task 7 的 `explain`；Task 9 的 `loadFighter`、`fighterIndex`。
- Produces:
  - `startReplay(q: URLSearchParams, index: FighterEntry[]): Promise<void>`
  - 页面钩子 `window.__arena = { player, renderer, load(obj: unknown): Promise<void>, status(): { verified: boolean; mismatch: number | null; packOk: [boolean, boolean] } }`

- [ ] **Step 1: 页面元素**

`apps/arena/index.html` 的 `body` 里加：

```html
  <div id="replay" hidden>
    <div id="replay-drop">把对局记录（.json）拖到这里，或 <input type="file" accept=".json"></div>
    <div id="replay-status"></div>
    <div id="replay-bar">
      <button data-act="prev">⏮</button><button data-act="play">▶</button><button data-act="next">⏭</button>
      <select data-act="speed"><option>0.25</option><option>0.5</option><option selected>1</option><option>2</option></select>
      <input type="range" min="0" value="0" data-act="seek"><span id="replay-frame"></span>
    </div>
    <div id="explain"></div>
    <ol id="timeline"></ol>
  </div>
```

`apps/arena/src/style.css` 末尾追加：

```css
#replay-drop { position: fixed; inset: 30% 25% auto; padding: 40px; border: 2px dashed #678; text-align: center; background: rgba(10, 12, 20, .85); }
#replay-status { position: fixed; top: 64px; left: 50%; transform: translateX(-50%); font-size: 13px; }
#replay-status.bad { color: #f88; }
#replay-bar { position: fixed; bottom: 28px; left: 16px; right: 16px; display: flex; gap: 8px; align-items: center; }
#replay-bar input[type=range] { flex: 1; }
#explain { position: fixed; right: 12px; top: 90px; width: 320px; padding: 10px; background: rgba(0, 0, 0, .6); font-size: 13px; white-space: pre-line; }
#timeline { position: fixed; right: 12px; top: 300px; bottom: 70px; width: 320px; overflow-y: auto; margin: 0; padding: 6px 6px 6px 28px; background: rgba(0, 0, 0, .45); font-size: 12px; }
#timeline li { cursor: pointer; }
#timeline li.cur { color: #fd4; }
```

- [ ] **Step 2: 实现回放模式**

`apps/arena/src/replay-ui.ts`：

```ts
import { Engine, Scene, type AssetContainer } from '@babylonjs/core';
import type { MatchRecord } from '@arena/harness';
import { ArenaRenderer, explain, FixedStep, loadFighterAsset, ReplayPlayer, type TimelineEntry } from '@arena/render';
import type { SimEvent } from '@arena/sim';
import { HudDom } from './hud-dom';
import { loadFighter, type FighterEntry } from './load';

const KINDS: SimEvent['type'][] = ['hit', 'block', 'counter_catch', 'danger', 'throw_tech', 'round_end', 'match_end'];
const $ = (id: string) => document.getElementById(id)!;

function asRecord(raw: unknown): MatchRecord {
  const r = (raw && typeof raw === 'object' && 'record' in raw ? (raw as { record: unknown }).record : raw) as MatchRecord;
  if (!r || typeof r !== 'object' || !r.p1?.id || !r.p2?.id) throw new Error('不是对局记录文件（需要 pnpm fight 或 F6 导出的 .json）');
  if (!r.replay) throw new Error('这场是弃权局，没有回放');
  return r;
}

export async function startReplay(q: URLSearchParams, index: FighterEntry[]): Promise<void> {
  document.body.dataset.mode = 'replay';
  $('replay').hidden = false;
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  addEventListener('resize', () => engine.resize());
  const hud = new HudDom($('hud'), $('banner'));
  let scene: Scene | null = null;
  let player: ReplayPlayer | null = null;
  let renderer: ArenaRenderer | null = null;
  let names: [string, string] = ['P1', 'P2'];
  let packOk: [boolean, boolean] = [true, true];
  let playing = false;
  let speed = 1;
  const clock = new FixedStep();
  const slider = document.querySelector('[data-act="seek"]') as HTMLInputElement;

  const describe = (t: TimelineEntry) => explain(t.event, t.frame, player!.w, names);
  const refreshPanel = () => {
    if (!player) return;
    $('replay-frame').textContent = `帧 ${player.pos} / ${player.length}`;
    slider.value = String(player.pos);
    const last = player.eventsUpTo(player.pos, KINDS).at(-1);
    if (last) {
      const x = describe(last);
      $('explain').textContent = `第 ${x.frame} 帧　${x.title}\n${x.lines.join('\n')}`;
    } else $('explain').textContent = '';
    for (const li of $('timeline').querySelectorAll('li')) li.classList.toggle('cur', Number((li as HTMLElement).dataset.frame) === last?.frame);
  };
  const seek = (n: number) => { if (!player) return; player.seek(n); renderer!.reset(player.w); refreshPanel(); };

  async function load(raw: unknown): Promise<void> {
    const rec = asRecord(raw);
    const entries = [rec.p1.id, rec.p2.id].map(id => {
      const e = index.find(x => x.id === id);
      if (!e) throw new Error(`回放里的角色 "${id}" 不在当前角色列表里`);
      return e;
    });
    const fighters = await Promise.all(entries.map(loadFighter));
    packOk = [fighters[0]!.packHash === rec.p1.packHash, fighters[1]!.packHash === rec.p2.packHash];
    names = [fighters[0]!.name, fighters[1]!.name];
    player = new ReplayPlayer(fighters[0]!.def, fighters[1]!.def, rec.replay!);
    scene?.dispose();
    scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const assets = (await Promise.all(fighters.map(f => loadFighterAsset(scene!, f.glbUrl)))) as [AssetContainer, AssetContainer];
    renderer = new ArenaRenderer(scene, assets, { fx: [fighters[0]!.fx, fighters[1]!.fx] });
    renderer.debug = true;
    renderer.reset(player.w);
    slider.max = String(player.length);
    const warn: string[] = [];
    if (!packOk[0] || !packOk[1]) warn.push(`角色内容哈希不一致（${packOk.map((ok, i) => (ok ? '' : `P${i + 1}`)).filter(Boolean).join('、')}）：角色改过，回放可能不一致`);
    if (player.mismatch !== null) warn.push(`✗ 检查点从第 ${player.mismatch} 个开始不一致`);
    $('replay-status').textContent = warn.length ? warn.join('；') : `✓ 回放校验一致（${rec.replay!.checkpoints.length} 个检查点，${player.length} 帧）　${rec.p1.brain} vs ${rec.p2.brain}　种子 ${rec.seed}`;
    $('replay-status').classList.toggle('bad', warn.length > 0);
    $('replay-drop').hidden = true;
    $('timeline').innerHTML = '';
    for (const t of player.timeline.filter(t => KINDS.includes(t.event.type))) {
      const li = document.createElement('li');
      li.dataset.frame = String(t.frame);
      li.textContent = `${t.frame}　${describe(t).title}`;
      li.addEventListener('click', () => seek(t.frame));
      $('timeline').appendChild(li);
    }
    refreshPanel();
  }

  const readFile = async (f: File) => { try { await load(JSON.parse(await f.text())); } catch (e) { $('replay-status').textContent = (e as Error).message; $('replay-status').classList.add('bad'); } };
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) void readFile(f); });
  ($('replay-drop').querySelector('input') as HTMLInputElement).addEventListener('change', e => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void readFile(f); });

  const jump = (dir: 1 | -1) => {
    if (!player) return;
    const f = dir > 0 ? player.nextEventFrame(player.pos, ['hit', 'block', 'counter_catch']) : player.prevEventFrame(player.pos, ['hit', 'block', 'counter_catch']);
    if (f !== null) seek(f);
  };
  document.querySelector('[data-act="play"]')!.addEventListener('click', () => { playing = !playing; });
  document.querySelector('[data-act="prev"]')!.addEventListener('click', () => jump(-1));
  document.querySelector('[data-act="next"]')!.addEventListener('click', () => jump(1));
  (document.querySelector('[data-act="speed"]') as HTMLSelectElement).addEventListener('change', e => { speed = Number((e.target as HTMLSelectElement).value); });
  slider.addEventListener('input', () => seek(Number(slider.value)));
  addEventListener('keydown', e => {
    if (!player) return;
    const n = e.shiftKey ? 10 : 1;
    if (e.code === 'Space') { e.preventDefault(); playing = !playing; }
    else if (e.code === 'ArrowRight') { e.preventDefault(); playing = false; seek(player.pos + n); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); playing = false; seek(player.pos - n); }
    else if (e.code === 'BracketRight') jump(1);
    else if (e.code === 'BracketLeft') jump(-1);
    else if (e.code === 'F1') { e.preventDefault(); if (renderer) renderer.debug = !renderer.debug; }
  });

  let last = performance.now();
  engine.runRenderLoop(() => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    if (!player || !renderer || !scene) return;
    if (playing) {
      const { steps } = clock.advance(dt * speed);
      for (let i = 0; i < steps; i++) {
        if (!player.stepForward()) { playing = false; break; }
        renderer.onStep(player.w);
      }
      if (steps) refreshPanel();
    } else clock.advance(0);
    (document.querySelector('[data-act="play"]') as HTMLButtonElement).textContent = playing ? '⏸' : '▶';
    renderer.render(player.w, null, 1);
    hud.update(player.hud.model(player.w, names));
    scene.render();
  });

  (window as unknown as { __arena: unknown }).__arena = {
    get player() { return player; }, get renderer() { return renderer; }, load,
    status: () => ({ verified: player?.mismatch === null && packOk[0] && packOk[1], mismatch: player?.mismatch ?? null, packOk }),
  };

  const src = q.get('src');
  if (src) {
    const r = await fetch(src);
    if (!r.ok) throw new Error(`读取回放 ${src} 失败：HTTP ${r.status}`);
    await load(await r.json());
  }
}
```

- [ ] **Step 3: 类型检查**

Run: `pnpm typecheck && pnpm --filter @arena/app build`
Expected: 通过。

- [ ] **Step 4: 浏览器验收**

1. 用 P1b 的批量记录：导航到 `http://127.0.0.1:5190/?mode=replay&src=/@fs/E:/fightinggame/runs/p1b/matches/120.json`（文件不在时，先运行 `pnpm fight match fighters/spar-zoner fighters/spar-counter --seed 7 --out runs/c7.json`，改用 `src=/@fs/E:/fightinggame/runs/c7.json`）。
   - `window.__arena.status()` 应为 `{ verified: true, mismatch: null, packOk: [true, true] }`。
   - 注意：Task 2 之后角色已重建，帧表多了 `parts`，`packHash` 会变。若 `packOk` 为 false，重新运行 Task 9 Step 6 第 3 步的 `pnpm fight match …` 生成新记录再看。这本身也验证了"角色改过要报警"。
2. 拖动和逐帧：

```js
const a = window.__arena; const p = a.player;
p.seek(0); const f = p.nextEventFrame(0, ['hit']);
document.querySelector('[data-act="seek"]').value = f; document.querySelector('[data-act="seek"]').dispatchEvent(new Event('input'));
({ pos: p.pos, explain: document.getElementById('explain').textContent })
```

   Expected: `pos === f`；解说里有"招式第 … 帧（生效段第 … 帧"和"攻击部位："。截图作为证据（判定层开着，能看到攻击圆）。

3. 播放：点击 ▶ 后 1 秒内 `p.pos` 增大；按 Space 暂停后不再增大；按 `→` 前进 1 帧。
4. **浏览器导出的回放能复现**：导航到 `?mode=watch&p1=paper-crane&p2=brass-ram&seed=9`，执行

```js
window.__arena.runFrames(1500);
sessionStorage.setItem('rec', JSON.stringify(window.__arena.record()));
```

   然后导航到 `?mode=replay`，执行

```js
await window.__arena.load(JSON.parse(sessionStorage.getItem('rec'))); window.__arena.status()
```

   Expected: `verified: true`。

5. 篡改检测：`const r = JSON.parse(sessionStorage.getItem('rec')); r.replay.checkpoints[2] = 'deadbeef'; await window.__arena.load(r); window.__arena.status()` → `mismatch: 2`，页面状态条变红。
6. 错误路径：拖入一个不是记录的文件（或执行 `await window.__arena.load({ foo: 1 }).catch(e => e.message)`）→ 中文错误"不是对局记录文件"。
7. `read_console_messages {onlyErrors: true}` 为空。

- [ ] **Step 5: README**

`apps/arena/README.md` 的"运行"部分之后追加：

```markdown
## 模式（URL 参数，或按 Esc 打开菜单）

- `?mode=local`（默认）：本地双人
- `?mode=cpu&p1=paper-crane&p2=spar-pressure`：P1 键盘，P2 由 AI 操控；`p2brain=generic:zoner` 换通用 AI 风格
- `?mode=watch&p1=spar-zoner&p2=spar-counter&seed=7`：AI 对 AI；同一个 `seed` 与 `pnpm fight match … --seed 7` 的对局完全相同
- `?mode=replay`：把 `pnpm fight` 或 F6 导出的 `.json` 拖进页面；开发时也可以 `?mode=replay&src=/@fs/<绝对路径>`

对战中按 F6 导出回放；回放中：Space 播放 / 暂停，←/→ 逐帧（Shift ×10），[ / ] 上一个 / 下一个命中，F1 判定层。右侧面板解说当前帧之前的最近一次命中：来自哪一帧、哪个部位、碰到受击框还是受击延伸、反击 / 连段 / 增益等规则。

## 特效 fx.json

每个招式最多 3 个发射器和 1 条拖尾，挂在骨骼或挂点上；字段说明见 `packages/spec/src/fx.ts`。
```

- [ ] **Step 6: 提交**

```bash
git add apps/arena
git commit -m "feat(app): replay mode with seeking, frame stepping, event timeline, hit explanations and verification banner

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: 五个角色的 `fx.json` 与全量回归

**Files:**
- Create: `fighters/paper-crane/fx.json`、`fighters/brass-ram/fx.json`、`fighters/spar-pressure/fx.json`、`fighters/spar-zoner/fx.json`、`fighters/spar-counter/fx.json`

- [ ] **Step 1: 写特效**

`fighters/paper-crane/fx.json`：

```json
{
  "specVersion": "0.3",
  "moves": {
    "5SP": { "emitters": [{ "bone": "hand_R_tip", "on": "active", "colors": ["#ffffff", "#f0e8d8", "#c8c0b0"], "count": 40, "lifetime": 24, "speed": 900, "size": 50, "shape": "cone" }] },
    "2SP": { "trail": { "bone": "hand_R_tip", "color": "#fff4e0", "width": 90, "length": 12 } },
    "super": {
      "emitters": [{ "bone": "chest", "on": "active", "colors": ["#ffffff", "#ffd0d0", "#c00000"], "count": 150, "lifetime": 40, "speed": 1800, "size": 70, "shape": "sphere" }],
      "trail": { "bone": "hand_R_tip", "color": "#ffe8e8", "width": 140, "length": 16 }
    }
  }
}
```

`fighters/brass-ram/fx.json`：

```json
{
  "specVersion": "0.3",
  "moves": {
    "6SP": { "emitters": [
      { "bone": "chest", "on": "startup", "colors": ["#dddddd", "#999999", "#555555"], "count": 60, "lifetime": 30, "speed": 600, "size": 120, "shape": "sphere" },
      { "bone": "head_tip", "on": "hit", "colors": ["#ffcc66", "#ff6600"], "count": 50, "lifetime": 14, "speed": 2500, "size": 60, "shape": "point" }
    ] },
    "super": { "emitters": [{ "bone": "chest", "on": "active", "colors": ["#ff9933", "#ff3300", "#330000"], "count": 160, "lifetime": 30, "speed": 1500, "size": 100, "shape": "sphere" }] }
  }
}
```

`fighters/spar-pressure/fx.json`：

```json
{
  "specVersion": "0.3",
  "moves": {
    "5SP": { "emitters": [{ "bone": "chest", "on": "active", "colors": ["#ffaa33", "#ff4400", "#441100"], "count": 120, "lifetime": 40, "speed": 1200, "size": 90, "shape": "sphere" }] },
    "2SP": { "emitters": [{ "bone": "chest", "on": "hit", "colors": ["#ffffff", "#ff3333"], "count": 80, "lifetime": 20, "speed": 2000, "size": 80, "shape": "sphere" }] },
    "6SP": { "trail": { "bone": "head_tip", "color": "#ff8822", "width": 120, "length": 14 } }
  }
}
```

`fighters/spar-zoner/fx.json`：

```json
{
  "specVersion": "0.3",
  "moves": {
    "5SP": { "emitters": [{ "bone": "hand_R_tip", "on": "active", "colors": ["#fff2b0", "#ffb030", "#803000"], "count": 60, "lifetime": 26, "speed": 700, "size": 60, "shape": "sphere" }] },
    "6SP": { "emitters": [{ "bone": "pelvis", "on": "startup", "colors": ["#c0a0ff", "#6040c0", "#200040"], "count": 80, "lifetime": 20, "speed": 900, "size": 120, "shape": "sphere" }] },
    "super": { "emitters": [{ "bone": "hand_R_tip", "on": "active", "colors": ["#ffffff", "#ffd060", "#ff6000"], "count": 180, "lifetime": 36, "speed": 1600, "size": 110, "shape": "sphere" }] }
  }
}
```

`fighters/spar-counter/fx.json`：

```json
{
  "specVersion": "0.3",
  "moves": {
    "5SP": {
      "emitters": [{ "bone": "hand_R", "on": "startup", "colors": ["#c8ff90", "#60a030", "#203010"], "count": 40, "lifetime": 18, "speed": 400, "size": 50, "shape": "sphere" }],
      "trail": { "bone": "hand_R_tip", "color": "#b0ff70", "width": 100, "length": 14 }
    },
    "6SP": { "emitters": [{ "bone": "pelvis", "on": "startup", "colors": ["#a0ffa0", "#307030", "#102010"], "count": 80, "lifetime": 20, "speed": 900, "size": 120, "shape": "sphere" }] }
  }
}
```

- [ ] **Step 2: 构建校验与准备**

Run: `pnpm arena:prepare`
Expected: 5 个角色都构建通过；输出里显示带上了 `fx.json`（以及陪练的 `manifest.json`）。任何 `fx.json#…` 错误，按报告修正骨骼名或数值。

- [ ] **Step 3: 浏览器看特效**

导航到 `?mode=watch&p1=spar-zoner&p2=spar-pressure&seed=4`，执行 `window.__arena.runFrames(300)` 后连续截图 3 张（间隔约 0.5 秒），看灯火弹的光点、铁犀蓄力（`5SP`）的火焰和红色增益光环。`read_console_messages {onlyErrors: true}` 为空。

- [ ] **Step 4: 全量回归**

Run: `pnpm test && pnpm typecheck && pnpm test:blender && pnpm --filter @arena/app build`
Expected: 全部通过；`git diff --stat packages/sim/test/__snapshots__` 为空。

- [ ] **Step 5: 提交**

```bash
git add fighters/*/fx.json
git commit -m "feat(fighters): fx.json particles and trails for all five fighters

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: 确认工作区干净**

Run: `git status --short`
Expected: 只剩别的会话写的 `docs/project-memory/` 改动。
