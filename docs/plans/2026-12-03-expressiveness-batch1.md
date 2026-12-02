# 表现力优化第一批 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 所有现有角色在对战台和回放里立刻更好看（火花落在接触点、自定义飞行道具、分档打击反馈、大招演出、轮廓光），新角色更便宜、下限更高（局部覆盖姿势、继承上一键、镜像、逐键缓动，以及一个用这些接口写成的高水平精炼范例，替换纸鹤）。

**Architecture:** 两条互不相干的线。渲染线只改 `packages/render`（`arena-renderer.ts`、`effects.ts`、`fighter-view.ts`、`stage.ts`、`presentation.ts`，新增 `screen-tone.ts`），全部是显示层，不碰模拟、不进哈希。制作线改 `packages/blender-kit/arena_kit/pose.py`（新函数 + `make_action` 的第三项缓动）和 `packages/agent-kit`（`examples` 分节换成新范例 `ember-monk`、动作指引补一节）。不写第三项、不用新函数的旧 `build.py` 构建结果逐字节不变。

**Tech Stack:** TypeScript + Vitest + Babylon.js（`NullEngine` 测试）；Blender 4.5 Python（`unittest`，在 Blender 里跑）。

**Spec:** `docs/specs/2026-12-03-expressiveness-roadmap.md`（§4 二期 A1–A5、B1、B2、B6；§6 用户决定：范例替换纸鹤、≤150 行、覆盖动作指引的做法）

## Global Constraints

- 不改 `packages/sim`、`packages/spec`、平衡参数、通用 AI；不触发新赛季。渲染改动只影响画面：回放检查点、`hashWorld`、`frames.json` 都不变。
- 不引入外部资源（贴图、环境图、音频、字体），不下载任何东西。
- 旧接口不变：`kit.pose_with`、两项关键帧 `(帧, 姿势)` 的行为与现在完全相同（Blender 默认 Bezier）；现有角色（`fighters/*`、已发布作品）重新构建的帧表不变。
- 新范例 `ember-monk` 的 `build.py` ≤ 150 行；`moves.json` 照抄纸鹤（招式数值和生效帧窗口相同，已知合规，预算 ≤ 850）。
- 纸鹤不删：它仍是公共角色、镜像题角色，`fighters/paper-crane` 和 `roster.ts`、`SKILL.md` 里的名单引用都保留，只是不再作为 `examples` 分节的范例。
- Blender：`E:/webgame/tools/blender-4.5.10-windows-x64/blender.exe`（`packages/bake/src/blender.ts` 的 `findBlender()` 同样能找到；设了 `ARENA_BLENDER` 则以它为准）。kit 单测命令：`"<blender>" -b --factory-startup --python-exit-code 1 --python packages/blender-kit/tests/run.py`。
- 在 worktree `E:/fightinggame-expr1`（分支 `feat/expressiveness-batch1`）里做。仓库是 LF：Python 用 `open(p, encoding='utf8', newline='')`，Write/Edit 后若出现 CRLF 用 `sed -i 's/\r$//' <文件>` 改回；每次提交前 `git diff --cached --stat` 确认没有整文件改动、`git ls-files --eol <文件>` 是 `i/lf w/lf`。
- 提交说明末尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。不提交 `docs/project-memory/`、`eval/tasks/private/`。不合并、不推送，除非用户确认。
- 共享主目录 `E:/fightinggame` 不切分支、不在里面改文件。

## Review Focus

1. **回放拖进度 / 重开后残留演出**：大招暗屏、屏幕闪白、镜头推近、角色高亮在 `reset()` 后必须全部归零，不能在无关帧继续生效（Task 3、Task 4 测试）。
2. **飞行道具节点的各种形态**：一方有 `projectile_<槽位>` 节点、另一方没有；节点名带 Blender 后缀（`projectile_5SP.001`）；同一角色多个槽位。没有节点的一方回退发光球，有节点的原型在角色身上隐藏（Task 2 测试）。
3. **没有命中细节的事件**：飞行道具命中、投、旧录像里没有 `detail` 的事件，火花位置与现在相同（Task 1 测试）。
4. **旧 build.py 不受影响**：两项关键帧仍是 Bezier；`pose_with` 仍整根骨骼替换（Task 6、Task 7 测试 + Task 8 跑现有角色的构建集成测试）。
5. **新接口误用要给清楚的中文错误**：第一个关键帧用 `kit.prev`、未知缓动名、骨骼值类型不对（Task 6、Task 7 测试）。

---

## 文件结构

| 文件 | 责任 |
|---|---|
| `packages/render/src/arena-renderer.ts` | `contactPoint` / `sparkAt`（接触点、反击火花）；接线打击分档、大招演出、飞行道具原型 |
| `packages/render/src/effects.ts` | `SparkKind` 加 `counter`；火花按力度缩放尺寸；`ProjectileView` 支持原型克隆 |
| `packages/render/src/fighter-view.ts` | 找出并隐藏 `projectile_*` 原型；`highlight()` 暖色高亮；金属度上限 |
| `packages/render/src/presentation.ts` | `impactTier` / `IMPACT` 分档表、`superStartOf` |
| `packages/render/src/screen-tone.ts`（新） | `ScreenTone`：用曝光做全屏闪白 / 暗屏 |
| `packages/render/src/stage.ts` | 两盏轮廓光 |
| `packages/render/test/renderer.test.ts`、`test/presentation.test.ts`、`test/screen-tone.test.ts`（新）、`test/stage.test.ts`（新） | 渲染测试 |
| `packages/blender-kit/arena_kit/pose.py` | `pose_from`、`prev`、`mirror_pose`；`make_action` 解析继承和缓动 |
| `packages/blender-kit/arena_kit/__init__.py` | 导出新名字 |
| `packages/blender-kit/tests/test_pose.py` | kit 单测 |
| `packages/agent-kit/examples/ember-monk/`（新） | 新范例：`DESIGN.md`、`moves.json`、`build.py`、`fx.json` |
| `packages/agent-kit/src/spec-sections.ts` | `examples` / `fx` 分节改读新范例 |
| `packages/agent-kit/examples/motion-guide.md` | 补"kit 自带的写法"一节 |
| `packages/agent-kit/test/spec-sections.test.ts` | 分节断言 |
| `packages/bake/test/integration/fighters.test.ts` | 新范例的构建集成测试 |

两条线没有共享文件：渲染线 Task 1–5，制作线 Task 6–8。线内按顺序做（Task 3、4 都改 `arena-renderer.ts` 和 `fighter-view.ts`；Task 8 用 Task 6、7 的接口）。

---

### Task 1: A1 火花落在接触点，反击火花单独配色

**Files:**
- Modify: `packages/render/src/arena-renderer.ts`（`sparkAt` 附近，约 23–30 行；`onStep`）
- Modify: `packages/render/src/effects.ts`（`SparkKind`、`Sparks` 构造和 `burst`）
- Test: `packages/render/test/renderer.test.ts`（`describe('sparkAt')`）

**Interfaces:**
- Consumes: `@arena/sim` 已导出的 `moveOf`、`toWorld`、`hurtBox`、`HitDetail`。
- Produces: `export function contactPoint(w: World, e: Extract<SimEvent, { type: 'hit' | 'block' }>): { x: number; y: number } | null`；`SparkKind` 多一个 `'counter'`；`sparkAt` 签名不变。

- [ ] **Step 1: 写失败的测试**（加到 `describe('sparkAt')` 里；文件顶部 import 补 `contactPoint`，以及 `import { hurtBox, moveOf, toWorld } from '@arena/sim';`）

```ts
  it('有命中细节时火花落在攻击圆与受击框的接触点', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    const [a, b] = w.fighters;
    a.x = 900; a.mode = 'attack'; a.move = '5L';
    const m = moveOf(a)!;
    a.mf = m.startup + 1;
    const e = { type: 'hit' as const, attacker: 0 as const, slot: '5L' as const, damage: 30, counter: false, combo: 1,
      detail: { mf: a.mf, circle: 0, via: 'box' as const, projectile: false } };
    const c = toWorld(a, m.hit[0]![0]!);
    const box = hurtBox(b)!;
    const want = { x: Math.min(Math.max(c.x, box.x0), box.x1), y: Math.min(Math.max(c.y, box.y0), box.y1) };
    expect(contactPoint(w, e)).toEqual(want);
    expect(sparkAt(w, e)).toEqual({ kind: 'hit', ...want });
  });

  it('碰到受击延伸圆（via ext）时用攻击圆圆心', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    const a = w.fighters[0];
    a.mode = 'attack'; a.move = '5L';
    const m = moveOf(a)!;
    a.mf = m.startup + 1;
    const c = toWorld(a, m.hit[0]![0]!);
    expect(contactPoint(w, { type: 'block', attacker: 0, slot: '5L', chip: 0, detail: { mf: a.mf, circle: 0, via: 'ext', projectile: false } }))
      .toEqual({ x: c.x, y: c.y });
  });

  it('飞行道具、投、没有细节、圆号越界时回退到防守方身上', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    const a = w.fighters[0];
    a.mode = 'attack'; a.move = '5L'; a.mf = moveOf(a)!.startup + 1;
    const base = { type: 'hit' as const, attacker: 0 as const, slot: '5L' as const, damage: 30, counter: false, combo: 1 };
    expect(contactPoint(w, { ...base, detail: { mf: a.mf, circle: -1, via: 'box', projectile: true } })).toBeNull();
    expect(contactPoint(w, { ...base, detail: { mf: a.mf, circle: 9, via: 'box', projectile: false } })).toBeNull();
    expect(contactPoint(w, { ...base, slot: 'throw' })).toBeNull();
    expect(sparkAt(w, { ...base, detail: { mf: a.mf, circle: -1, via: 'box', projectile: true } })).toEqual({ kind: 'hit', x: 1500, y: 1100 });
    a.move = '5H'; // 招式已经换了：不按旧槽位查圆
    expect(contactPoint(w, { ...base, detail: { mf: a.mf, circle: 0, via: 'box', projectile: false } })).toBeNull();
  });

  it('反击命中用 counter 火花', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    expect(sparkAt(w, { type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: true, combo: 1 })!.kind).toBe('counter');
  });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/render/test/renderer.test.ts -t sparkAt`
Expected: FAIL（`contactPoint` 不存在 / `kind` 是 `hit` 不是 `counter`）。原有的 `命中火花在防守方身上` 用例仍通过。

- [ ] **Step 3: 实现**

`arena-renderer.ts`：import 改为 `import { hurtBox, moveOf, toWorld, type Side, type SimEvent, type World } from '@arena/sim';`，替换 `sparkAt` 并加 `contactPoint`：

```ts
const clampTo = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** 打击接触点（模拟单位）：攻击圆圆心夹进防守方受击框；碰到受击延伸圆时取圆心。没有可用细节返回 null */
export function contactPoint(w: World, e: Extract<SimEvent, { type: 'hit' | 'block' }>): { x: number; y: number } | null {
  const d = e.detail;
  if (!d || d.projectile || d.circle < 0 || e.slot === 'throw') return null;
  const a = w.fighters[e.attacker]!;
  if (a.move !== e.slot) return null;
  const m = moveOf(a);
  const c = m?.hit[d.mf - m.startup - 1]?.[d.circle];
  if (!c) return null;
  const wc = toWorld(a, c);
  const box = d.via === 'box' ? hurtBox(w.fighters[1 - e.attacker]!) : null;
  return box ? { x: clampTo(wc.x, box.x0, box.x1), y: clampTo(wc.y, box.y0, box.y1) } : { x: wc.x, y: wc.y };
}

/** 火花位置：有命中细节时在接触点，否则在防守方身上（当身成立放在当身方身上） */
export function sparkAt(w: World, e: SimEvent): { kind: SparkKind; x: number; y: number } | null {
  if (e.type === 'counter_catch') { const f = w.fighters[e.side]; return { kind: 'catch', x: f.x, y: f.y + SPARK_Y }; }
  if (e.type !== 'hit' && e.type !== 'block') return null;
  const kind: SparkKind = e.type === 'hit' && e.counter ? 'counter' : e.type;
  const p = contactPoint(w, e);
  if (p) return { kind, ...p };
  const d = w.fighters[1 - e.attacker]!;
  return { kind, x: d.x, y: d.y + SPARK_Y };
}
```

`effects.ts`：`export type SparkKind = 'hit' | 'counter' | 'block' | 'catch' | 'teleport' | 'slam';`；构造里在 `make('hit', …)` 后加
`make('counter', new Color4(1, 1, 0.8, 1), new Color4(1, 0.75, 0.1, 1));`；`burst` 改为：

```ts
  burst(kind: SparkKind, x: number, y: number, power = 1): void {
    const ps = this.systems.get(kind);
    if (!ps) return;
    (ps.emitter as Vector3).set(x / 1000, y / 1000, 0.3);
    const base = kind === 'hit' ? 40 : kind === 'counter' ? 60 : kind === 'teleport' ? 60 : kind === 'catch' ? 50 : kind === 'slam' ? 60 : 20;
    ps.manualEmitCount = Math.round(base * power);
    if (kind !== 'slam') { ps.minSize = 0.04 * power; ps.maxSize = 0.14 * power; } // 尺寸也随力度：轻击小、重击大
  }
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run packages/render`
Expected: PASS（全部 render 测试）。

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/arena-renderer.ts packages/render/src/effects.ts packages/render/test/renderer.test.ts
git commit -m "feat(render): 火花落在攻击圆与受击框的接触点，反击火花单独配色、尺寸随力度"
```

---

### Task 2: A2 自定义飞行道具

**Files:**
- Modify: `packages/render/src/fighter-view.ts`（构造函数；新增 `projectileProto`）
- Modify: `packages/render/src/effects.ts`（`ProjectileView`）
- Modify: `packages/render/src/arena-renderer.ts`（`render` 里 `this.projectiles.update(w)` 那一行）
- Test: `packages/render/test/renderer.test.ts`（新 `describe('飞行道具外观')`）

**Interfaces:**
- Consumes: `@arena/bake/testing` 的 `makeRigGlb({ extraNodes: [{ name, parent }] })`（已存在：空节点挂在骨骼上）。
- Produces: `FighterView.projectileProto(slot: string): TransformNode | undefined`；`ProjectileView.update(w: SimWorld, protos?: readonly [ProtoOf, ProtoOf])`，`export type ProtoOf = (slot: string) => TransformNode | undefined`；`ProjectileView.custom: (TransformNode | null)[]`（测试读）。

- [ ] **Step 1: 写失败的测试**

```ts
describe('飞行道具外观', () => {
  async function two(withProto: [boolean, boolean]) {
    engine = new NullEngine({ renderWidth: 1280, renderHeight: 720, textureSize: 512, deterministicLockstep: false, lockstepMaxSteps: 1 });
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const assets = await Promise.all(withProto.map(async p => loadFighterAsset(scene, await makeRigGlb({
      actions: commonActions(4),
      extraNodes: p ? [{ name: 'projectile_5SP.001', parent: 'hand_R' }, { name: 'projectile_2SP', parent: 'chest' }] : [],
    }))));
    const r = new ArenaRenderer(scene, [assets[0]!, assets[1]!], { effects: false });
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    return { r, w };
  }
  const proj = (owner: 0 | 1, slot: '5SP' | '2SP', x: number, vx: number) =>
    ({ owner, slot, x, y: 1000, vx, r: 140, life: 50, hits: 1, cooldown: 0 });

  it('原型节点在角色身上隐藏；按槽位找到（容忍 Blender 的 .001 后缀）', async () => {
    const { r } = await two([true, false]);
    expect(r.views[0].projectileProto('5SP')!.isEnabled(false)).toBe(false);
    expect(r.views[0].projectileProto('2SP')).toBeDefined();
    expect(r.views[0].projectileProto('6SP')).toBeUndefined();
    expect(r.views[1].projectileProto('5SP')).toBeUndefined();
  });

  it('有原型的一方用克隆，没有的一方用发光球；朝向跟速度', async () => {
    const { r, w } = await two([true, false]);
    w.projectiles.push(proj(0, '5SP', 500, 40), proj(1, '5SP', -200, -40));
    r.render(w, null, 0);
    const c0 = r.projectiles.custom[0]!;
    expect(c0.isEnabled()).toBe(true);
    expect(c0.position.x).toBeCloseTo(0.5);
    expect(c0.position.y).toBeCloseTo(1.0);
    expect(r.projectiles.meshes[0]!.isEnabled()).toBe(false);
    expect(r.projectiles.custom[1] ?? null).toBeNull();
    expect(r.projectiles.meshes[1]!.isEnabled()).toBe(true);
    w.projectiles[0]!.vx = -40;
    r.render(w, null, 0);
    expect(r.projectiles.custom[0]!.rotation.y).toBeCloseTo(Math.PI);
  });

  it('飞行道具消失后克隆隐藏；槽位变了换新克隆', async () => {
    const { r, w } = await two([true, true]);
    w.projectiles.push(proj(0, '5SP', 500, 40));
    r.render(w, null, 0);
    const first = r.projectiles.custom[0]!;
    w.projectiles.length = 0;
    r.render(w, null, 0);
    expect(first.isEnabled()).toBe(false);
    w.projectiles.push(proj(0, '2SP', 0, 40));
    r.render(w, null, 0);
    expect(r.projectiles.custom[0]).not.toBe(first);
    expect(first.isDisposed()).toBe(true);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/render/test/renderer.test.ts -t 飞行道具外观`
Expected: FAIL（`projectileProto is not a function`）。

- [ ] **Step 3: 实现**

`fighter-view.ts`：加字段 `private readonly protos = new Map<string, TransformNode>();`；在构造函数收集节点的循环之后加：

```ts
    // 飞行道具原型（规范 §4.4：GLB 里的 projectile_<槽位>）：常态隐藏，由 ProjectileView 克隆
    for (const [name, n] of this.nodes) {
      const m = /^projectile_(.+?)(\.\d+)?$/.exec(name);
      if (!m || this.protos.has(m[1]!)) continue;
      this.protos.set(m[1]!, n);
      n.setEnabled(false);
    }
```

并加方法：

```ts
  /** 飞行道具外观的原型节点（已隐藏）；没有返回 undefined */
  projectileProto(slot: string): TransformNode | undefined { return this.protos.get(slot); }
```

`effects.ts`：`import { …, TransformNode, … } from '@babylonjs/core'`（值导入，不是 type），然后：

```ts
export type ProtoOf = (slot: string) => TransformNode | undefined;

/** 飞行道具：有 GLB 原型的用原型克隆，否则用按需扩容的发光球 */
export class ProjectileView {
  readonly meshes: Mesh[] = [];
  readonly custom: (TransformNode | null)[] = [];
  private readonly keys: string[] = [];
  private readonly mats: StandardMaterial[];
  …构造不变…

  update(w: SimWorld, protos?: readonly [ProtoOf, ProtoOf]): void {
    while (this.meshes.length < w.projectiles.length) {
      this.meshes.push(MeshBuilder.CreateSphere(`proj${this.meshes.length}`, { diameter: 1, segments: 12 }, this.scene));
    }
    const n = Math.max(this.meshes.length, this.custom.length);
    for (let i = 0; i < n; i++) {
      const p = w.projectiles[i];
      const proto = p ? protos?.[p.owner]?.(p.slot) : undefined;
      // 道具消失时保留克隆（只隐藏），换成别的外观时才销毁重建
      const key = !p ? (this.keys[i] ?? '') : proto ? `${p.owner}:${p.slot}` : '';
      if (this.keys[i] !== key) {
        this.custom[i]?.dispose();
        this.custom[i] = proto ? this.cloneOf(proto, i) : null;
        this.keys[i] = key;
      }
      const c = this.custom[i] ?? null;
      c?.setEnabled(!!p);
      this.meshes[i]?.setEnabled(!!p && !c);
      if (!p) continue;
      if (c) {
        c.position.set(p.x / 1000, p.y / 1000, 0);
        c.rotation.set(0, p.vx < 0 ? Math.PI : 0, -p.life * 0.15); // 朝飞行方向，顺带自转
        continue;
      }
      const m = this.meshes[i]!;
      m.position.set(p.x / 1000, p.y / 1000, 0);
      m.scaling.setAll((p.r * 2) / 1000);
      m.material = this.mats[p.owner]!;
    }
  }

  /** 克隆原型：脱离骨骼，保留原型在世界里的缩放 */
  private cloneOf(proto: TransformNode, i: number): TransformNode {
    proto.computeWorldMatrix(true);
    const scale = proto.absoluteScaling.clone();
    const c = proto.clone(`projSkin${i}`, null)!;
    c.rotationQuaternion = null;
    c.scaling.copyFrom(scale);
    c.setEnabled(true);
    return c;
  }
}
```

`arena-renderer.ts` 的 `render` 里：`this.projectiles.update(w, [s => this.views[0].projectileProto(s), s => this.views[1].projectileProto(s)]);`

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run packages/render`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/fighter-view.ts packages/render/src/effects.ts packages/render/src/arena-renderer.ts packages/render/test/renderer.test.ts
git commit -m "feat(render): 飞行道具用角色 GLB 里的 projectile_<槽位> 外观，原型常态隐藏，缺失回退发光球"
```

---

### Task 3: A3 分档打击反馈（渲染层）

**Files:**
- Create: `packages/render/src/screen-tone.ts`
- Modify: `packages/render/src/presentation.ts`（加 `impactTier`、`IMPACT`）
- Modify: `packages/render/src/arena-renderer.ts`（构造、`onStep`、`render`、`reset`）
- Test: `packages/render/test/screen-tone.test.ts`（新）、`packages/render/test/presentation.test.ts`、`packages/render/test/renderer.test.ts`

**Interfaces:**
- Produces: `export type ImpactTier = 'light' | 'heavy' | 'counter' | 'super'`；`export function impactTier(e: Extract<SimEvent, { type: 'hit' }>): ImpactTier`；`export const IMPACT: Record<ImpactTier, { flash: number; screen: number; screenFrames: number }>`；`export class ScreenTone { constructor(ipc: ImageProcessingConfiguration); flash(frames: number, amount: number): void; dim(frames: number, amount: number): void; tick(): void; reset(): void; get exposure(): number }`；`ArenaRenderer.tone: ScreenTone`（只读字段，测试读）。

- [ ] **Step 1: 写失败的测试**

`packages/render/test/screen-tone.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { ImageProcessingConfiguration } from '@babylonjs/core';
import { ScreenTone } from '../src/screen-tone';

describe('ScreenTone', () => {
  it('闪白：曝光先升高，按帧线性回落到 1', () => {
    const ipc = new ImageProcessingConfiguration();
    const t = new ScreenTone(ipc);
    t.flash(4, 0.4);
    expect(ipc.exposure).toBeCloseTo(1.4);
    t.tick(); expect(ipc.exposure).toBeCloseTo(1.3);
    t.tick(); t.tick(); t.tick();
    expect(ipc.exposure).toBeCloseTo(1);
    t.tick();
    expect(ipc.exposure).toBeCloseTo(1);
  });

  it('暗屏保持到结束；与闪白叠加；弱的不覆盖强的', () => {
    const ipc = new ImageProcessingConfiguration();
    const t = new ScreenTone(ipc);
    t.dim(3, 0.5);
    expect(ipc.exposure).toBeCloseTo(0.5);
    t.flash(2, 0.2);
    expect(ipc.exposure).toBeCloseTo(0.7);
    t.flash(2, 0.1); // 更弱：忽略
    expect(ipc.exposure).toBeCloseTo(0.7);
    t.tick(); t.tick(); t.tick();
    expect(ipc.exposure).toBeCloseTo(1);
  });

  it('reset 立刻归零', () => {
    const ipc = new ImageProcessingConfiguration();
    const t = new ScreenTone(ipc);
    t.dim(30, 0.5); t.flash(8, 0.6);
    t.reset();
    expect(ipc.exposure).toBe(1);
    expect(t.exposure).toBe(1);
  });
});
```

`presentation.test.ts` 加：

```ts
describe('impactTier', () => {
  const hit = (o: Partial<{ slot: string; damage: number; counter: boolean }>) =>
    ({ type: 'hit' as const, attacker: 0 as const, slot: (o.slot ?? '5L') as '5L', damage: o.damage ?? 30, counter: o.counter ?? false, combo: 1 });
  it('大招 > 反击 > 重击（伤害 ≥ 80）> 轻击', () => {
    expect(impactTier(hit({ slot: 'super', counter: true }))).toBe('super');
    expect(impactTier(hit({ counter: true, damage: 120 }))).toBe('counter');
    expect(impactTier(hit({ damage: 80 }))).toBe('heavy');
    expect(impactTier(hit({ damage: 79 }))).toBe('light');
  });
  it('档位越高闪得越久', () => {
    expect(IMPACT.light.flash).toBeLessThan(IMPACT.heavy.flash);
    expect(IMPACT.heavy.flash).toBeLessThan(IMPACT.counter.flash);
    expect(IMPACT.light.screen).toBe(0);
  });
});
```

（import 补 `impactTier, IMPACT`。）

`renderer.test.ts` 加：

```ts
describe('分档打击反馈', () => {
  const overlayOn = (r: ArenaRenderer, side: 0 | 1) => r.views[side].root.getChildMeshes().some(m => m.renderOverlay);
  it('轻击只闪受击方 2 帧，不闪屏', async () => {
    const { r, w } = await setup();
    w.events.push({ type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: false, combo: 1 });
    r.onStep(w); r.render(w, null, 0);
    expect(overlayOn(r, 1)).toBe(true);
    expect(r.tone.exposure).toBe(1);
    r.render(w, null, 0);
    expect(overlayOn(r, 1)).toBe(false);
  });
  it('反击闪屏，几帧后回到 1；reset 清掉', async () => {
    const { r, w } = await setup();
    w.events.push({ type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: true, combo: 1 });
    r.onStep(w); r.render(w, null, 0);
    expect(r.tone.exposure).toBeGreaterThan(1);
    expect(overlayOn(r, 1)).toBe(true);
    r.reset(w);
    expect(r.tone.exposure).toBe(1);
    expect(overlayOn(r, 1)).toBe(false);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/render`
Expected: FAIL（`screen-tone` 模块不存在、`impactTier` 未导出、`r.tone` undefined）。

- [ ] **Step 3: 实现**

`packages/render/src/screen-tone.ts`：

```ts
import type { ImageProcessingConfiguration } from '@babylonjs/core';

/** 全屏色调：用曝光做闪白（线性回落）和暗屏（保持到结束）。只影响画面 */
export class ScreenTone {
  private flashLeft = 0;
  private flashFrames = 1;
  private flashAmt = 0;
  private dimLeft = 0;
  private dimAmt = 0;

  constructor(private readonly ipc: ImageProcessingConfiguration) { this.apply(); }

  get exposure(): number {
    const f = this.flashLeft > 0 ? this.flashAmt * (this.flashLeft / this.flashFrames) : 0;
    const d = this.dimLeft > 0 ? this.dimAmt : 0;
    return 1 + f - d;
  }

  flash(frames: number, amount: number): void {
    const now = this.flashLeft > 0 ? this.flashAmt * (this.flashLeft / this.flashFrames) : 0;
    if (amount <= now) return;
    this.flashLeft = this.flashFrames = Math.max(1, frames);
    this.flashAmt = amount;
    this.apply();
  }

  dim(frames: number, amount: number): void {
    const active = this.dimLeft > 0;
    this.dimLeft = Math.max(this.dimLeft, frames);
    this.dimAmt = active ? Math.max(this.dimAmt, amount) : amount;
    this.apply();
  }

  tick(): void {
    if (this.flashLeft > 0) this.flashLeft--;
    if (this.dimLeft > 0) this.dimLeft--;
    this.apply();
  }

  reset(): void { this.flashLeft = 0; this.dimLeft = 0; this.flashAmt = 0; this.dimAmt = 0; this.apply(); }

  private apply(): void { this.ipc.exposure = this.exposure; }
}
```

`presentation.ts` 末尾加：

```ts
export type ImpactTier = 'light' | 'heavy' | 'counter' | 'super';

/** 打击分档（只用于画面）：大招 > 反击 > 重击（伤害 ≥ 80）> 轻击 */
export function impactTier(e: Extract<SimEvent, { type: 'hit' }>): ImpactTier {
  if (e.slot === 'super') return 'super';
  if (e.counter) return 'counter';
  return e.damage >= 80 ? 'heavy' : 'light';
}

/** flash：受击方闪白帧数；screen / screenFrames：全屏闪白的曝光增量和帧数 */
export const IMPACT: Record<ImpactTier, { flash: number; screen: number; screenFrames: number }> = {
  light: { flash: 2, screen: 0, screenFrames: 0 },
  heavy: { flash: 3, screen: 0.2, screenFrames: 4 },
  counter: { flash: 4, screen: 0.35, screenFrames: 5 },
  super: { flash: 5, screen: 0.6, screenFrames: 8 },
};
```

`arena-renderer.ts`：import `ScreenTone` 和 `impactTier, IMPACT`；加字段 `readonly tone: ScreenTone;`，构造里 `this.tone = new ScreenTone(scene.imageProcessingConfiguration);`；`onStep` 里把

```ts
      if (e.type === 'hit') { this.shakePower = Math.max(this.shakePower, power); this.views[1 - e.attacker]!.flash(3); }
```

换成

```ts
      if (e.type === 'hit') {
        const t = IMPACT[impactTier(e)];
        this.shakePower = Math.max(this.shakePower, power);
        this.views[1 - e.attacker]!.flash(t.flash);
        if (t.screen > 0) this.tone.flash(t.screenFrames, t.screen);
      }
```

`render` 里 `this.views.forEach(v => v.tickFlash());` 之后加 `this.tone.tick();`；`reset` 里加 `this.tone.reset();`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run packages/render`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/screen-tone.ts packages/render/src/presentation.ts packages/render/src/arena-renderer.ts packages/render/test/screen-tone.test.ts packages/render/test/presentation.test.ts packages/render/test/renderer.test.ts
git commit -m "feat(render): 打击分档（轻 / 重 / 反击 / 大招）的受击闪白和全屏闪白，只在画面层"
```

---

### Task 4: A4 大招演出

**Files:**
- Modify: `packages/render/src/presentation.ts`（加 `superStartOf`）
- Modify: `packages/render/src/fighter-view.ts`（`highlight`，`applyFlash` / `tickFlash` / `clearFlash`）
- Modify: `packages/render/src/arena-renderer.ts`（`onStep`、`render` 的取景、`reset`）
- Test: `packages/render/test/presentation.test.ts`、`packages/render/test/renderer.test.ts`

**Interfaces:**
- Consumes: Task 3 的 `ScreenTone.dim`、`ArenaRenderer.tone`。
- Produces: `export function superStartOf(w: World, side: Side): number | null`（大招第 1 帧返回演出帧数 `min(startup, 30)`，否则 null）；`FighterView.highlight(frames: number): void`；`export const SUPER_DIM = 0.45`、`export const SUPER_ZOOM = 0.82`（presentation.ts）。

- [ ] **Step 1: 写失败的测试**

`presentation.test.ts`：

```ts
describe('superStartOf', () => {
  it('只在大招第 1 帧、非顿帧时触发，帧数取前摇（最多 30）', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    const a = w.fighters[0];
    a.mode = 'attack'; a.move = 'super'; a.mf = 1;
    const startup = moveOf(a)!.startup;
    expect(superStartOf(w, 0)).toBe(Math.min(startup, 30));
    expect(superStartOf(w, 1)).toBeNull();
    a.mf = 2; expect(superStartOf(w, 0)).toBeNull();
    a.mf = 1; w.hitstop = 3; expect(superStartOf(w, 0)).toBeNull();
    w.hitstop = 0; a.move = '5L'; expect(superStartOf(w, 0)).toBeNull();
  });
});
```

（import 补 `superStartOf`，以及 `createWorld, moveOf`、`makeTestFighter`，若文件里还没有。）

`renderer.test.ts`：

```ts
describe('大招演出', () => {
  const startSuper = (w: ReturnType<typeof createWorld>) => {
    const a = w.fighters[0]; a.mode = 'attack'; a.move = 'super'; a.mf = 1;
  };
  it('起手：暗屏、发动方高亮、镜头推近并偏向发动方', async () => {
    const { r, w } = await setup();
    r.reset(w);
    r.render(w, null, 0);
    const dist0 = r.camera.position.z;
    const x0 = r.camera.position.x;
    startSuper(w);
    r.onStep(w);
    for (let i = 0; i < 3; i++) r.render(w, null, 0); // 测试招式的大招前摇 > 3，演出还没结束
    expect(r.tone.exposure).toBeLessThan(1);
    expect(r.views[0].root.getChildMeshes().some(m => m.renderOverlay)).toBe(true);
    expect(r.views[1].root.getChildMeshes().some(m => m.renderOverlay)).toBe(false);
    expect(r.camera.position.z).toBeLessThan(dist0);
    expect(r.camera.position.x).toBeLessThan(x0); // P1 在左边
  });
  it('演出结束或 reset 后全部恢复', async () => {
    const { r, w } = await setup();
    startSuper(w);
    r.onStep(w);
    r.render(w, null, 0);
    r.reset(w);
    expect(r.tone.exposure).toBe(1);
    expect(r.views[0].root.getChildMeshes().some(m => m.renderOverlay)).toBe(false);
    w.fighters[0].mf = 2;
    r.onStep(w);
    for (let i = 0; i < 40; i++) r.render(w, null, 0);
    expect(r.tone.exposure).toBe(1);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/render`
Expected: FAIL（`superStartOf` 未导出、曝光仍为 1）。

- [ ] **Step 3: 实现**

`presentation.ts`（import 里补 `moveOf`、`Side`，若没有）：

```ts
export const SUPER_DIM = 0.45;
export const SUPER_ZOOM = 0.82;

/** 大招起手（第 1 帧、非顿帧）返回演出帧数，否则 null */
export function superStartOf(w: World, side: Side): number | null {
  const f = w.fighters[side]!;
  if (w.hitstop !== 0 || f.mode !== 'attack' || f.move !== 'super' || f.mf !== 1) return null;
  return Math.min(moveOf(f)!.startup, 30);
}
```

（实现前先用 `startMove` + `step` 确认大招第一帧的 `mf` 确实是 1；若是 0，改条件和测试为 0，并在账本记 Ruling。）

`fighter-view.ts`：加 `private glowLeft = 0;`，方法改为：

```ts
  /** 大招高亮：暖色覆盖层，frames 个渲染帧后消失（受击闪白优先） */
  highlight(frames: number): void { this.glowLeft = Math.max(this.glowLeft, frames); this.applyFlash(); }
  clearFlash(): void { this.flashLeft = 0; this.glowLeft = 0; this.applyFlash(); }
  tickFlash(): void {
    if (this.flashLeft > 0 || this.glowLeft > 0) {
      if (this.flashLeft > 0) this.flashLeft--;
      if (this.glowLeft > 0) this.glowLeft--;
      this.applyFlash();
    }
  }
  private applyFlash(): void {
    const white = this.flashLeft > 0;
    for (const m of this.root.getChildMeshes()) {
      m.renderOverlay = white || this.glowLeft > 0;
      if (white) { m.overlayColor.set(1, 1, 1); m.overlayAlpha = Math.min(0.6, this.flashLeft / 4); }
      else { m.overlayColor.set(1, 0.72, 0.3); m.overlayAlpha = 0.3; }
    }
  }
```

`arena-renderer.ts`：加字段 `private superCam: { side: Side; left: number } | null = null;`；`onStep` 的"瞬移"循环里加：

```ts
      const sf = superStartOf(w, side);
      if (sf) {
        this.tone.dim(sf, SUPER_DIM);
        this.views[side]!.highlight(sf);
        this.superCam = { side, left: sf };
      }
```

`render` 里算 `want` 之后、`this.cam.x += …` 之前：

```ts
    let goal = want;
    if (this.superCam && this.superCam.left > 0) {
      const sx = pos[this.superCam.side]![0] / 1000;
      goal = { x: want.x + (sx - want.x) * 0.35, dist: want.dist * SUPER_ZOOM };
      this.superCam.left--;
    } else this.superCam = null;
```

并把后面两行的 `want` 换成 `goal`。`reset` 里加 `this.superCam = null;`（`clearFlash` 已清高亮，`tone.reset()` 已在 Task 3 加）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run packages/render`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/render/src/presentation.ts packages/render/src/fighter-view.ts packages/render/src/arena-renderer.ts packages/render/test/presentation.test.ts packages/render/test/renderer.test.ts
git commit -m "feat(render): 大招起手暗屏、发动方暖色高亮、镜头推近，拖进度时清掉"
```

---

### Task 5: A5 轮廓光与金属度上限

**Files:**
- Modify: `packages/render/src/stage.ts`
- Modify: `packages/render/src/fighter-view.ts`（构造函数末尾）
- Test: `packages/render/test/stage.test.ts`（新）、`packages/render/test/fighter-view.test.ts`

**Interfaces:**
- Produces: 场景里两盏名为 `rimL`、`rimR` 的 `DirectionalLight`；`export const METAL_CAP = 0.75`（fighter-view.ts）。

- [ ] **Step 1: 写失败的测试**

`packages/render/test/stage.test.ts`：

```ts
import { afterEach, describe, it, expect } from 'vitest';
import { DirectionalLight, NullEngine, Scene } from '@babylonjs/core';
import { createStage } from '../src/stage';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; });

describe('createStage 打光', () => {
  it('两盏轮廓光从角色背后、左右两侧照向镜头，不投影', () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    const { shadow } = createStage(scene, { shadows: true });
    const l = scene.getLightByName('rimL') as DirectionalLight;
    const r = scene.getLightByName('rimR') as DirectionalLight;
    for (const light of [l, r]) {
      expect(light).toBeInstanceOf(DirectionalLight);
      expect(light.direction.z).toBeGreaterThan(0); // 镜头在 +z：光从背后（-z）照过来
      expect(light.intensity).toBeGreaterThan(0);
      expect(light.intensity).toBeLessThan(1);
      expect(shadow!.getLight()).not.toBe(light);
    }
    expect(l.direction.x).toBeGreaterThan(0);
    expect(r.direction.x).toBeLessThan(0);
  });
});
```

`fighter-view.test.ts` 末尾加一个独立的 describe（`makeRigGlb` 夹具的材质没写金属度，glTF 默认 `metallicFactor = 1`）：

```ts
import { NullEngine, PBRMaterial, Scene } from '@babylonjs/core';
import { makeRigGlb } from '@arena/bake/testing';
import { FighterView, loadFighterAsset, METAL_CAP } from '../src/fighter-view';

describe('金属度上限', () => {
  it('金属度高于上限的材质压到 METAL_CAP，避免没有环境图时发黑', async () => {
    const engine = new NullEngine();
    try {
      const scene = new Scene(engine);
      const view = new FighterView(scene, await loadFighterAsset(scene, await makeRigGlb()), 'p1_');
      const mats = view.root.getChildMeshes().map(m => m.material).filter((m): m is PBRMaterial => m instanceof PBRMaterial);
      expect(mats.length).toBeGreaterThan(0);
      for (const m of mats) expect(m.metallic ?? 1).toBeLessThanOrEqual(METAL_CAP);
    } finally { engine.dispose(); }
  });
});
```

（import 与文件里已有的合并，不要重复导入。）

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/render/test/stage.test.ts packages/render/test/fighter-view.test.ts`
Expected: FAIL（`rimL` 为 null；`METAL_CAP` 未导出）。

- [ ] **Step 3: 实现**

`stage.ts` 在 `sun` 之后加：

```ts
  // 轮廓光：从角色背后左右两侧照向镜头，勾出剪影边缘；不投影
  const rim = (name: string, x: number, c: Color3) => {
    const l = new DirectionalLight(name, new Vector3(x, -0.35, 1), scene);
    l.intensity = 0.45;
    l.diffuse = c;
    l.specular = c;
  };
  rim('rimL', 0.7, new Color3(0.65, 0.8, 1));
  rim('rimR', -0.7, new Color3(1, 0.82, 0.62));
```

`fighter-view.ts`：

```ts
/** 没有环境图时纯金属只剩高光、整体发黑；压到这个上限保留一部分漫反射 */
export const METAL_CAP = 0.75;
```

构造函数末尾：

```ts
    for (const m of this.root.getChildMeshes()) {
      const mat = m.material;
      if (mat instanceof PBRMaterial && (mat.metallic ?? 1) > METAL_CAP) mat.metallic = METAL_CAP;
    }
```

（import `PBRMaterial` from `@babylonjs/core`。材质被 P1 / P2 共享时重复压一次无害。）

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run packages/render`
Expected: PASS。

- [ ] **Step 5: 浏览器里看一眼（渲染线收尾）**

在 worktree 起 dev server（`pnpm --filter @arena/app dev -- --port 5199`，后台运行；若 `apps/arena/public/fighters`、`campaigns` 在 worktree 里不存在，临时 `ln -s` 主目录的这两个目录，看完删掉链接，不提交），打开 `http://localhost:5199/?mode=duel`，选纸鹤 vs 一个带 `projectile_5SP` 的 grok 作品（如 p2-first 的 lure-fox），跑一场，看：火花在拳脚接触处、飞行道具是作者的模型、反击 / 大招有闪屏、大招暗屏推近、角色边缘有冷暖轮廓光、金属不发黑。截图存 `.superpowers/` 工作区（不提交），在账本里记一句观感；发现观感问题（比如暗屏太暗）调 `IMPACT` / `SUPER_DIM` / 光强数值并重跑测试，记 Ruling。

- [ ] **Step 6: 提交**

```bash
git add packages/render/src/stage.ts packages/render/src/fighter-view.ts packages/render/test/stage.test.ts packages/render/test/fighter-view.test.ts
git commit -m "feat(render): 冷暖双侧轮廓光；金属度上限 0.75，无环境图时金属不发黑"
```

---

### Task 6: B1 局部覆盖、继承上一键、镜像

**Files:**
- Modify: `packages/blender-kit/arena_kit/pose.py`
- Modify: `packages/blender-kit/arena_kit/__init__.py`
- Test: `packages/blender-kit/tests/test_pose.py`

**Interfaces:**
- Produces（`kit.` 下）：
  - `pose_from(base, **bones) -> dict`：返回新姿势，`base` 不变。每根骨骼的值：`dict` 只覆盖写到的键（其余沿用 base 的这根骨骼）；数字是 `pitch` 的简写；`None` 表示这根骨骼回到静止姿态（从结果里删掉）；其他类型抛 `ValueError`。
  - `prev(**bones)`：只能用在 `make_action` 的关键帧里代替整套姿势，意思是"上一个关键帧的姿势 + 这些改动"（规则同 `pose_from`）。
  - `mirror_pose(p) -> dict`：左右镜像：骨骼名里的 `_L` / `_R`（后面是结尾或 `_`）互换，`yaw`、`roll` 取反，`pelvis` 的 `loc` 的 y 取反，`pitch` 不变。
  - `make_action` 关键帧可以是 `(帧, kit.prev(...))`；第一个关键帧（按帧号排序后）不能是 `prev`。

- [ ] **Step 1: 写失败的测试**（`test_pose.py` 末尾）

```python
class ComposeTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def test_pose_from_merges_inside_a_bone(self):
        base = {'upperArm_R': {'pitch': 40, 'yaw': -10}, 'spine': {'pitch': 5}}
        out = kit.pose_from(base, upperArm_R={'pitch': 90}, foreArm_R=30, spine=None)
        self.assertEqual(out, {'upperArm_R': {'pitch': 90, 'yaw': -10}, 'foreArm_R': {'pitch': 30.0}})
        self.assertEqual(base, {'upperArm_R': {'pitch': 40, 'yaw': -10}, 'spine': {'pitch': 5}})

    def test_pose_from_rejects_bad_values(self):
        with self.assertRaises(ValueError):
            kit.pose_from({}, upperArm_R='90')
        with self.assertRaises(ValueError):
            kit.pose_from({}, upperArm_R=True)

    def test_pose_with_still_replaces_whole_bone(self):
        out = kit.pose_with({'upperArm_R': {'pitch': 40, 'yaw': -10}}, upperArm_R={'pitch': 90})
        self.assertEqual(out, {'upperArm_R': {'pitch': 90}})

    def test_mirror_swaps_sides_and_negates_yaw_roll(self):
        p = {'upperArm_R': {'pitch': 90, 'yaw': 20, 'roll': 5}, 'spine': {'yaw': 10},
             'pelvis': {'loc': (0.1, 0.05, -0.1)}, 'hand_L_tip': {'pitch': 1}}
        self.assertEqual(kit.mirror_pose(p), {
            'upperArm_L': {'pitch': 90, 'yaw': -20, 'roll': -5}, 'spine': {'yaw': -10},
            'pelvis': {'loc': (0.1, -0.05, -0.1)}, 'hand_R_tip': {'pitch': 1}})

    def test_mirror_is_geometric(self):
        p = {'upperArm_R': {'pitch': 60, 'yaw': 25}, 'foreArm_R': {'pitch': 40}}
        kit.apply_pose(self.obj, p)
        bpy.context.view_layer.update()
        r = self.obj.pose.bones['hand_R_tip'].head.copy()
        kit.apply_pose(self.obj, kit.mirror_pose(p))
        bpy.context.view_layer.update()
        l = self.obj.pose.bones['hand_L_tip'].head
        self.assertAlmostEqual(l.x, r.x, places=4)
        self.assertAlmostEqual(l.y, -r.y, places=4)
        self.assertAlmostEqual(l.z, r.z, places=4)

    def _quat_at(self, action, bone, frame):
        dp = 'pose.bones["%s"].rotation_quaternion' % bone
        fcs = sorted((fc for fc in action.fcurves if fc.data_path == dp), key=lambda fc: fc.array_index)
        return [fc.evaluate(frame) for fc in fcs]

    def test_prev_inherits_previous_key(self):
        act = kit.make_action('p1', 20, [
            (1, {'upperArm_R': {'pitch': 90}}),
            (10, kit.prev(foreArm_R=45)),
            (20, kit.prev(upperArm_R=None)),
        ])
        bone = self.obj.data.bones['upperArm_R']
        want90 = list(kit.local_rotation(bone, 90))
        rest = list(kit.local_rotation(bone, 0))
        for a, b in zip(self._quat_at(act, 'upperArm_R', 10), want90):
            self.assertAlmostEqual(a, b, places=4)
        for a, b in zip(self._quat_at(act, 'upperArm_R', 20), rest):
            self.assertAlmostEqual(a, b, places=4)
        fore45 = list(kit.local_rotation(self.obj.data.bones['foreArm_R'], 45))
        for a, b in zip(self._quat_at(act, 'foreArm_R', 20), fore45):
            self.assertAlmostEqual(a, b, places=4)

    def test_prev_cannot_be_first_key(self):
        with self.assertRaises(ValueError):
            kit.make_action('p2', 10, [(5, {}), (1, kit.prev(head=10))])
```

（`action.fcurves` 在 Blender 4.5 仍可用；若报 `AttributeError`，用 Task 7 的 `_fcurves(act)` 辅助函数，并记 Ruling。）

- [ ] **Step 2: 跑测试确认失败**

Run: `"E:/webgame/tools/blender-4.5.10-windows-x64/blender.exe" -b --factory-startup --python-exit-code 1 --python packages/blender-kit/tests/run.py 2>&1 | tail -30`
Expected: FAIL / ERROR（`module 'arena_kit' has no attribute 'pose_from'`）；原有用例全部 ok。

- [ ] **Step 3: 实现**（`pose.py`，放在 `apply_pose` 之前；文件顶部加 `import re`）

```python
def _bone_value(name, v):
    if v is None or isinstance(v, dict):
        return v
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return {'pitch': float(v)}
    raise ValueError('骨骼 %s 的值要是 dict、数字（pitch）或 None（回到静止），收到 %r' % (name, v))


def pose_from(base, **bones):
    """在 base 上局部改动，返回新姿势（base 不变）。每根骨骼：dict 只覆盖写到的键，其余沿用 base；
    数字是 pitch 的简写；None 表示这根骨骼回到静止姿态。例：kit.pose_from(STANCE, upperArm_R=90, foreArm_R={'roll': 20})"""
    out = {k: dict(v) for k, v in base.items()}
    for name, v in bones.items():
        v = _bone_value(name, v)
        if v is None:
            out.pop(name, None)
        else:
            out.setdefault(name, {}).update(v)
    return out


class _Prev(dict):
    """make_action 里的"沿用上一键"标记。"""


def prev(**bones):
    """只用在 make_action 的关键帧里，代替整套姿势：沿用上一个关键帧的姿势，只改写到的骨骼（规则同 pose_from）。
    例：(14, kit.prev(chest={'yaw': 12}))"""
    for name, v in bones.items():
        _bone_value(name, v)
    return _Prev(bones)


_SIDE = re.compile(r'_(L|R)(?=_|$)')


def mirror_pose(p):
    """左右镜像：骨骼名的 _L / _R 互换，yaw、roll 取反，骨盆 loc 的 y 取反，pitch 不变。"""
    out = {}
    for name, spec in p.items():
        m = {}
        for k, v in spec.items():
            if k in ('yaw', 'roll'):
                m[k] = -v
            elif k == 'loc':
                m[k] = (v[0], -v[1], v[2])
            else:
                m[k] = v
        out[_SIDE.sub(lambda g: '_' + ('R' if g.group(1) == 'L' else 'L'), name)] = m
    return out
```

`make_action` 里，把 `for frame, pose in sorted(keys, key=lambda k: k[0]):` 这段改为先解析再写键（Task 7 会在同一循环里加缓动，这里先只处理两项）：

```python
    resolved, last = [], None
    for frame, pose in sorted(keys, key=lambda k: k[0]):
        if isinstance(pose, _Prev):
            if last is None:
                raise ValueError('第一个关键帧（第 %d 帧）不能用 kit.prev：前面没有姿势可以沿用' % frame)
            pose = pose_from(last, **pose)
        resolved.append((frame, pose))
        last = pose
    for frame, pose in resolved:
        apply_pose(obj, pose)
        for pb in obj.pose.bones:
            pb.keyframe_insert('rotation_quaternion', frame=frame, group=pb.name)
            pb.keyframe_insert('location', frame=frame, group=pb.name)
```

`__init__.py`：`from .pose import local_rotation, apply_pose, make_action, pose_from, prev, mirror_pose`

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Step 2。
Expected: 全部 `ok`，退出码 0。再跑 `pnpm vitest run packages/agent-kit/test/spec-sections.test.ts`（`kit` 分节会自动收进新函数的说明），Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/blender-kit/arena_kit/pose.py packages/blender-kit/arena_kit/__init__.py packages/blender-kit/tests/test_pose.py
git commit -m "feat(kit): pose_from 局部覆盖、prev 沿用上一键、mirror_pose 左右镜像"
```

---

### Task 7: B2 逐键缓动

**Files:**
- Modify: `packages/blender-kit/arena_kit/pose.py`（`make_action`）
- Test: `packages/blender-kit/tests/test_pose.py`

**Interfaces:**
- Consumes: Task 6 的 `make_action` 解析循环、`prev`。
- Produces: 关键帧可写成 `(帧, 姿势, 缓动)`，缓动作用于"这一键到下一键"这一段：`'linear'`（匀速）、`'constant'`（定格到下一键再跳）、`'ease_in'`（慢起快收）、`'ease_out'`（快起慢收）、`'snap'`（几乎立刻到位，再慢慢贴近）；不写或 `None` = Blender 默认 Bezier（与现在相同）。`EASES` 常量（名字 → Blender 插值 / easing）。

- [ ] **Step 1: 写失败的测试**

```python
class EaseTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def _fc(self, act):
        """upperArm_R 四元数里变化最大的那个分量（哪个分量会变取决于骨骼的静止朝向）。"""
        dp = 'pose.bones["upperArm_R"].rotation_quaternion'
        fcs = [fc for fc in act.fcurves if fc.data_path == dp]
        return max(fcs, key=lambda fc: abs(fc.evaluate(11) - fc.evaluate(1)))

    def _w(self, act, frame):
        return self._fc(act).evaluate(frame)

    def _kp(self, act, frame):
        return next(k for k in self._fc(act).keyframe_points if abs(k.co.x - frame) < 1e-6)

    def _act(self, name, ease):
        return kit.make_action(name, 21, [(1, {}, ease), (11, {'upperArm_R': {'pitch': 90}}), (21, {})])

    def test_default_is_bezier_like_before(self):
        act = kit.make_action('e0', 21, [(1, {}), (11, {'upperArm_R': {'pitch': 90}}), (21, {})])
        self.assertEqual(self._kp(act, 1).interpolation, 'BEZIER')
        act2 = self._act('e0b', None)
        self.assertEqual(self._kp(act2, 1).interpolation, 'BEZIER')

    def test_constant_holds_until_next_key(self):
        act = self._act('e1', 'constant')
        self.assertAlmostEqual(self._w(act, 10.9), self._w(act, 1), places=5)

    def test_linear_midpoint(self):
        act = self._act('e2', 'linear')
        self.assertAlmostEqual(self._w(act, 6), (self._w(act, 1) + self._w(act, 11)) / 2, places=4)

    def test_ease_in_slow_start_ease_out_and_snap_fast_start(self):
        a, b = self._act('e3', 'ease_in'), self._act('e4', 'ease_out')
        s = self._act('e5', 'snap')
        start, end = self._w(a, 1), self._w(a, 11)
        frac = lambda act: (self._w(act, 4) - start) / (end - start)
        self.assertLess(frac(a), 0.3 * 0.9)   # 线性在第 4 帧是 0.3
        self.assertGreater(frac(b), 0.3 * 1.1)
        self.assertGreater(frac(s), frac(b))

    def test_only_that_segment_changes(self):
        act = kit.make_action('e6', 21, [(1, {}, 'constant'), (11, {'upperArm_R': {'pitch': 90}}), (21, {})])
        self.assertEqual(self._kp(act, 11).interpolation, 'BEZIER')

    def test_ease_works_with_prev(self):
        act = kit.make_action('e7', 21, [(1, {'upperArm_R': {'pitch': 30}}), (11, kit.prev(upperArm_R=90), 'constant'), (21, {})])
        self.assertEqual(self._kp(act, 11).interpolation, 'CONSTANT')

    def test_unknown_ease_rejected(self):
        with self.assertRaises(ValueError):
            kit.make_action('e8', 10, [(1, {}, 'bounce'), (10, {})])
        with self.assertRaises(ValueError):
            kit.make_action('e9', 10, [(1, {}, 'linear', 'extra'), (10, {})])
```

- [ ] **Step 2: 跑测试确认失败**

Run: 同 Task 6 Step 2。
Expected: `EaseTest` 报错（三项元组拆包失败 `too many values to unpack`）；其余 ok。

- [ ] **Step 3: 实现**（`pose.py`）

```python
EASES = {
    'linear': ('LINEAR', None),
    'constant': ('CONSTANT', None),
    'ease_in': ('CUBIC', 'EASE_IN'),
    'ease_out': ('CUBIC', 'EASE_OUT'),
    'snap': ('EXPO', 'EASE_OUT'),
}


def _fcurves(act):
    """Blender 4.5 的动作曲线（兼容分层动作 API）。"""
    try:
        return list(act.fcurves)
    except AttributeError:
        from bpy_extras import anim_utils
        return list(anim_utils.action_get_channelbag_for_slot(act, act.slots[0]).fcurves)
```

`make_action`：先校验并拆出缓动（放在已有的 `for frame, _ in keys` 帧号校验处，改成支持 2 / 3 项）：

```python
    parsed = []
    for k in keys:
        if len(k) not in (2, 3):
            raise ValueError('关键帧写成 (帧, 姿势) 或 (帧, 姿势, 缓动)，收到 %d 项' % len(k))
        frame, pose, ease = k[0], k[1], (k[2] if len(k) == 3 else None)
        if not 1 <= frame <= length:
            raise ValueError('关键帧 %d 超出 1..%d' % (frame, length))
        if ease is not None and ease not in EASES:
            raise ValueError('未知缓动 %r，可用：%s' % (ease, ', '.join(EASES)))
        parsed.append((frame, pose, ease))
```

解析循环改为遍历 `sorted(parsed, key=lambda k: k[0])`，`resolved` 里带上 `ease`；所有键写完后（`pose_markers` 之前）：

```python
    eases = {frame: ease for frame, _, ease in resolved if ease}
    if eases:
        for fc in _fcurves(act):
            for kp in fc.keyframe_points:
                ease = eases.get(int(round(kp.co.x)))
                if ease:
                    kp.interpolation, easing = EASES[ease]
                    if easing:
                        kp.easing = easing
```

`make_action` 的文档字符串补一句：`"""创建动作：帧 1..length（60 fps）。keys 是 (帧, 姿势) 或 (帧, 姿势, 缓动)；姿势可用 kit.prev(...) 沿用上一键；缓动作用于本键到下一键：linear / constant / ease_in / ease_out / snap，不写 = Bezier。"""`

（导出用逐帧强制采样，插值方式会原样进 GLB 和帧表，烘焙、渲染不用改。）

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Task 6 Step 2，Expected 全部 ok。再跑 `pnpm vitest run packages/agent-kit`，Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/blender-kit/arena_kit/pose.py packages/blender-kit/tests/test_pose.py
git commit -m "feat(kit): 关键帧第三项写缓动（linear / constant / ease_in / ease_out / snap），不写保持 Bezier"
```

---

### Task 8: B6 新范例 ember-monk 替换纸鹤

**Files:**
- Create: `packages/agent-kit/examples/ember-monk/DESIGN.md`、`moves.json`、`build.py`、`fx.json`
- Modify: `packages/agent-kit/src/spec-sections.ts`（`fx` 分节第 17 行、`examples` 第 23 行和 `examples()` 函数）
- Modify: `packages/agent-kit/examples/motion-guide.md`
- Modify: `packages/agent-kit/test/spec-sections.test.ts`
- Modify: `packages/bake/test/integration/fighters.test.ts`

**Interfaces:**
- Consumes: Task 6 的 `kit.pose_from`、`kit.prev`；Task 7 的三项关键帧。
- Produces: `examples` 分节内容 = `ember-monk` 的四个文件；`fx` 分节示例 = `ember-monk/fx.json`。

- [ ] **Step 1: 写失败的测试**

`spec-sections.test.ts` 把原 `examples` 用例换成：

```ts
  it('examples 是新范例 ember-monk：用新接口、不超过 150 行', () => {
    const t = text('examples');
    for (const s of ['## ember-monk/build.py', '## ember-monk/moves.json', 'kit.pose_from', 'kit.prev(', "'ease_in'", "'snap'", 'def legs', "make_action('idle'", "make_action('walk_f'", '"moves"']) expect(t, s).toContain(s);
    expect(t).not.toContain('paper-crane');
    const src = readFileSync(resolve(import.meta.dirname, '../examples/ember-monk/build.py'), 'utf8');
    expect(src.split('\n').length).toBeLessThanOrEqual(150);
  });
  it('fx 分节的示例来自 ember-monk', () => {
    expect(text('fx')).toContain('ember-monk/fx.json');
  });
  it('motion 分节介绍 kit 自带的写法', () => {
    const t = text('motion');
    for (const s of ['kit.pose_from', 'kit.prev', 'kit.mirror_pose', 'ease_in', 'constant']) expect(t, s).toContain(s);
  });
```

`fighters.test.ts`：在 `describe.skipIf(!blender)('示例角色…')` 之后加：

```ts
describe.skipIf(!blender)('范例 ember-monk（需要 Blender 4.5）', () => {
  it('构建通过、自制外形和 idle / 走路、带飞行道具外观节点、两次构建一致、能上场', async () => {
    const dir = join(ROOT, 'packages/agent-kit/examples/ember-monk');
    const a = await buildFighter(dir, { blender: blender!, outDir: join(tmp, 'ember-a') });
    expect(a.errors).toEqual([]);
    expect(a.defaultBody).toBe(false);
    expect(a.validation!.total).toBeLessThanOrEqual(1000);
    for (const n of ['idle', 'walk_f', 'walk_b']) expect(a.defaults).not.toContain(n);
    const glb = readdirSync(join(tmp, 'ember-a')).find(f => f.endsWith('.glb'))!;
    expect(readFileSync(join(tmp, 'ember-a', glb)).toString('latin1')).toMatch(/"name"\s*:\s*"projectile_5SP(\.\d+)?"/);
    const b = await buildFighter(dir, { blender: blender!, outDir: join(tmp, 'ember-b') });
    expect(b.ok).toBe(true);
    const fa = JSON.parse(readFileSync(join(tmp, 'ember-a', 'frames.json'), 'utf8'));
    const fb = JSON.parse(readFileSync(join(tmp, 'ember-b', 'frames.json'), 'utf8'));
    expect(maxDiff(fa, fb)).toBeLessThanOrEqual(1);
    const fighter = compileFighter('ember-monk', JSON.parse(readFileSync(join(dir, 'moves.json'), 'utf8')), fa);
    const { world } = runMatch(fighter, makeTestFighter('dummy'), randomSource(7), { maxFrames: 1200 });
    expect(world.frame).toBeGreaterThan(100);
  });
});
```

（import 补 `readdirSync`。）

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run packages/agent-kit/test/spec-sections.test.ts`
Expected: FAIL（目录不存在 / 仍是 paper-crane）。

- [ ] **Step 3: 写范例文件**

`moves.json`：照抄纸鹤（招式数值和生效帧窗口相同，已知合规）：

```bash
cp fighters/paper-crane/moves.json packages/agent-kit/examples/ember-monk/moves.json
```

`DESIGN.md`：

```markdown
# 炭火拳僧 ember-monk

- **形象**：赤铜僧袍、黑腰带与绑腿、斜挂念珠、白布缠手；正架左脚在前，右手是后手重拳。
- **定位**：均衡型，远程火球牵制加对空。
- **预期打法**：中距离 `5SP` 火球逼对手行动；对手跳进来用 `2SP` 升拳（前 8 帧对空中攻击无敌）；近身 `5L` 后手直拳取消成火球，或 `2L` 低踢；被防住后 `6SP` 扫腿（下段、硬倒地）；能量满用超必杀"炭火冲天"（全身无敌的双掌上托）反制压制。
- **弱点**：升拳和大招被防后收招很长；`5H` 前摇 18 帧，容易被抢先打断；扫腿被防后吃亏，会被惩罚。
- **范例要点**（给读源码的人）：一个带参数的站姿函数 `base()`，所有关键帧从它派生；`kit.pose_from` 局部改动、`kit.prev` 沿用上一键；每段写缓动；蓄力时躯干反拧、头部补偿；生效帧前后 1–2 帧一个键；脚踝反解，支撑脚在骨盆移动时锁地；`idle`、`walk_f`、`walk_b` 自制。
```

`fx.json`：

```json
{
  "specVersion": "0.3",
  "moves": {
    "5SP": { "emitters": [{ "bone": "hand_R_tip", "on": "active", "colors": ["#fff2c0", "#ff8a20", "#c02000"], "count": 40, "lifetime": 24, "speed": 900, "size": 50, "shape": "cone" }] },
    "5H": { "trail": { "bone": "hand_R_tip", "color": "#ffb060", "width": 90, "length": 10 } },
    "6SP": { "trail": { "bone": "foot_R_tip", "color": "#ffd8a0", "width": 100, "length": 12 } },
    "2SP": { "trail": { "bone": "hand_R_tip", "color": "#ff9040", "width": 90, "length": 12 } },
    "super": {
      "emitters": [{ "bone": "chest", "on": "active", "colors": ["#ffffff", "#ffb040", "#c02000"], "count": 150, "lifetime": 40, "speed": 1800, "size": 70, "shape": "sphere" }],
      "trail": { "bone": "hand_R_tip", "color": "#ffc080", "width": 140, "length": 16 }
    }
  }
}
```

`build.py`（初稿；数值要靠预览调，见 Step 4。保持 ≤ 150 行）：

```python
# 炭火拳僧 ember-monk：赤铜僧袍、黑腰带与绑腿、斜挂念珠；正架左脚在前，右手后手重拳，掷火球牵制。
# 范例写法：① 带参数的站姿函数 base()，所有关键帧从它派生；② kit.pose_from 局部改动、kit.prev 沿用上一键；
# ③ 关键帧第三项写缓动；④ 蓄力时躯干反拧、头补偿；⑤ 生效帧前后密键；⑥ 脚踝反解，骨盆移动时支撑脚锁地；⑦ 自制 idle / 走路。
from math import acos, atan2, degrees, hypot

LEG = 1.0  # manifest 里改了 body.leg 就改这里


def legs(p, rx, lx, rz=.10, lz=.10):
    """侧视两腿反解：右 / 左脚踝相对骨盆静止位置的前后距离和离地高度（米）。骨盆移动、下沉时脚留在原地。"""
    x, _, z = p['pelvis']['loc']
    a, b = .43 * LEG, .42 * LEG
    for s, ax, az in (('R', rx, rz), ('L', lx, lz)):
        dx, dz = ax - x, .95 * LEG + z - az
        r = max(.04, min((a + b) * .999, hypot(dx, dz)))
        knee = degrees(acos((r * r - a * a - b * b) / (2 * a * b)))
        thigh = degrees(atan2(dx, dz) + acos((a * a + r * r - b * b) / (2 * a * r)))
        p['thigh_' + s], p['shin_' + s], p['foot_' + s] = {'pitch': thigh}, {'pitch': -knee}, {'pitch': knee - thigh}
    return p


def base(x=0.0, z=-.08, twist=0, lean=4, rx=-.26, lx=.24, rz=.10, lz=.10, **bones):
    """站姿：骨盆前后 x、下沉 z；twist 是躯干拧转（正 = 右肩向前），脊柱 : 胸 = 0.4 : 0.6，颈和头反向补偿。"""
    p = {'pelvis': {'loc': (x, 0, z)},
         'spine': {'pitch': lean, 'yaw': -10 + twist * .4}, 'chest': {'pitch': lean / 2, 'yaw': -6 + twist * .6},
         'neck': {'yaw': 6 - twist * .4}, 'head': {'pitch': -4, 'yaw': 10 - twist * .6},
         'upperArm_R': {'pitch': 42, 'yaw': -12}, 'foreArm_R': {'pitch': 105},
         'upperArm_L': {'pitch': 38, 'yaw': 10}, 'foreArm_L': {'pitch': 100}}
    return kit.pose_from(legs(p, rx, lx, rz, lz), **bones)


ROBE = kit.material('robe', color=(0.55, 0.20, 0.08), roughness=0.8)
SKIN = kit.material('skin', color=(0.78, 0.56, 0.42), roughness=0.6)
DARK = kit.material('belt', color=(0.06, 0.05, 0.05), roughness=0.7)
BEAD = kit.material('bead', color=(0.35, 0.22, 0.12), roughness=0.4)
WRAP = kit.material('wrap', color=(0.85, 0.80, 0.70), roughness=0.9)
EMBER = kit.material('ember', color=(1.0, 0.45, 0.1), emissive=(1.0, 0.35, 0.05), emissive_strength=4.0)

kit.add_part('pelvis', 'lathe', None, profile=[(0, -.06), (.17, -.04), (.20, .10), (.15, .16), (0, .17)], segments=10, material=ROBE)
kit.add_part('spine', 'lathe', None, profile=[(0, 0), (.15, 0), (.16, .20), (0, .21)], segments=10, material=ROBE)
kit.add_part('spine', 'torus', (.15, .03), offset=(0, 0, .03), material=DARK)
kit.add_part('chest', 'extrude', None, profile=[(-.13, 0), (.13, 0), (.19, .24), (-.19, .24)], depth=.26, material=ROBE)
kit.add_part('chest', 'torus', (.12, .015), offset=(.02, 0, .18), rotation=(0, 70, 0), material=BEAD)  # 念珠斜挂
kit.add_part('neck', 'cylinder', (.05, .10), offset=(0, 0, .05), material=SKIN)
kit.add_part('head', 'sphere', (.10, .09, .115), offset=(0, 0, .10), material=SKIN)
kit.add_part('head', 'box', (.02, .11, .012), offset=(.095, 0, .12), material=DARK)  # 浓眉
for s in ('L', 'R'):
    kit.add_part('upperArm_' + s, 'capsule', (.055, .24), offset=(0, 0, -.14), material=SKIN)
    kit.add_part('foreArm_' + s, 'cone', (.075, .22), offset=(0, 0, -.12), rotation=(180, 0, 0), material=ROBE)  # 袖口外张
    kit.add_part('hand_' + s, 'box', (.08, .07, .09), offset=(0, 0, -.05), material=WRAP)
    kit.add_part('thigh_' + s, 'cone', (.11, .34), offset=(0, 0, -.20), rotation=(180, 0, 0), material=ROBE)  # 宽裤
    kit.add_part('shin_' + s, 'capsule', (.05, .36), offset=(0, 0, -.20), material=DARK)  # 绑腿
    kit.add_part('foot_' + s, 'box', (.17, .08, .05), offset=(.07, 0, -.06), material=WRAP)
kit.add_part('hand_R', 'sphere', (.09, .09, .09), offset=(.10, 0, -.05), material=EMBER, name='projectile_5SP')  # 火球外观

S = base()

# 自制待机与走路：待机首尾同一姿势才能循环；走路是格斗步（前脚先迈、后脚跟上），脚抬起时离地
kit.make_action('idle', 60, [(1, S, 'ease_in'), (15, base(z=-.095, lean=6, twist=-3), 'ease_out'),
                             (30, base(z=-.105, lean=7, twist=-5), 'ease_in'), (45, base(z=-.09, lean=5, twist=-2), 'ease_out'), (60, S)])
kit.make_action('walk_f', 30, [(1, S), (8, base(z=-.07, lx=.34, lz=.17), 'ease_out'), (15, base(z=-.09, lx=.30, rx=-.32)),
                               (23, base(z=-.07, lx=.26, rx=-.20, rz=.15), 'ease_out'), (30, S)])
kit.make_action('walk_b', 30, [(1, S), (8, base(z=-.07, rx=-.36, rz=.17), 'ease_out'), (15, base(z=-.09, rx=-.32, lx=.18)),
                               (23, base(z=-.07, lx=.20, lz=.15, rx=-.28), 'ease_out'), (30, S)])

# 招式：前摇 = active 开始帧 - 1（与 moves.json 的帧数规则对应）；蓄力 ease_in，出手 snap / linear，收招 ease_out
WIND = base(z=-.10, twist=-12, upperArm_R={'pitch': 30}, foreArm_R=120)
kit.make_action('move_5L', 30, [
    (1, S), (5, WIND, 'ease_in'), (9, kit.pose_from(WIND, upperArm_R=40), 'snap'),
    (11, base(x=.04, z=-.10, twist=18, lean=7, upperArm_R=76, foreArm_R=35), 'linear'),
    (12, base(x=.06, z=-.10, twist=28, lean=9, upperArm_R={'pitch': 86, 'yaw': 8}, foreArm_R=2, upperArm_L=20, foreArm_L=115), 'linear'),
    (14, kit.prev(chest={'yaw': 14}), 'ease_out'),  # 拳到了，胸口晚两帧跟上
    (19, base(x=.03, twist=10, upperArm_R=62, foreArm_R=70), 'ease_out'), (24, base(twist=3, upperArm_R=48, foreArm_R=95)), (30, S)],
    active=(12, 14))
kit.make_action('move_5H', 46, [
    (1, S), (6, base(z=-.12, twist=-20, lean=0, upperArm_R={'pitch': 10, 'yaw': -20}, foreArm_R=125), 'ease_in'),
    (12, base(z=-.14, twist=-26, lean=-2, lx=.30, lz=.16, upperArm_R={'pitch': 0, 'yaw': -25}, foreArm_R=130), 'ease_in'),  # 抬前脚
    (16, base(x=.08, z=-.15, twist=-10, lx=.40, upperArm_R=30, foreArm_R=110), 'snap'),  # 踏进，重心前送
    (18, base(x=.14, z=-.15, twist=20, lean=10, lx=.40, upperArm_R=70, foreArm_R=40), 'linear'),
    (19, base(x=.18, z=-.16, twist=34, lean=14, lx=.40, upperArm_R={'pitch': 84, 'yaw': 10}, foreArm_R=0, upperArm_L=15, foreArm_L=120), 'linear'),
    (22, kit.prev(chest={'yaw': 18}, head={'pitch': -8}), 'ease_out'),
    (30, base(x=.12, z=-.13, twist=16, lx=.40, upperArm_R=60, foreArm_R=70), 'ease_out'),
    (38, base(x=.04, z=-.10, twist=6, lx=.30, lz=.14, upperArm_R=48, foreArm_R=95)), (46, S)], active=(19, 22))
kit.make_action('move_2L', 37, [
    (1, S), (5, base(z=-.24, lean=10, twist=-6), 'ease_in'), (10, base(z=-.30, lean=14, twist=-10, rx=-.10, rz=.22), 'ease_in'),
    (13, base(z=-.31, lean=16, twist=4, rx=.25, rz=.16), 'snap'), (15, base(z=-.32, lean=18, twist=10, rx=.58), 'linear'),
    (17, kit.prev(chest={'yaw': 6}), 'ease_out'), (23, base(z=-.30, lean=14, rx=.20, rz=.18), 'ease_out'),
    (30, base(z=-.20, lean=10, rx=-.20, rz=.14)), (37, S)], active=(15, 17))
AIR = dict(rx=-.05, rz=.35, lx=.10, lz=.40)
kit.make_action('move_j.H', 44, [
    (1, base(**AIR)), (8, base(twist=-14, lean=-4, rx=-.10, rz=.45, lx=.12, lz=.45), 'ease_in'),
    (13, base(twist=-4, lean=2, rx=.15, rz=.40, lx=.05, lz=.45), 'snap'),
    (16, base(twist=16, lean=-8, rx=.62, rz=.22, lx=-.02, lz=.48), 'linear'), (21, kit.prev(head={'pitch': 4}), 'ease_out'),
    (28, base(twist=6, rx=.25, rz=.35, lx=.05, lz=.42), 'ease_out'), (36, base(**AIR)), (44, S)], active=(16, 21))
kit.make_action('move_5SP', 49, [
    (1, S), (6, base(z=-.11, twist=-18, upperArm_R={'pitch': -20, 'yaw': -20}, foreArm_R=110), 'ease_in'),
    (12, base(z=-.13, twist=-28, lean=-2, upperArm_R={'pitch': -35, 'yaw': -25}, foreArm_R=100, upperArm_L=60, foreArm_L=60), 'ease_in'),
    (17, kit.prev(chest={'yaw': -22}), 'snap'),  # 蓄满停半拍
    (19, base(x=.06, z=-.13, twist=10, lean=8, upperArm_R=55, foreArm_R=50), 'linear'),
    (21, base(x=.10, z=-.14, twist=30, lean=12, upperArm_R={'pitch': 88, 'yaw': 5}, foreArm_R=5, upperArm_L=10, foreArm_L=120), 'linear'),
    (23, kit.prev(chest={'yaw': 20}), 'ease_out'), (33, base(x=.06, z=-.12, twist=14, upperArm_R=70, foreArm_R=40), 'ease_out'),
    (41, base(x=.02, twist=5, upperArm_R=50, foreArm_R=90)), (49, S)], active=(21, 23), spawn=21)
kit.make_action('move_6SP', 46, [
    (1, S), (6, base(z=-.30, lean=12, twist=-10), 'ease_in'), (11, base(z=-.48, lean=20, twist=-24, rx=-.40, rz=.08, lx=.20), 'ease_in'),
    (15, base(z=-.52, lean=24, twist=-6, rx=-.05, rz=.06, lx=.18), 'snap'),
    (18, base(z=-.55, lean=26, twist=20, rx=.62, rz=.06, lx=.16, upperArm_L=70, foreArm_L=30), 'linear'),
    (20, kit.prev(chest={'yaw': 12}), 'ease_out'), (28, base(z=-.50, lean=22, twist=12, rx=.40, rz=.08, lx=.16), 'ease_out'),
    (37, base(z=-.30, lean=12, rx=-.10, rz=.12)), (46, S)], active=(18, 20))
kit.make_action('move_2SP', 48, [
    (1, S), (5, base(z=-.22, lean=14, twist=-14, upperArm_R=5, foreArm_R=120), 'ease_in'),
    (9, base(z=-.26, lean=16, twist=-20, upperArm_R=-10, foreArm_R=125), 'snap'),
    (12, base(z=-.05, lean=-2, twist=10, upperArm_R=110, foreArm_R=60), 'linear'),
    (13, base(z=.02, lean=-8, twist=24, rx=-.20, rz=.16, upperArm_R=160, foreArm_R=15, head={'pitch': -18}), 'linear'),
    (18, kit.prev(chest={'pitch': -10}), 'ease_out'), (28, base(z=-.06, lean=-2, twist=10, upperArm_R=120, foreArm_R=50), 'ease_out'),
    (38, base(z=-.10, twist=4, upperArm_R=60, foreArm_R=90)), (48, S)], active=(13, 18))
kit.make_action('move_super', 58, [
    (1, S), (4, base(z=-.18, lean=10, twist=-10, upperArm_R=20, foreArm_R=130, upperArm_L=20, foreArm_L=130), 'ease_in'),
    (9, base(z=-.30, lean=16, upperArm_R={'pitch': -5, 'yaw': -30}, foreArm_R=140, upperArm_L={'pitch': -5, 'yaw': 30}, foreArm_L=140), 'constant'),
    (13, kit.prev(spine={'pitch': 20}), 'snap'),  # 定格蓄力四帧后爆发
    (14, base(z=-.05, lean=0, upperArm_R=120, foreArm_R=40, upperArm_L=115, foreArm_L=45), 'linear'),
    (15, base(z=.04, lean=-6, upperArm_R=165, foreArm_R=5, upperArm_L=160, foreArm_L=10, head={'pitch': -20}), 'linear'),
    (22, kit.prev(chest={'pitch': -12}), 'ease_out'),
    (34, base(z=-.02, lean=-2, upperArm_R=120, foreArm_R=50, upperArm_L=110, foreArm_L=60), 'ease_out'),
    (46, base(z=-.08, upperArm_R=70, foreArm_R=90, upperArm_L=60, foreArm_L=95)), (58, S)], active=(15, 22))
```

（`base()` 的 `**bones` 走 `kit.pose_from`：数字是 pitch，dict 合并进站姿里那根骨骼。各招的长度、`active`、`spawn` 与纸鹤完全相同，所以 `moves.json` 的数值仍然合规。）

- [ ] **Step 4: 构建并调到好看**

Run: `pnpm fg packages/agent-kit/examples/ember-monk --out <worktree>/.superpowers/ember-out`（`--out` 放到 git 忽略的工作区，不要在范例目录里留 `out/`）。
Expected: `✓ 构建通过`，预算 ≤ 1000，"使用了默认通用动作"里没有 `idle`、`walk_f`、`walk_b`。

常见失败和处理（都在账本记 Ruling）：
- 帧数规则报"前摇过短"（攻击距离变长导致最小前摇变大）：减小该招骨盆前移 `x` 或手臂伸展，不改 `active`。
- 视觉校验报骨盆偏移 / 包围盒超限：减小 `x` / `z`。

然后看预览：用 `apps/arena` 的 `?mode=preview`（或对战台）对 `5L`、`5H`、`6SP`、`super` 各看生效帧附近 3–4 帧的侧视 / 正视截图，检查：拳脚落在判定圆上、支撑脚在骨盆前移时没有滑、蓄力时躯干是反拧的（`twist` 的正负若与"正 = 右肩向前"相反，统一翻转 `base()` 里 `twist` 的系数符号，记 Ruling）。截图存 `.superpowers/`，不提交。调整数值后保持 ≤ 150 行。

- [ ] **Step 5: 分节和动作指引**

`spec-sections.ts`：

```ts
const EXAMPLE = 'packages/agent-kit/examples/ember-monk';
```

第 17 行 `fx` 分节改为读 `join(repo, EXAMPLE, 'fx.json')`，提示文字改成 `示例（ember-monk/fx.json）：`；第 23 行标题改为 `'示例角色 ember-monk 的全部源文件（站姿函数 + 局部覆盖 + 缓动 + 锁脚）'`；`examples()` 改为：

```ts
function examples(repo: string): string {
  const d = join(repo, EXAMPLE);
  return ['DESIGN.md', 'moves.json', 'build.py', 'fx.json']
    .map(f => `## ember-monk/${f}\n\n\`\`\`${f.endsWith('.py') ? 'python' : f.endsWith('.json') ? 'json' : 'markdown'}\n${readFileSync(join(d, f), 'utf8').trim()}\n\`\`\``)
    .join('\n\n');
}
```

`motion-guide.md`：在 `## 不要手填膝盖角度` 之前插入一节：

```markdown
## kit 自带的写法

- `kit.pose_from(基础姿势, 骨骼=…)`：局部改动，只覆盖写到的键（`upperArm_R={'yaw': 10}` 保留原来的 pitch）；数字是 pitch 的简写（`foreArm_R=30`）；`None` 让这根骨骼回到静止。`kit.pose_with` 仍是整根骨骼替换。
- `kit.prev(骨骼=…)`：写在关键帧里代替整套姿势，沿用上一个关键帧，只改写到的骨骼。适合"拳到了、胸口晚两帧跟上"。
- 关键帧第三项是缓动，管"这一键到下一键"这一段：`'ease_in'`（蓄力，慢起）、`'snap'`（出手，几乎立刻到位）、`'linear'`（生效段匀速）、`'ease_out'`（收招，快起慢收）、`'constant'`（定格到下一键）。不写就是 Blender 默认的 Bezier。
- `kit.mirror_pose(姿势)`：左右镜像（`_L` / `_R` 互换，yaw、roll 取反），左右对称的双手动作写一边就够。
- 完整写法见 `examples` 分节的 ember-monk（约 140 行）：一个带参数的站姿函数，所有关键帧从它派生。
```

并把 `## 数量与分工` 第一条里"Blender 默认的 Bezier 插值会让动作像滑动"后面补一句"；用关键帧第三项的缓动（见下节）控制快慢，比堆插值帧省"。

- [ ] **Step 6: 跑测试确认通过**

Run: `pnpm vitest run packages/agent-kit` → Expected: PASS。
Run: `pnpm test:blender -- packages/bake/test/integration/fighters.test.ts` → Expected: 现有 5 个角色和 ember-monk 全部 PASS（现有角色这项同时验证"旧 build.py 不受 B1 / B2 影响"）。
Run: `"E:/webgame/tools/blender-4.5.10-windows-x64/blender.exe" -b --factory-startup --python-exit-code 1 --python packages/blender-kit/tests/run.py` → Expected: 全部 ok。

- [ ] **Step 7: 提交**

```bash
git add packages/agent-kit/examples/ember-monk packages/agent-kit/src/spec-sections.ts packages/agent-kit/examples/motion-guide.md packages/agent-kit/test/spec-sections.test.ts packages/bake/test/integration/fighters.test.ts
git status --short   # 确认没有 out/ 或截图被加进来
git commit -m "feat(agent-kit): 新范例 ember-monk（≤150 行，用 pose_from / prev / 缓动 / 锁脚）替换 examples 里的纸鹤；动作指引补 kit 写法"
```

---

## 收尾（所有任务之后）

- [ ] 全量：`pnpm vitest run`（Expected: 全绿）、`pnpm typecheck`（Expected: 无错误）、`pnpm test:blender`（Expected: 全绿；耗时长，后台跑）。
- [ ] `git log --oneline main..HEAD` 应有路线图 + 计划 + 8 个任务提交；`git diff --stat main..HEAD` 里没有整文件换行改动。
- [ ] 不合并、不推送；把结果（含截图路径、Ruling 列表）交给用户决定。
