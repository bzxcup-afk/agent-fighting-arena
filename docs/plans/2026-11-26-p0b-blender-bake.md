# P0b Blender 制作管线与烘焙器 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让角色能用 Blender 4.5 的 `build.py` 做出来，在干净的 Blender 里重建并导出 GLB。烘焙器把 GLB 转成 P0a 能直接使用的整数帧表 `frames.json`，再经过校验，最后用两个示例角色验证整条流水线。

**Architecture:** 新增两个包。
- `packages/blender-kit`：Python 实现，包含标准骨架 `skeleton.json`、`arena_kit` 辅助库，以及 Blender 入口脚本 `run_build.py`。
- `packages/bake`：TypeScript 实现，用 gltf-transform 读 GLB 并自己实现 TRS 动画采样，然后烘焙攻击圆、受击延伸、`lEff`、蓄力幅度和生成点，再做外观检查。`buildFighter()` 把"Blender 重建 → 烘焙 → 校验"串起来。

**Tech Stack:** Blender 4.5 LTS（bpy、bmesh、内置 glTF 导出器）、Node 24、TypeScript 5、`@gltf-transform/core` 4.5、Zod 3、Vitest 3、tsx。

**Spec:** `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（重点是 §4.1–4.5 角色包、烘焙、Blender；§5 平衡）。P0a 接口在 `packages/spec/src/types.ts`（`BakedMove`、`FramesFile`、`MoveDef`）。

## 已经用 Blender 4.5.10 实测确认的事实（2026-11-26 探针）

- `bpy.ops.wm.read_factory_settings(use_empty=True)` 可以在 `--python` 脚本里调用。
- Principled BSDF 的输入名称为 `Base Color`、`Metallic`、`Roughness`、`Alpha`、`Emission Color`、`Emission Strength`；材质有 `surface_render_method` 属性。
- 物体先用 `parent_type='BONE'` 挂到骨骼上，再设置 `matrix_world`，世界位置就是设置的值。
- 每个动作的做法：建 Action，`use_frame_range` 设为 1..N，在 `pose_markers` 上加标记，再用一条 NLA 轨道（`tracks.new()` + `strips.new(name, 1, act)`）挂上。然后用 `export_animation_mode='ACTIONS'` 导出，每个动作得到一个 glTF animation，名字和动作名相同；采样是逐帧 LINEAR，时间从 0 开始，间隔 1/60。
- 导出的骨骼节点带**静止姿态旋转**（骨骼的 Y 轴沿骨骼方向）。子节点的 translation 在父节点的局部系里，所以采样器必须做通用的 TRS 合成，不能假设旋转为单位。
- 坐标换算：Blender `(x, y, z)` 对应 glTF `(x, z, -y)`。
- 挂在骨骼上的网格物体，在 GLB 里是骨骼节点的子节点。
- gltf-transform 4.5.1 的 `getBounds(scene)` 只统计网格；材质 alpha 小于 1 时导出为 `BLEND`。
- **glTF 不能导出时间轴标记**，所以导出时另外写一个 `anim.json` 记录每个动作的帧范围和标记。

## 与 spec 的差异（本计划的裁定）

- 标准骨架在 spec 列出的骨骼之外，新增了 `hand_L/R_tip`、`foot_L/R_tip`、`head_tip` 三类末端挂点（不变形骨骼），作为攻击部位的终点；`weapon_L/R_tip` 可以用 `set_weapon_tip` 调整长度。
- `lEff` 从角色原点开始量，不从胸口量，和 P0a 校验器的"攻击圆实际最远距离"口径一致。
- 外观宽度只检查上限（≤ 1.4 × 600 u）。侧视角色在 X 方向本来就薄，下限 0.8 会误伤所有正常角色。高度仍然检查 0.8–1.4 倍。
- 协议新增可选字段 `projectile.from`，用来指定飞行道具的生成挂点，默认是 `hand_R_tip`。
- Blender 的隔离（断网容器）按 spec 留到 P2 做；P0b 直接在本机运行。

## Global Constraints

- Blender 固定使用 **4.5 LTS**（`run_build.py` 启动时检查 `bpy.app.version[:2] == (4, 5)`）。可执行文件优先用环境变量 `ARENA_BLENDER` 指定的路径，没有设置时依次尝试 `E:/webgame/tools/blender-4.5.10-windows-x64/blender.exe`、`D:/Programs/Blender/blender-4.5.9-windows-x64/blender.exe`。
- Blender 坐标约定：Z 向上，角色面朝 +X，角色左侧为 +Y，单位米，场景 60 fps。
- 换算到模拟坐标：模拟 `x = round(glTF X × 1000)`，`y = round(glTF Y × 1000)`；glTF Z（纵深）丢弃。
- 招式动作命名为 `move_<槽位>`，例如 `move_5L`、`move_j.H`、`move_super`。帧号从 1 开始。标记有 `active_start`、`active_end`，飞行道具另有 `spawn`。前摇 = `active_start − 1`，生效 = `active_end − active_start + 1`，收招 = `结束帧 − active_end`。
- 通用动作共 15 个，没做的由 `arena_kit` 用默认版本补齐：`idle walk_f walk_b crouch jump dash_f dash_b block_stand block_crouch hitstun knockdown wakeup throw thrown win`。
- 外观限制：
  - 三角面 ≤ 20000；
  - 贴图 ≤ 4 张，每张 ≤ 2048²；
  - 包围盒高度在 1360–2380 mm 之间，宽度 ≤ 840 mm；
  - 面积最大的躯干部件（挂在 pelvis/spine/chest 上的部件）alpha ≥ 0.7；
  - 骨盆水平偏移 ≤ 300 u；
  - 非 `movable` 骨骼的静止位置误差 ≤ 2 mm。
- 烘焙只在 `bake` 包里用浮点运算，输出全部取整成整数；冻结的 `frames.json` 是权威数据，两次构建之间允许 ±1 u 的误差。
- 错误信息一律中文，路径格式为 `<文件>#<路径>`（`fighter.glb#…`、`anim.json#…`、`moves.json#…`、`build.py`）。
- 角色的 `build.py` 只能用注入的 `kit` 和 bpy，禁止下载或导入外部资源（spec §4.1）。

## Review Focus

1. **`build.py` 抛出异常**：构建报告应该返回一条 `build.py` 错误，并附上报错的末尾内容，不能让 Node 进程崩溃。测试在 Task 9。
2. **招式动作缺少 `active_start` / `active_end` 标记，或者标记越界**：应该给出指向 `anim.json#actions.move_X.markers` 的错误，而不是烘焙出错误的帧数。测试在 Task 7。
3. **`attackParts` 写了不存在的骨骼名**：应该返回 `moves.json#moves.X.attackParts` 错误，而不是抛出空指针异常。测试在 Task 7。
4. **作者改动了标准骨架的静止姿态**（比如把前臂加长）：应该返回 `fighter.glb#nodes.<骨骼>` 错误，因为这会偷偷改变臂展。测试在 Task 8。
5. **同一个 `build.py` 构建两次**：两次得到的帧表应该一致（误差 ±1 u），否则"重建可复现"就无从谈起。测试在 Task 10、11。

---

## 文件结构

```
packages/blender-kit/
  package.json            @arena/blender-kit（只导出 skeleton.json）
  skeleton.json           标准骨架，Python 和 Node 共用
  run_build.py            Blender 入口：重置 → 建骨架 → 执行 build.py → 导出
  arena_kit/__init__.py   公共 API
  arena_kit/state.py      构建状态（部件计数、是否使用默认人偶）
  arena_kit/skeleton.py   reset / new_fighter / armature / set_weapon_tip
  arena_kit/parts.py      material / add_part（8 种形状）
  arena_kit/pose.py       语义关节角、apply_pose、make_action
  arena_kit/defaults.py   STANCE/CROUCH/pose_with、15 个默认通用动作、默认人偶
  arena_kit/export.py     finalize / export（GLB + anim.json）
  tests/run.py            在 Blender 里运行的 unittest 入口
  tests/test_skeleton.py  tests/test_parts.py  tests/test_pose.py  tests/test_export.py
packages/bake/
  package.json            @arena/bake
  src/blender.ts          findBlender / runBlender
  src/skeleton.ts         读取 skeleton.json、Blender→glTF 坐标换算
  src/math.ts             向量与四元数工具
  src/gltf.ts             readRig / sampleWorld / frameTime
  src/anim.ts             anim.json 的 Schema、COMMON_ACTIONS、moveAction
  src/moves.ts            bakeMove / bakeFrames
  src/visual.ts           checkVisual
  src/build.ts            buildFighter
  src/cli.ts              pnpm fg build <目录>
  test/fixtures.ts        合成 GLB 构造器
  test/*.test.ts          单元测试（不需要 Blender）
  test/integration/       需要 Blender 的集成测试（pnpm test:blender）
fighters/paper-crane/     示例角色：纸鹤拳师（均衡型：飞行道具 + 对空）
fighters/brass-ram/       示例角色：黄铜冲角（突进压制型）
```

---

### Task 1: 包脚手架、标准骨架、Blender 调用与 Python 测试入口

**Files:**
- Create: `packages/blender-kit/package.json`, `packages/blender-kit/skeleton.json`
- Create: `packages/blender-kit/arena_kit/__init__.py`, `packages/blender-kit/arena_kit/state.py`, `packages/blender-kit/arena_kit/skeleton.py`
- Create: `packages/blender-kit/tests/run.py`, `packages/blender-kit/tests/test_skeleton.py`
- Create: `packages/bake/package.json`, `packages/bake/src/blender.ts`, `packages/bake/src/skeleton.ts`
- Create: `packages/bake/test/skeleton.test.ts`, `packages/bake/test/integration/kit.test.ts`
- Create: `vitest.blender.config.ts`
- Modify: `package.json`, `tsconfig.base.json`, `vitest.config.ts`, `.gitignore`

**Interfaces:**
- Produces（Python）：
  - `arena_kit.SKELETON`（dict）、`arena_kit.BONE_NAMES`（list[str]）、`arena_kit.STATE`
  - `arena_kit.reset()`、`arena_kit.new_fighter() -> Object`、`arena_kit.armature() -> Object`、`arena_kit.set_weapon_tip(side: 'L'|'R', length: float)`
- Produces（TS）：
  - `findBlender(): string | null`
  - `runBlender(bin, args, timeoutMs?) → { status: number; stdout: string; stderr: string }`
  - `SKELETON: { id: string; bones: BoneSpec[] }`、`BoneSpec`、`toGltf(v): V3`
  - 常量 `KIT_DIR`、`KIT_TESTS`

- [ ] **Step 1: 写标准骨架 `packages/blender-kit/skeleton.json`**

```json
{
  "id": "arena-humanoid-1",
  "units": "m",
  "up": "+Z",
  "forward": "+X",
  "left": "+Y",
  "bones": [
    { "name": "pelvis", "parent": null, "head": [0, 0, 0.95], "tail": [0, 0, 1.05], "deform": true },
    { "name": "spine", "parent": "pelvis", "head": [0, 0, 1.05], "tail": [0, 0, 1.25], "deform": true },
    { "name": "chest", "parent": "spine", "head": [0, 0, 1.25], "tail": [0, 0, 1.45], "deform": true },
    { "name": "neck", "parent": "chest", "head": [0, 0, 1.45], "tail": [0, 0, 1.55], "deform": true },
    { "name": "head", "parent": "neck", "head": [0, 0, 1.55], "tail": [0, 0, 1.75], "deform": true },
    { "name": "head_tip", "parent": "head", "head": [0, 0, 1.75], "tail": [0, 0, 1.8], "deform": false },
    { "name": "upperArm_L", "parent": "chest", "head": [0, 0.18, 1.42], "tail": [0, 0.18, 1.12], "deform": true },
    { "name": "foreArm_L", "parent": "upperArm_L", "head": [0, 0.18, 1.12], "tail": [0, 0.18, 0.86], "deform": true },
    { "name": "hand_L", "parent": "foreArm_L", "head": [0, 0.18, 0.86], "tail": [0, 0.18, 0.78], "deform": true },
    { "name": "hand_L_tip", "parent": "hand_L", "head": [0, 0.18, 0.74], "tail": [0, 0.18, 0.7], "deform": false },
    { "name": "weapon_L", "parent": "hand_L", "head": [0, 0.18, 0.8], "tail": [0.15, 0.18, 0.8], "deform": false },
    { "name": "weapon_L_tip", "parent": "weapon_L", "head": [0.15, 0.18, 0.8], "tail": [0.19, 0.18, 0.8], "deform": false, "movable": true },
    { "name": "upperArm_R", "parent": "chest", "head": [0, -0.18, 1.42], "tail": [0, -0.18, 1.12], "deform": true },
    { "name": "foreArm_R", "parent": "upperArm_R", "head": [0, -0.18, 1.12], "tail": [0, -0.18, 0.86], "deform": true },
    { "name": "hand_R", "parent": "foreArm_R", "head": [0, -0.18, 0.86], "tail": [0, -0.18, 0.78], "deform": true },
    { "name": "hand_R_tip", "parent": "hand_R", "head": [0, -0.18, 0.74], "tail": [0, -0.18, 0.7], "deform": false },
    { "name": "weapon_R", "parent": "hand_R", "head": [0, -0.18, 0.8], "tail": [0.15, -0.18, 0.8], "deform": false },
    { "name": "weapon_R_tip", "parent": "weapon_R", "head": [0.15, -0.18, 0.8], "tail": [0.19, -0.18, 0.8], "deform": false, "movable": true },
    { "name": "thigh_L", "parent": "pelvis", "head": [0, 0.1, 0.95], "tail": [0, 0.1, 0.52], "deform": true },
    { "name": "shin_L", "parent": "thigh_L", "head": [0, 0.1, 0.52], "tail": [0, 0.1, 0.1], "deform": true },
    { "name": "foot_L", "parent": "shin_L", "head": [0, 0.1, 0.1], "tail": [0.12, 0.1, 0.02], "deform": true },
    { "name": "foot_L_tip", "parent": "foot_L", "head": [0.12, 0.1, 0.02], "tail": [0.16, 0.1, 0.02], "deform": false },
    { "name": "thigh_R", "parent": "pelvis", "head": [0, -0.1, 0.95], "tail": [0, -0.1, 0.52], "deform": true },
    { "name": "shin_R", "parent": "thigh_R", "head": [0, -0.1, 0.52], "tail": [0, -0.1, 0.1], "deform": true },
    { "name": "foot_R", "parent": "shin_R", "head": [0, -0.1, 0.1], "tail": [0.12, -0.1, 0.02], "deform": true },
    { "name": "foot_R_tip", "parent": "foot_R", "head": [0.12, -0.1, 0.02], "tail": [0.16, -0.1, 0.02], "deform": false }
  ]
}
```

- [ ] **Step 2: 写两个包的 package.json，并修改根配置**

`packages/blender-kit/package.json`:
```json
{
  "name": "@arena/blender-kit",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": { "./skeleton.json": "./skeleton.json" }
}
```

`packages/bake/package.json`:
```json
{
  "name": "@arena/bake",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/build.ts" },
  "dependencies": {
    "@arena/spec": "workspace:*",
    "@arena/blender-kit": "workspace:*",
    "@gltf-transform/core": "^4.5.1",
    "zod": "^3.25.0"
  },
  "devDependencies": { "@arena/sim": "workspace:*" }
}
```

根 `package.json` 的 `scripts` 和 `devDependencies` 改为：
```json
  "scripts": {
    "test": "vitest run",
    "test:blender": "vitest run -c vitest.blender.config.ts",
    "typecheck": "tsc -p tsconfig.json",
    "fg": "tsx packages/bake/src/cli.ts"
  },
  "devDependencies": {
    "@types/node": "^24.0.0",
    "tsx": "^4.19.0",
    "typescript": "^5.6.0",
    "vitest": "^3.2.0"
  }
```

`tsconfig.base.json` 的 `compilerOptions` 加上 `"resolveJsonModule": true`。

`vitest.config.ts` 改为：
```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/integration/**'],
  },
});
```

`vitest.blender.config.ts`:
```ts
import { defineConfig } from 'vitest/config';

/** 需要本机 Blender 4.5 的集成测试：pnpm test:blender */
export default defineConfig({
  test: {
    include: ['packages/*/test/integration/**/*.test.ts'],
    testTimeout: 900_000,
    hookTimeout: 900_000,
    fileParallelism: false,
  },
});
```

`.gitignore` 末尾追加：
```
fighters/*/out/
__pycache__/
```

- [ ] **Step 3: 写 Node 端的失败测试**

`packages/bake/test/skeleton.test.ts`:
```ts
import { afterEach, describe, it, expect } from 'vitest';
import { SKELETON, toGltf } from '../src/skeleton';
import { findBlender } from '../src/blender';

describe('标准骨架', () => {
  it('26 根骨骼，父骨骼总是先于子骨骼出现', () => {
    expect(SKELETON.id).toBe('arena-humanoid-1');
    expect(SKELETON.bones).toHaveLength(26);
    const seen = new Set<string>();
    for (const b of SKELETON.bones) {
      if (b.parent) expect(seen.has(b.parent)).toBe(true);
      seen.add(b.name);
    }
  });
  it('只有武器末端可以调整', () => {
    expect(SKELETON.bones.filter(b => b.movable).map(b => b.name)).toEqual(['weapon_L_tip', 'weapon_R_tip']);
  });
  it('Blender 坐标 (x, y, z) 转换为 glTF (x, z, -y)', () => {
    expect(toGltf([1, 2, 3])).toEqual([1, 3, -2]);
  });
});

describe('findBlender', () => {
  const saved = process.env.ARENA_BLENDER;
  afterEach(() => { if (saved === undefined) delete process.env.ARENA_BLENDER; else process.env.ARENA_BLENDER = saved; });
  it('ARENA_BLENDER 指向不存在的文件时返回 null，不回退到默认路径', () => {
    process.env.ARENA_BLENDER = 'Z:/no/such/blender.exe';
    expect(findBlender()).toBeNull();
  });
});
```

- [ ] **Step 4: 运行，确认失败**

Run: `pnpm install && pnpm test packages/bake`
Expected: FAIL，提示无法解析 `../src/skeleton` 和 `../src/blender`。

- [ ] **Step 5: 写 `packages/bake/src/skeleton.ts` 和 `packages/bake/src/blender.ts`**

`skeleton.ts`:
```ts
import raw from '@arena/blender-kit/skeleton.json';
import type { V3 } from './math';

export interface BoneSpec {
  name: string;
  parent: string | null;
  head: number[];
  tail: number[];
  deform: boolean;
  movable?: boolean;
}
export const SKELETON = raw as { id: string; bones: BoneSpec[] };

/** Blender（Z 向上，左手 +Y）→ glTF（Y 向上） */
export const toGltf = (v: readonly number[]): V3 => [v[0]!, v[2]!, -v[1]!];
```

`blender.ts`:
```ts
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const KIT_DIR = fileURLToPath(new URL('../../blender-kit/', import.meta.url));
export const KIT_TESTS = fileURLToPath(new URL('../../blender-kit/tests/run.py', import.meta.url));
export const BLENDER_CANDIDATES = [
  'E:/webgame/tools/blender-4.5.10-windows-x64/blender.exe',
  'D:/Programs/Blender/blender-4.5.9-windows-x64/blender.exe',
];

/** 设置了 ARENA_BLENDER 就只认它（不存在则返回 null）；否则依次尝试已知路径 */
export function findBlender(): string | null {
  const env = process.env.ARENA_BLENDER;
  if (env) return existsSync(env) ? env : null;
  return BLENDER_CANDIDATES.find(p => existsSync(p)) ?? null;
}

export function runBlender(bin: string, args: string[], timeoutMs = 600_000): { status: number; stdout: string; stderr: string } {
  const r = spawnSync(bin, ['-b', '--factory-startup', '--python-exit-code', '1', ...args], {
    encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
```

`math.ts` 在 Task 6 才写，这里先建一个只含类型的版本，Task 6 会整体替换它：
```ts
export type V3 = [number, number, number];
export type Q = [number, number, number, number];
```

- [ ] **Step 6: 运行 Node 测试，确认通过**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS（P0a 的 120 个测试，加上新增的 4 个）。

- [ ] **Step 7: 写 Python 端的失败测试和测试入口**

`packages/blender-kit/tests/run.py`:
```python
"""在 Blender 内运行 arena_kit 的全部单元测试：blender -b --factory-startup --python-exit-code 1 --python tests/run.py"""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

suite = unittest.defaultTestLoader.discover(HERE, pattern='test_*.py')
result = unittest.TextTestRunner(verbosity=2).run(suite)
sys.exit(0 if result.wasSuccessful() else 1)
```

`packages/blender-kit/tests/test_skeleton.py`:
```python
import unittest

import bpy
import arena_kit as kit


class SkeletonTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def test_all_bones_created_with_parents_and_heads(self):
        bones = self.obj.data.bones
        self.assertEqual(sorted(b.name for b in bones), sorted(kit.BONE_NAMES))
        for spec in kit.SKELETON['bones']:
            b = bones[spec['name']]
            self.assertEqual(b.parent.name if b.parent else None, spec['parent'])
            for got, want in zip(b.head_local, spec['head']):
                self.assertAlmostEqual(got, want, places=5)

    def test_scene_runs_at_60_fps(self):
        self.assertEqual(bpy.context.scene.render.fps, 60)

    def test_weapon_tip_moves_along_weapon(self):
        kit.set_weapon_tip('R', 1.0)
        self.assertAlmostEqual(self.obj.data.bones['weapon_R_tip'].head_local.x, 1.0, places=4)

    def test_weapon_tip_rejects_bad_length_and_side(self):
        with self.assertRaises(ValueError):
            kit.set_weapon_tip('R', 3.0)
        with self.assertRaises(ValueError):
            kit.set_weapon_tip('X', 0.5)

    def test_armature_requires_new_fighter(self):
        kit.reset()
        with self.assertRaises(RuntimeError):
            kit.armature()
```

`packages/bake/test/integration/kit.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { findBlender, runBlender, KIT_TESTS } from '../../src/blender';

const blender = findBlender();

describe.skipIf(!blender)('arena_kit（在 Blender 4.5 内运行）', () => {
  it('Python 单元测试全部通过', () => {
    const r = runBlender(blender!, ['--python', KIT_TESTS]);
    expect(r.status, (r.stdout + r.stderr).slice(-4000)).toBe(0);
  });
});
```

- [ ] **Step 8: 运行，确认失败**

Run: `pnpm test:blender`
Expected: FAIL。输出里有 `ModuleNotFoundError: No module named 'arena_kit'`，退出码不为 0。

- [ ] **Step 9: 写 `arena_kit` 的状态、骨架和入口**

`packages/blender-kit/arena_kit/state.py`:
```python
"""一次构建内的全局状态。reset() 时清零。"""
STATE = {'parts': 0, 'default_body': False}


def reset_state():
    STATE['parts'] = 0
    STATE['default_body'] = False
```

`packages/blender-kit/arena_kit/skeleton.py`:
```python
import json
import os

import bpy
from mathutils import Vector

from .state import reset_state

KIT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(KIT_DIR, 'skeleton.json'), encoding='utf-8') as fh:
    SKELETON = json.load(fh)
ARMATURE = 'Armature'
BONE_NAMES = [b['name'] for b in SKELETON['bones']]


def reset():
    """清空为空场景，60 fps，并清零构建状态。"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 60
    scene.render.fps_base = 1.0
    scene.frame_start = 1
    reset_state()


def new_fighter():
    """按 skeleton.json 创建锁定的标准骨架，返回骨架物体。"""
    arm = bpy.data.armatures.new(ARMATURE)
    obj = bpy.data.objects.new(ARMATURE, arm)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for b in SKELETON['bones']:
        eb = arm.edit_bones.new(b['name'])
        eb.head = Vector(b['head'])
        eb.tail = Vector(b['tail'])
        eb.roll = 0.0
        eb.use_deform = b['deform']
        if b['parent']:
            eb.parent = arm.edit_bones[b['parent']]
            eb.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return obj


def armature():
    obj = bpy.data.objects.get(ARMATURE)
    if obj is None:
        raise RuntimeError('标准骨架不存在：请先调用 new_fighter()')
    return obj


def set_weapon_tip(side, length):
    """把 weapon_<side>_tip 沿武器方向放到 length 米处（0.02–1.6）。"""
    if side not in ('L', 'R'):
        raise ValueError("side 必须是 'L' 或 'R'")
    if not 0.02 <= length <= 1.6:
        raise ValueError('武器长度必须在 0.02–1.6 m 之间')
    obj = armature()
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bones = obj.data.edit_bones
    weapon = bones['weapon_' + side]
    tip = bones['weapon_%s_tip' % side]
    d = (weapon.tail - weapon.head).normalized()
    tip.head = weapon.head + d * length
    tip.tail = tip.head + d * 0.04
    bpy.ops.object.mode_set(mode='OBJECT')
```

`packages/blender-kit/arena_kit/__init__.py`:
```python
"""arena_kit：Agent 格斗台的 Blender 角色制作辅助库（Blender 4.5 LTS）。"""
from .state import STATE
from .skeleton import SKELETON, BONE_NAMES, reset, new_fighter, armature, set_weapon_tip
```

- [ ] **Step 10: 运行 Blender 集成测试，确认通过**

Run: `pnpm test:blender`
Expected: PASS。输出里 `test_skeleton` 的 5 个用例都是 `ok`。

- [ ] **Step 11: 提交**

```bash
git add -A
git commit -m "feat(blender-kit,bake): standard skeleton, blender runner and python test harness

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: 部件与材质（`arena_kit.parts`）

**Files:**
- Create: `packages/blender-kit/arena_kit/parts.py`
- Modify: `packages/blender-kit/arena_kit/__init__.py`
- Test: `packages/blender-kit/tests/test_parts.py`

**Interfaces:**
- Consumes: `armature()`、`STATE`
- Produces:
  - `material(name, color=(0.8,0.8,0.8), alpha=1.0, metallic=0.0, roughness=0.5, emissive=(0,0,0), emissive_strength=0.0) -> Material`
  - `add_part(bone, shape, size, offset=(0,0,0), rotation=(0,0,0), material=None, name=None, segments=16, profile=None, depth=0.05) -> Object`：计入 `STATE['parts']`
  - `make_part(...)`：参数同 `add_part`，但不计数，供默认人偶使用
  - 形状与参数：
    - `box (sx,sy,sz)`、`sphere (rx,ry,rz)`：全尺寸或半径
    - `cylinder / cone (r,h)`、`capsule (r,length)`：沿 Z 轴，以原点为中心
    - `torus (R,r)`：在 XY 平面
    - `lathe`：`profile=[(r,z),…]`，绕 Z 轴旋转成形
    - `extrude`：`profile=[(x,z),…]` 在 XZ 平面，沿 Y 方向厚度为 `depth`
  - `offset` 和 `rotation` 都按骨架（世界）轴向，以骨骼头部为基准；`rotation` 是 XYZ 欧拉角，单位度。

- [ ] **Step 1: 写失败测试**

`packages/blender-kit/tests/test_parts.py`:
```python
import unittest

import arena_kit as kit


class PartsTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_all_eight_shapes_build_meshes(self):
        shapes = [
            ('box', (0.2, 0.1, 0.3), {}),
            ('sphere', (0.1, 0.1, 0.1), {}),
            ('cylinder', (0.05, 0.2), {}),
            ('cone', (0.05, 0.2), {}),
            ('capsule', (0.05, 0.3), {}),
            ('torus', (0.1, 0.02), {}),
            ('lathe', None, {'profile': [(0.0, 0.0), (0.1, 0.05), (0.05, 0.2)]}),
            ('extrude', None, {'profile': [(0.0, 0.0), (0.2, 0.0), (0.1, 0.15)], 'depth': 0.02}),
        ]
        for shape, size, kw in shapes:
            part = kit.add_part('chest', shape, size, **kw)
            self.assertGreater(len(part.data.polygons), 0, shape)
        self.assertEqual(kit.STATE['parts'], 8)

    def test_part_is_parented_to_bone_at_head_plus_offset(self):
        part = kit.add_part('hand_R', 'box', (0.05, 0.05, 0.05), offset=(0.1, 0, 0))
        self.assertEqual(part.parent_type, 'BONE')
        self.assertEqual(part.parent_bone, 'hand_R')
        loc = part.matrix_world.translation
        self.assertAlmostEqual(loc.x, 0.1, places=4)
        self.assertAlmostEqual(loc.y, -0.18, places=4)
        self.assertAlmostEqual(loc.z, 0.86, places=4)

    def test_unknown_bone_shape_or_bad_profile_rejected(self):
        with self.assertRaises(ValueError):
            kit.add_part('tail', 'box', (1, 1, 1))
        with self.assertRaises(ValueError):
            kit.add_part('chest', 'blob', (1, 1, 1))
        with self.assertRaises(ValueError):
            kit.add_part('chest', 'lathe', None, profile=[(0.1, 0.0)])
        with self.assertRaises(ValueError):
            kit.add_part('chest', 'box', (1, 1))

    def test_make_part_does_not_count(self):
        kit.make_part('chest', 'box', (0.1, 0.1, 0.1))
        self.assertEqual(kit.STATE['parts'], 0)

    def test_material_sets_principled_inputs(self):
        m = kit.material('glass', color=(0.2, 0.4, 0.6), alpha=0.5, metallic=0.3)
        bsdf = m.node_tree.nodes['Principled BSDF']
        self.assertAlmostEqual(bsdf.inputs['Alpha'].default_value, 0.5)
        self.assertAlmostEqual(bsdf.inputs['Metallic'].default_value, 0.3)
        self.assertAlmostEqual(bsdf.inputs['Base Color'].default_value[2], 0.6)
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test:blender`
Expected: FAIL。`test_parts` 报 `AttributeError: module 'arena_kit' has no attribute 'add_part'`。

- [ ] **Step 3: 写 `parts.py`**

```python
import math

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

from .skeleton import armature
from .state import STATE

SHAPES = ('box', 'sphere', 'cylinder', 'cone', 'capsule', 'torus', 'lathe', 'extrude')


def material(name, color=(0.8, 0.8, 0.8), alpha=1.0, metallic=0.0, roughness=0.5,
             emissive=(0.0, 0.0, 0.0), emissive_strength=0.0):
    """只用 glTF 能导出的 Principled BSDF 参数。"""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs['Alpha'].default_value = alpha
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Emission Color'].default_value = (emissive[0], emissive[1], emissive[2], 1.0)
    bsdf.inputs['Emission Strength'].default_value = emissive_strength
    if alpha < 1.0:
        m.surface_render_method = 'BLENDED'
    return m


def _need(size, n, shape):
    if size is None or len(size) != n:
        raise ValueError('%s 的 size 需要 %d 个数' % (shape, n))


def _sphere(bm, r, segments, z=0.0):
    res = bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=max(4, segments // 2), radius=r)
    if z:
        bmesh.ops.translate(bm, vec=(0.0, 0.0, z), verts=res['verts'])
    return res['verts']


def _shape(shape, size, segments, profile, depth):
    if shape not in SHAPES:
        raise ValueError('未知形状 %s，可选：%s' % (shape, ', '.join(SHAPES)))
    bm = bmesh.new()
    if shape == 'box':
        _need(size, 3, shape)
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    elif shape == 'sphere':
        _need(size, 3, shape)
        _sphere(bm, 1.0, segments)
        bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    elif shape in ('cylinder', 'cone'):
        _need(size, 2, shape)
        r, h = size
        bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=r,
                              radius2=r if shape == 'cylinder' else 0.0, depth=h)
    elif shape == 'capsule':
        _need(size, 2, shape)
        r, length = size
        bmesh.ops.create_cone(bm, cap_ends=False, segments=segments, radius1=r, radius2=r, depth=length)
        _sphere(bm, r, segments, -length / 2)
        _sphere(bm, r, segments, length / 2)
    elif shape == 'torus':
        _need(size, 2, shape)
        big, small = size
        n2 = max(6, segments // 2)
        rows = []
        for i in range(segments):
            a = 2 * math.pi * i / segments
            row = []
            for j in range(n2):
                b = 2 * math.pi * j / n2
                rr = big + small * math.cos(b)
                row.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), small * math.sin(b))))
            rows.append(row)
        for i in range(segments):
            for j in range(n2):
                i2, j2 = (i + 1) % segments, (j + 1) % n2
                bm.faces.new((rows[i][j], rows[i2][j], rows[i2][j2], rows[i][j2]))
    elif shape == 'lathe':
        if not profile or len(profile) < 2:
            raise ValueError('lathe 需要至少 2 个 (半径, 高度) 轮廓点')
        verts = [bm.verts.new((r, 0.0, z)) for r, z in profile]
        edges = [bm.edges.new((verts[k], verts[k + 1])) for k in range(len(verts) - 1)]
        bmesh.ops.spin(bm, geom=verts + edges, cent=(0.0, 0.0, 0.0), axis=(0.0, 0.0, 1.0),
                       dvec=(0.0, 0.0, 0.0), angle=2 * math.pi, steps=segments, use_duplicate=False)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    elif shape == 'extrude':
        if not profile or len(profile) < 3:
            raise ValueError('extrude 需要至少 3 个 (x, z) 轮廓点')
        face = bm.faces.new([bm.verts.new((x, -depth / 2, z)) for x, z in profile])
        res = bmesh.ops.extrude_face_region(bm, geom=[face])
        moved = [g for g in res['geom'] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, vec=(0.0, depth, 0.0), verts=moved)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_part(bone, shape, size, offset=(0, 0, 0), rotation=(0, 0, 0), material=None, name=None,
              segments=16, profile=None, depth=0.05):
    """创建一个挂在骨骼上的部件（不计入作者部件数）。"""
    obj = armature()
    if bone not in obj.data.bones:
        raise ValueError('未知骨骼 %s' % bone)
    bm = _shape(shape, size, segments, profile, depth)
    mesh = bpy.data.meshes.new(name or 'part_%s_%s' % (bone, shape))
    bm.to_mesh(mesh)
    bm.free()
    if material is not None:
        mesh.materials.append(material)
    part = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.scene.collection.objects.link(part)
    head = obj.matrix_world @ obj.data.bones[bone].head_local
    rot = Euler([math.radians(a) for a in rotation], 'XYZ').to_matrix().to_4x4()
    part.parent = obj
    part.parent_type = 'BONE'
    part.parent_bone = bone
    bpy.context.view_layer.update()
    part.matrix_world = Matrix.Translation(head + Vector(offset)) @ rot
    return part


def add_part(bone, shape, size, offset=(0, 0, 0), rotation=(0, 0, 0), material=None, name=None,
             segments=16, profile=None, depth=0.05):
    """作者部件：挂在 bone 上，offset 按骨架轴向从骨骼头部量起。"""
    part = make_part(bone, shape, size, offset, rotation, material, name, segments, profile, depth)
    STATE['parts'] += 1
    return part
```

- [ ] **Step 4: 导出 API**

在 `packages/blender-kit/arena_kit/__init__.py` 末尾追加：
```python
from .parts import SHAPES, material, add_part, make_part
```

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm test:blender`
Expected: PASS。`test_parts` 的 5 个用例和 `test_skeleton` 的 5 个用例都是 `ok`。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "feat(blender-kit): parts with eight shapes and principled materials

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: 语义关节角与动作（`arena_kit.pose`）

**Files:**
- Create: `packages/blender-kit/arena_kit/pose.py`
- Modify: `packages/blender-kit/arena_kit/__init__.py`
- Test: `packages/blender-kit/tests/test_pose.py`

**Interfaces:**
- Consumes: `armature()`、`BONE_NAMES`
- Produces:
  - `local_rotation(bone, pitch=0, yaw=0, roll=0) -> Quaternion`
    - `pitch`：在侧视平面（XZ）内转动，正值让骨骼末端向前（+X）摆；水平骨骼（脚）取正值时末端上抬。
    - `yaw`：绕骨架 Z 轴转动。
    - `roll`：绕骨骼自身轴转动。
    - 所有角度都相对父骨骼，单位度。
  - `apply_pose(obj, pose: dict)`：`pose` 形如 `{骨骼: {'pitch','yaw','roll','loc'}}`，`loc` 是骨架轴向的位移（米）。**没写到的骨骼回到静止姿态。**
  - `make_action(name, length, keys, active=None, spawn=None) -> Action`
    - `keys = [(帧, pose), …]`；
    - `active = (开始帧, 结束帧)` 写成 `active_start` 和 `active_end` 标记；
    - `spawn` 写成 `spawn` 标记；
    - 每个动作挂一条同名 NLA 轨道，并关闭 NLA 求值（`use_nla = False`），避免影响后续摆姿势。

- [ ] **Step 1: 写失败测试**

`packages/blender-kit/tests/test_pose.py`:
```python
import unittest

import bpy
import arena_kit as kit


class PoseTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def head_of(self, name):
        bpy.context.view_layer.update()
        return self.obj.pose.bones[name].head

    def test_pitch_swings_arm_forward(self):
        kit.apply_pose(self.obj, {'upperArm_R': {'pitch': 90}})
        t = self.head_of('hand_R_tip')
        self.assertAlmostEqual(t.x, 0.68, places=3)
        self.assertAlmostEqual(t.y, -0.18, places=3)
        self.assertAlmostEqual(t.z, 1.42, places=3)

    def test_pitch_leans_spine_forward(self):
        kit.apply_pose(self.obj, {'spine': {'pitch': 90}})
        self.assertGreater(self.head_of('head_tip').x, 0.5)

    def test_child_pitch_is_relative_to_parent(self):
        # 上臂前举 90°，前臂再折 90°：前臂竖直向上，指尖在肘部正上方 0.38 m
        kit.apply_pose(self.obj, {'upperArm_R': {'pitch': 90}, 'foreArm_R': {'pitch': 90}})
        t = self.head_of('hand_R_tip')
        self.assertAlmostEqual(t.x, 0.30, places=3)
        self.assertAlmostEqual(t.z, 1.80, places=3)

    def test_loc_moves_pelvis_in_armature_axes(self):
        kit.apply_pose(self.obj, {'pelvis': {'loc': (0.0, 0.0, -0.3)}})
        self.assertAlmostEqual(self.head_of('pelvis').z, 0.65, places=3)

    def test_unmentioned_bones_return_to_rest(self):
        kit.apply_pose(self.obj, {'upperArm_R': {'pitch': 90}})
        kit.apply_pose(self.obj, {})
        self.assertAlmostEqual(self.head_of('hand_R_tip').x, 0.0, places=4)

    def test_unknown_bone_or_key_rejected(self):
        with self.assertRaises(ValueError):
            kit.apply_pose(self.obj, {'tail': {'pitch': 10}})
        with self.assertRaises(ValueError):
            kit.apply_pose(self.obj, {'head': {'tilt': 10}})

    def test_make_action_records_range_markers_and_track(self):
        act = kit.make_action('move_5L', 30, [(1, {}), (12, {'upperArm_R': {'pitch': 90}}), (30, {})], active=(12, 14))
        self.assertEqual(tuple(act.frame_range), (1.0, 30.0))
        self.assertEqual({m.name: m.frame for m in act.pose_markers}, {'active_start': 12, 'active_end': 14})
        self.assertIsNone(self.obj.animation_data.action)
        self.assertIn('move_5L', [t.name for t in self.obj.animation_data.nla_tracks])
        self.assertFalse(self.obj.animation_data.use_nla)

    def test_make_action_validates_input(self):
        with self.assertRaises(ValueError):
            kit.make_action('bad1', 10, [(1, {})], active=(9, 12))
        with self.assertRaises(ValueError):
            kit.make_action('bad2', 10, [(11, {})])
        kit.make_action('dup', 10, [(1, {})])
        with self.assertRaises(ValueError):
            kit.make_action('dup', 10, [(1, {})])
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test:blender`
Expected: FAIL。`test_pose` 报 `AttributeError: module 'arena_kit' has no attribute 'apply_pose'`。

- [ ] **Step 3: 写 `pose.py`**

```python
import math

import bpy
from mathutils import Quaternion, Vector

from .skeleton import armature

FORWARD = Vector((1.0, 0.0, 0.0))
UP = Vector((0.0, 0.0, 1.0))
POSE_KEYS = ('pitch', 'yaw', 'roll', 'loc')


def _pitch_axis(bone):
    """让"正 pitch = 末端向前摆"的转轴；水平骨骼退化时取 -Y（正值末端上抬）。"""
    d = (bone.tail_local - bone.head_local).normalized()
    axis = d.cross(FORWARD)
    return axis.normalized() if axis.length > 1e-6 else Vector((0.0, -1.0, 0.0))


def local_rotation(bone, pitch=0.0, yaw=0.0, roll=0.0):
    """把骨架轴向的语义角度换成 pose bone 的局部四元数（相对父骨骼）。"""
    d = (bone.tail_local - bone.head_local).normalized()
    r = (Quaternion(UP, math.radians(yaw))
         @ Quaternion(_pitch_axis(bone), math.radians(pitch))
         @ Quaternion(d, math.radians(roll)))
    rest = bone.matrix_local.to_quaternion()
    return rest.inverted() @ r @ rest


def apply_pose(obj, pose):
    """设置整套姿势；pose 里没提到的骨骼回到静止姿态。"""
    for name, spec in pose.items():
        if name not in obj.pose.bones:
            raise ValueError('未知骨骼 %s' % name)
        bad = [k for k in spec if k not in POSE_KEYS]
        if bad:
            raise ValueError('骨骼 %s 的未知参数 %s，可用：%s' % (name, bad, POSE_KEYS))
    for pb in obj.pose.bones:
        spec = pose.get(pb.name, {})
        bone = obj.data.bones[pb.name]
        pb.rotation_quaternion = local_rotation(bone, spec.get('pitch', 0.0), spec.get('yaw', 0.0), spec.get('roll', 0.0))
        pb.location = bone.matrix_local.to_quaternion().inverted() @ Vector(spec.get('loc', (0.0, 0.0, 0.0)))


def make_action(name, length, keys, active=None, spawn=None):
    """创建动作：帧 1..length（60 fps），每个关键帧给出整套姿势。"""
    if bpy.data.actions.get(name) is not None:
        raise ValueError('动作 %s 已存在' % name)
    if length < 2:
        raise ValueError('动作至少 2 帧')
    for frame, _ in keys:
        if not 1 <= frame <= length:
            raise ValueError('关键帧 %d 超出 1..%d' % (frame, length))
    if active is not None:
        a0, a1 = active
        if not 1 < a0 <= a1 <= length:
            raise ValueError('active 必须满足 1 < 开始 ≤ 结束 ≤ %d' % length)
    if spawn is not None and not 1 <= spawn <= length:
        raise ValueError('spawn 必须在 1..%d' % length)
    obj = armature()
    if obj.animation_data is None:
        obj.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    act.use_frame_range = True
    act.frame_start = 1
    act.frame_end = length
    obj.animation_data.use_nla = False
    obj.animation_data.action = act
    for frame, pose in sorted(keys, key=lambda k: k[0]):
        apply_pose(obj, pose)
        for pb in obj.pose.bones:
            pb.keyframe_insert('rotation_quaternion', frame=frame, group=pb.name)
            pb.keyframe_insert('location', frame=frame, group=pb.name)
    if active is not None:
        act.pose_markers.new('active_start').frame = active[0]
        act.pose_markers.new('active_end').frame = active[1]
    if spawn is not None:
        act.pose_markers.new('spawn').frame = spawn
    track = obj.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 1, act)
    obj.animation_data.action = None
    obj.animation_data.use_nla = False
    apply_pose(obj, {})
    return act
```

- [ ] **Step 4: 导出 API**

在 `packages/blender-kit/arena_kit/__init__.py` 末尾追加：
```python
from .pose import local_rotation, apply_pose, make_action
```

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm test:blender`
Expected: PASS，`test_pose` 的 8 个用例都是 `ok`。

如果 `test_pitch_swings_arm_forward` 失败，`x ≈ -0.68`，说明 pitch 的方向反了。检查 `_pitch_axis` 是否用了 `d.cross(FORWARD)`（不能是 `FORWARD.cross(d)`）。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "feat(blender-kit): semantic pitch/yaw/roll poses and marked actions

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 默认通用动作、默认人偶、导出和构建入口

**Files:**
- Create: `packages/blender-kit/arena_kit/defaults.py`, `packages/blender-kit/arena_kit/export.py`, `packages/blender-kit/run_build.py`
- Modify: `packages/blender-kit/arena_kit/__init__.py`
- Test: `packages/blender-kit/tests/test_export.py`

**Interfaces:**
- Consumes: `make_action`、`make_part`、`material`、`STATE`、`SKELETON`
- Produces:
  - `COMMON`：15 个通用动作名
  - `DEFAULT_ACTIONS: dict[name, (length, keys)]`
  - `STANCE`、`CROUCH`：姿势 dict
  - `pose_with(base, **over) -> dict`：在一套姿势上替换个别骨骼
  - `use_default_body()`
  - `finalize() -> list[str]`：补齐缺失的通用动作，返回实际用了默认版本的动作名；作者没做任何部件时自动套上默认人偶
  - `export(out_dir) -> dict`：写出 `fighter.glb` 和 `anim.json`，返回 meta
  - `anim.json` 格式：`{ fps: 60, skeleton, blender, defaultBody, defaults: [...], parts, actions: { 名: { start, end, markers: {名: 帧} } } }`
  - `run_build.py` 用法：`blender -b --factory-startup --python-exit-code 1 --python run_build.py -- <角色目录> <输出目录>`。成功时标准输出里有一行 `ARENA_BUILD_OK {...}`。

- [ ] **Step 1: 写失败测试**

`packages/blender-kit/tests/test_export.py`:
```python
import json
import os
import shutil
import tempfile
import unittest

import arena_kit as kit


class ExportTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()
        self.out = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.out, ignore_errors=True)

    def test_empty_fighter_gets_all_defaults_and_default_body(self):
        meta = kit.export(self.out)
        self.assertEqual(sorted(meta['defaults']), sorted(kit.COMMON))
        self.assertTrue(meta['defaultBody'])
        self.assertEqual(meta['parts'], 0)
        self.assertGreater(os.path.getsize(os.path.join(self.out, 'fighter.glb')), 1000)
        with open(os.path.join(self.out, 'anim.json'), encoding='utf-8') as fh:
            saved = json.load(fh)
        self.assertEqual(saved['fps'], 60)
        self.assertEqual(saved['skeleton'], 'arena-humanoid-1')
        self.assertEqual(saved['actions']['idle']['start'], 1)

    def test_author_actions_and_parts_are_kept(self):
        kit.add_part('chest', 'box', (0.3, 0.2, 0.3))
        kit.make_action('idle', 20, [(1, kit.STANCE), (20, kit.STANCE)])
        kit.make_action('move_5L', 30, [(1, {}), (12, {'upperArm_R': {'pitch': 90}}), (30, {})], active=(12, 14))
        meta = kit.export(self.out)
        self.assertNotIn('idle', meta['defaults'])
        self.assertEqual(len(meta['defaults']), 14)
        self.assertFalse(meta['defaultBody'])
        self.assertEqual(meta['parts'], 1)
        self.assertEqual(meta['actions']['move_5L'], {'start': 1, 'end': 30, 'markers': {'active_end': 14, 'active_start': 12}})

    def test_pose_with_replaces_only_named_bones(self):
        p = kit.pose_with(kit.STANCE, upperArm_R={'pitch': 90})
        self.assertEqual(p['upperArm_R'], {'pitch': 90})
        self.assertEqual(p['foreArm_R'], kit.STANCE['foreArm_R'])
        self.assertIsNot(p['foreArm_R'], kit.STANCE['foreArm_R'])

    def test_every_default_action_is_well_formed(self):
        self.assertEqual(sorted(kit.DEFAULT_ACTIONS), sorted(kit.COMMON))
        for name, (length, keys) in kit.DEFAULT_ACTIONS.items():
            self.assertEqual(keys[0][0], 1, name)
            self.assertTrue(all(1 <= f <= length for f, _ in keys), name)
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test:blender`
Expected: FAIL。`test_export` 报 `AttributeError: module 'arena_kit' has no attribute 'export'`。

- [ ] **Step 3: 写 `defaults.py`**

```python
from .parts import make_part, material
from .state import STATE

COMMON = ['idle', 'walk_f', 'walk_b', 'crouch', 'jump', 'dash_f', 'dash_b', 'block_stand', 'block_crouch',
          'hitstun', 'knockdown', 'wakeup', 'throw', 'thrown', 'win']


def pose_with(base, **over):
    """复制一套姿势，并整体替换 over 中列出的骨骼。"""
    out = {k: dict(v) for k, v in base.items()}
    for k, v in over.items():
        out[k] = dict(v)
    return out


ARMS_GUARD = {'upperArm_R': {'pitch': 35}, 'foreArm_R': {'pitch': 95},
              'upperArm_L': {'pitch': 20}, 'foreArm_L': {'pitch': 100}}
STANCE = pose_with(ARMS_GUARD,
                   thigh_L={'pitch': 20}, shin_L={'pitch': -30},
                   thigh_R={'pitch': -10}, shin_R={'pitch': -15},
                   pelvis={'loc': (0.0, 0.0, -0.04)})
CROUCH = pose_with(ARMS_GUARD,
                   pelvis={'loc': (0.0, 0.0, -0.35)}, spine={'pitch': 15},
                   thigh_L={'pitch': 75}, shin_L={'pitch': -120},
                   thigh_R={'pitch': 60}, shin_R={'pitch': -110})
_BLOCK_ARMS = {'upperArm_R': {'pitch': 60}, 'foreArm_R': {'pitch': 110},
               'upperArm_L': {'pitch': 55}, 'foreArm_L': {'pitch': 115}}
BLOCK = pose_with(STANCE, **_BLOCK_ARMS)
BLOCK_LOW = pose_with(CROUCH, **_BLOCK_ARMS)
HURT = pose_with(STANCE, spine={'pitch': -20}, head={'pitch': -15}, upperArm_R={'pitch': 10}, upperArm_L={'pitch': 5})
DOWN = {'pelvis': {'pitch': -85, 'loc': (0.0, 0.0, -0.8)}, 'upperArm_R': {'pitch': 30}, 'upperArm_L': {'pitch': 30}}
TUCK = pose_with(ARMS_GUARD, thigh_L={'pitch': 80}, shin_L={'pitch': -110}, thigh_R={'pitch': 60}, shin_R={'pitch': -100})
REACH = pose_with(STANCE, upperArm_R={'pitch': 85}, foreArm_R={'pitch': 0}, upperArm_L={'pitch': 85}, foreArm_L={'pitch': 0})
PULL = pose_with(STANCE, spine={'pitch': -10}, upperArm_R={'pitch': 30}, foreArm_R={'pitch': 60}, upperArm_L={'pitch': 30}, foreArm_L={'pitch': 60})
WIN = pose_with(STANCE, upperArm_R={'pitch': 170}, foreArm_R={'pitch': 0}, head={'pitch': -10})


def _stride(deg):
    return pose_with(ARMS_GUARD, thigh_L={'pitch': deg}, shin_L={'pitch': -20},
                     thigh_R={'pitch': -deg}, shin_R={'pitch': -20})


def _lean(deg):
    return pose_with(STANCE, spine={'pitch': deg}, chest={'pitch': deg / 2})


DEFAULT_ACTIONS = {
    'idle': (60, [(1, STANCE), (30, pose_with(STANCE, chest={'pitch': 3})), (60, STANCE)]),
    'walk_f': (30, [(1, _stride(20)), (15, _stride(-20)), (30, _stride(20))]),
    'walk_b': (30, [(1, _stride(-20)), (15, _stride(20)), (30, _stride(-20))]),
    'crouch': (20, [(1, CROUCH), (20, CROUCH)]),
    'jump': (30, [(1, TUCK), (30, TUCK)]),
    'dash_f': (18, [(1, _lean(15)), (18, _lean(15))]),
    'dash_b': (20, [(1, _lean(-15)), (20, _lean(-15))]),
    'block_stand': (10, [(1, BLOCK), (10, BLOCK)]),
    'block_crouch': (10, [(1, BLOCK_LOW), (10, BLOCK_LOW)]),
    'hitstun': (20, [(1, HURT), (20, STANCE)]),
    'knockdown': (40, [(1, HURT), (10, DOWN), (40, DOWN)]),
    'wakeup': (20, [(1, DOWN), (20, STANCE)]),
    'throw': (30, [(1, STANCE), (8, REACH), (20, PULL), (30, STANCE)]),
    'thrown': (30, [(1, HURT), (30, HURT)]),
    'win': (60, [(1, STANCE), (20, WIN), (60, WIN)]),
}

# 默认人偶：(骨骼, 形状, 尺寸, 偏移)
_BODY = [
    ('pelvis', 'box', (0.30, 0.22, 0.16), (0.0, 0.0, 0.04)),
    ('spine', 'box', (0.26, 0.20, 0.20), (0.0, 0.0, 0.10)),
    ('chest', 'box', (0.34, 0.24, 0.22), (0.0, 0.0, 0.10)),
    ('neck', 'cylinder', (0.05, 0.10), (0.0, 0.0, 0.05)),
    ('head', 'sphere', (0.11, 0.10, 0.12), (0.0, 0.0, 0.10)),
]
for _s in ('L', 'R'):
    _BODY += [
        ('upperArm_' + _s, 'capsule', (0.05, 0.25), (0.0, 0.0, -0.15)),
        ('foreArm_' + _s, 'capsule', (0.045, 0.20), (0.0, 0.0, -0.13)),
        ('hand_' + _s, 'box', (0.06, 0.08, 0.09), (0.0, 0.0, -0.05)),
        ('thigh_' + _s, 'capsule', (0.07, 0.30), (0.0, 0.0, -0.215)),
        ('shin_' + _s, 'capsule', (0.055, 0.30), (0.0, 0.0, -0.21)),
        ('foot_' + _s, 'box', (0.16, 0.08, 0.05), (0.07, 0.0, -0.05)),
    ]


def use_default_body():
    """套上默认人偶（灰色几何体），并标记"未自制外形"。"""
    grey = material('default_body', color=(0.55, 0.56, 0.6), roughness=0.7)
    for bone, shape, size, offset in _BODY:
        make_part(bone, shape, size, offset=offset, material=grey, name='default_%s' % bone)
    STATE['default_body'] = True
```

- [ ] **Step 4: 写 `export.py`**

```python
import json
import os

import bpy

from .defaults import COMMON, DEFAULT_ACTIONS, use_default_body
from .pose import make_action
from .skeleton import SKELETON, armature
from .state import STATE


def finalize():
    """补齐通用动作；作者没有任何部件时套默认人偶。返回用了默认版本的动作名。"""
    used = []
    for name in COMMON:
        if bpy.data.actions.get(name) is None:
            length, keys = DEFAULT_ACTIONS[name]
            make_action(name, length, keys)
            used.append(name)
    if STATE['parts'] == 0 and not STATE['default_body']:
        use_default_body()
    return used


def export(out_dir):
    """写出 fighter.glb 和 anim.json（动作帧范围与标记），返回 meta。"""
    os.makedirs(out_dir, exist_ok=True)
    used = finalize()
    obj = armature()
    obj.animation_data.use_nla = True
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(out_dir, 'fighter.glb'), export_format='GLB', use_selection=False,
        export_yup=True, export_apply=False, export_animations=True, export_animation_mode='ACTIONS',
        export_force_sampling=True, export_frame_step=1, export_anim_slide_to_zero=True,
        export_optimize_animation_size=False, export_def_bones=False, export_skins=True,
        export_morph=False, export_cameras=False, export_lights=False, export_extras=False)
    obj.animation_data.use_nla = False
    actions = {}
    for act in bpy.data.actions:
        actions[act.name] = {
            'start': int(act.frame_range[0]),
            'end': int(act.frame_range[1]),
            'markers': {m.name: int(m.frame) for m in act.pose_markers},
        }
    meta = {
        'fps': 60,
        'skeleton': SKELETON['id'],
        'blender': bpy.app.version_string,
        'defaultBody': STATE['default_body'],
        'defaults': used,
        'parts': STATE['parts'],
        'actions': actions,
    }
    with open(os.path.join(out_dir, 'anim.json'), 'w', encoding='utf-8') as fh:
        json.dump(meta, fh, indent=2, sort_keys=True, ensure_ascii=False)
    return meta
```

- [ ] **Step 5: 写 `run_build.py`，并导出 API**

`packages/blender-kit/run_build.py`:
```python
"""Blender 构建入口：在干净场景里建标准骨架，执行角色的 build.py，再导出。

用法：blender -b --factory-startup --python-exit-code 1 --python run_build.py -- <角色目录> <输出目录>
"""
import json
import os
import runpy
import sys

KIT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, KIT)

import bpy  # noqa: E402
import arena_kit as kit  # noqa: E402


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(argv) != 2:
        raise SystemExit('用法: blender -b --python run_build.py -- <角色目录> <输出目录>')
    fighter_dir, out_dir = argv
    if tuple(bpy.app.version[:2]) != (4, 5):
        raise SystemExit('需要 Blender 4.5 LTS，当前为 ' + bpy.app.version_string)
    kit.reset()
    kit.new_fighter()
    runpy.run_path(os.path.join(fighter_dir, 'build.py'), init_globals={'kit': kit}, run_name='__arena_build__')
    meta = kit.export(out_dir)
    print('ARENA_BUILD_OK ' + json.dumps({'defaults': meta['defaults'], 'defaultBody': meta['defaultBody']}))


main()
```

在 `packages/blender-kit/arena_kit/__init__.py` 末尾追加：
```python
from .defaults import COMMON, DEFAULT_ACTIONS, STANCE, CROUCH, pose_with, use_default_body
from .export import finalize, export
```

- [ ] **Step 6: 运行，确认通过**

Run: `pnpm test:blender`
Expected: PASS，`test_export` 的 4 个用例都是 `ok`，前三个测试文件依然全部通过。

- [ ] **Step 7: 提交**

```bash
git add -A
git commit -m "feat(blender-kit): default actions and body, glb + anim.json export, build entry

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: 协议新增 `projectile.from`

**Files:**
- Modify: `packages/spec/src/types.ts`（`ProjectileParams`）、`packages/spec/src/schema.ts`（projectile 对象）
- Test: `packages/spec/test/schema.test.ts`

**Interfaces:**
- Produces: `ProjectileParams.from?: string`，指定飞行道具的生成挂点；不填时烘焙器默认用 `hand_R_tip`。

- [ ] **Step 1: 写失败测试**

在 `packages/spec/test/schema.test.ts` 的 `describe('moves.json Schema', …)` 里追加：
```ts
  it('飞行道具可以指定生成挂点 from', () => {
    const r = movesFileSchema.safeParse({ specVersion: '0.3', moves: { '5SP': {
      ...strike, block: 'projectile', attackParts: [],
      projectile: { speed: 60, radius: 150, lifetime: 90, hits: 1, from: 'weapon_R_tip' },
    } } });
    expect(r.success).toBe(true);
  });
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/spec/test/schema.test.ts`
Expected: FAIL（strict 模式拒绝未知字段 `from`）。

- [ ] **Step 3: 修改类型和 Schema**

`types.ts` 中：
```ts
export interface ProjectileParams { speed: number; radius: number; lifetime: number; hits: number; from?: string }
```

`schema.ts` 中 projectile 对象改为：
```ts
    projectile: z.object({
      speed: int.min(20).max(150), radius: int.min(50).max(400), lifetime: int.min(1).max(120), hits: int.min(1).max(5),
      from: z.string().min(1).optional(),
    }).strict(),
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "feat(spec): optional projectile.from spawn socket

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: glTF 读取与 TRS 动画采样（`math.ts`、`gltf.ts`）

**Files:**
- Create: `packages/bake/src/gltf.ts`, `packages/bake/test/fixtures.ts`
- Modify: `packages/bake/src/math.ts`（整体替换 Task 1 的类型版本）
- Test: `packages/bake/test/gltf.test.ts`

**Interfaces:**
- Consumes: `SKELETON`、`toGltf`
- Produces:
  - 数学工具：`V3`、`Q`（xyzw）、`IDENTITY_Q`、`qmul`、`qrot`、`qslerp`、`qangleDeg`、`qAxisAngle(axis, deg)`
  - `interface Rig { doc; nodes: Map<string, Node>; anims: Map<string, Animation>; roots: Node[] }`
  - `readRig(bytes: Uint8Array): Promise<Rig>`
  - `interface WorldPose { pos: Map<string, V3>; rot: Map<string, Q> }`
  - `sampleWorld(rig, anim | null, t): WorldPose`：传 `anim = null` 时得到静止姿态
  - `frameTime(f, fps = 60) = (f − 1) / fps`
  - 测试工具：`makeRigGlb(opts)`、`metaFor(actions)`、`SWING`（绕 glTF +Z 轴转 90°，等于 Blender 里的"向前摆 90°"）、`commonActions(frames?)`

- [ ] **Step 1: 写测试工具 `packages/bake/test/fixtures.ts`**

```ts
import { Document, NodeIO, type Node } from '@gltf-transform/core';
import type { AnimMeta } from '../src/anim';
import { qAxisAngle, qslerp, IDENTITY_Q, type Q, type V3 } from '../src/math';
import { SKELETON, toGltf } from '../src/skeleton';

export interface SynthAction {
  name: string;
  frames: number;
  /** 骨骼的局部旋转（相对静止姿态，静止姿态在合成骨架里是单位旋转） */
  rot?: Record<string, (f: number) => Q>;
  /** 骨骼的局部平移偏移（叠加在静止 translation 上） */
  loc?: Record<string, (f: number) => V3>;
}
export interface SynthOpts {
  actions?: SynthAction[];
  skipBones?: string[];
  moveBone?: { name: string; by: V3 };
  body?: { alpha?: number; height?: number; width?: number; tris?: number; parent?: string } | null;
  textures?: number;
}

export const COMMON = ['idle', 'walk_f', 'walk_b', 'crouch', 'jump', 'dash_f', 'dash_b', 'block_stand', 'block_crouch',
  'hitstun', 'knockdown', 'wakeup', 'throw', 'thrown', 'win'];

/** 向前摆：Blender 里绕 -Y 转，在 glTF 里就是绕 +Z 转 */
export const SWING = (deg: number): Q => qAxisAngle([0, 0, 1], deg);
/** 前 9 帧从静止插值到 deg，之后保持 */
export const swingBy = (deg: number, reachAt = 10) => (f: number): Q => (f >= reachAt ? SWING(deg) : qslerp(IDENTITY_Q, SWING(deg), (f - 1) / (reachAt - 1)));

export const commonActions = (frames = 2): SynthAction[] => COMMON.map(name => ({ name, frames }));

export async function makeRigGlb(o: SynthOpts = {}): Promise<Uint8Array> {
  const doc = new Document();
  const buf = doc.createBuffer();
  const scene = doc.createScene('Scene');
  doc.getRoot().setDefaultScene(scene);
  const root = doc.createNode('Armature');
  scene.addChild(root);
  const heads = new Map(SKELETON.bones.map(b => [b.name, toGltf(b.head)] as const));
  const nodes = new Map<string, Node>();
  for (const b of SKELETON.bones) {
    if (o.skipBones?.includes(b.name)) continue;
    const h = heads.get(b.name)!;
    const ph: V3 = b.parent ? heads.get(b.parent)! : [0, 0, 0];
    let t: V3 = [h[0] - ph[0], h[1] - ph[1], h[2] - ph[2]];
    if (o.moveBone?.name === b.name) t = [t[0] + o.moveBone.by[0], t[1] + o.moveBone.by[1], t[2] + o.moveBone.by[2]];
    const n = doc.createNode(b.name).setTranslation(t);
    (b.parent ? nodes.get(b.parent) ?? root : root).addChild(n);
    nodes.set(b.name, n);
  }
  if (o.body !== null) {
    const { alpha = 1, height = 1.8, width = 0.4, tris = 12, parent = 'pelvis' } = o.body ?? {};
    const y0 = -0.95, y1 = height - 0.95, x0 = -width / 2, x1 = width / 2, z0 = -0.15, z1 = 0.15;
    const p = [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1];
    const box = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2];
    const idx = Array.from({ length: tris * 3 }, (_, k) => box[k % box.length]!);
    const mat = doc.createMaterial('body').setBaseColorFactor([0.6, 0.6, 0.6, alpha]).setAlphaMode(alpha < 1 ? 'BLEND' : 'OPAQUE');
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(p)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
      .setMaterial(mat);
    nodes.get(parent)!.addChild(doc.createNode('body').setMesh(doc.createMesh('body').addPrimitive(prim)));
  }
  for (let k = 0; k < (o.textures ?? 0); k++) doc.createTexture(`t${k}`).setMimeType('image/png').setImage(new Uint8Array([0]));
  for (const a of o.actions ?? []) {
    const anim = doc.createAnimation(a.name);
    const input = doc.createAccessor().setType('SCALAR').setArray(Float32Array.from({ length: a.frames }, (_, k) => k / 60)).setBuffer(buf);
    const frames = Array.from({ length: a.frames }, (_, k) => k + 1);
    const add = (bone: string, path: 'rotation' | 'translation', values: number[], type: 'VEC4' | 'VEC3') => {
      const out = doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buf);
      const s = doc.createAnimationSampler().setInput(input).setOutput(out).setInterpolation('LINEAR');
      anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(bone)!).setTargetPath(path).setSampler(s));
    };
    if (a.frames === 1 || (!a.rot && !a.loc)) add('pelvis', 'rotation', frames.flatMap(() => [...IDENTITY_Q]), 'VEC4');
    for (const [bone, fn] of Object.entries(a.rot ?? {})) add(bone, 'rotation', frames.flatMap(f => fn(f)), 'VEC4');
    for (const [bone, fn] of Object.entries(a.loc ?? {})) {
      const rest = nodes.get(bone)!.getTranslation();
      add(bone, 'translation', frames.flatMap(f => { const d = fn(f); return [rest[0] + d[0], rest[1] + d[1], rest[2] + d[2]]; }), 'VEC3');
    }
  }
  return new NodeIO().writeBinary(doc);
}

export function metaFor(actions: { name: string; frames: number; markers?: Record<string, number> }[], extra: Partial<AnimMeta> = {}): AnimMeta {
  return {
    fps: 60, skeleton: 'arena-humanoid-1', blender: 'synthetic', defaultBody: false, defaults: [], parts: 1,
    actions: Object.fromEntries(actions.map(a => [a.name, { start: 1, end: a.frames, markers: a.markers ?? {} }])),
    ...extra,
  };
}
```

（`fixtures.ts` 引用的 `../src/anim` 在 Task 7 才建。本任务的测试不导入 `metaFor`，所以 Step 3 先建一个只包含 `AnimMeta` 类型的 `anim.ts`，见 Step 4。）

- [ ] **Step 2: 写失败测试 `packages/bake/test/gltf.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { readRig, sampleWorld, frameTime } from '../src/gltf';
import { qmul, qrot, qangleDeg, qAxisAngle, IDENTITY_Q } from '../src/math';
import { makeRigGlb, swingBy } from './fixtures';

const near = (a: number[], b: number[], eps = 1e-4) => a.every((v, i) => Math.abs(v - b[i]!) < eps);

describe('四元数工具', () => {
  it('绕 Z 轴转 90°：(0,-1,0) → (1,0,0)', () => {
    expect(near(qrot(qAxisAngle([0, 0, 1], 90), [0, -1, 0]), [1, 0, 0])).toBe(true);
  });
  it('两次 45° 合成 90°，夹角正确', () => {
    const q = qmul(qAxisAngle([0, 0, 1], 45), qAxisAngle([0, 0, 1], 45));
    expect(qangleDeg(IDENTITY_Q, q)).toBeCloseTo(90, 4);
  });
});

describe('sampleWorld', () => {
  it('静止姿态：节点世界位置等于骨架头部（glTF 坐标）', async () => {
    const rig = await readRig(await makeRigGlb());
    const rest = sampleWorld(rig, null, 0);
    expect(near(rest.pos.get('hand_R_tip')!, [0, 0.74, 0.18])).toBe(true);
    expect(near(rest.pos.get('upperArm_R')!, [0, 1.42, 0.18])).toBe(true);
  });
  it('上臂向前摆 90°：第 10 帧起指尖在 (0.68, 1.42)', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5L', frames: 28, rot: { upperArm_R: swingBy(90) } }] }));
    const anim = rig.anims.get('move_5L')!;
    expect(near(sampleWorld(rig, anim, frameTime(1)).pos.get('hand_R_tip')!, [0, 0.74, 0.18])).toBe(true);
    expect(near(sampleWorld(rig, anim, frameTime(12)).pos.get('hand_R_tip')!, [0.68, 1.42, 0.18], 1e-3)).toBe(true);
  });
  it('帧间线性插值：第 5.5 帧大约转到一半', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'a', frames: 10, rot: { upperArm_R: swingBy(90) } }] }));
    const r = sampleWorld(rig, rig.anims.get('a')!, frameTime(5.5)).rot.get('upperArm_R')!;
    expect(qangleDeg(IDENTITY_Q, r)).toBeCloseTo(45, 0);
  });
  it('frameTime：第 1 帧是 t=0，60 fps', () => {
    expect(frameTime(1)).toBe(0);
    expect(frameTime(61)).toBeCloseTo(1, 10);
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm test packages/bake/test/gltf.test.ts`
Expected: FAIL，提示无法解析 `../src/gltf`（以及 `../src/anim`）。

- [ ] **Step 4: 写实现**

`packages/bake/src/anim.ts`（本任务先建类型，Task 7 会扩充）：
```ts
export interface AnimMeta {
  fps: 60;
  skeleton: string;
  blender: string;
  defaultBody: boolean;
  defaults: string[];
  parts: number;
  actions: Record<string, { start: number; end: number; markers: Record<string, number> }>;
}
```

`packages/bake/src/math.ts`（替换整个文件）：
```ts
export type V3 = [number, number, number];
/** 四元数，分量顺序 x, y, z, w（与 glTF 一致） */
export type Q = [number, number, number, number];
export const IDENTITY_Q: Q = [0, 0, 0, 1];

export function qmul(a: Q, b: Q): Q {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export function qrot(q: Q, v: V3): V3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

export function qslerp(a: Q, b: Q, t: number): Q {
  let [bx, by, bz, bw] = b;
  let d = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (d < 0) { d = -d; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let wa = 1 - t;
  let wb = t;
  if (d < 0.9995) {
    const th = Math.acos(d);
    const s = Math.sin(th);
    wa = Math.sin((1 - t) * th) / s;
    wb = Math.sin(t * th) / s;
  }
  const r: Q = [a[0] * wa + bx * wb, a[1] * wa + by * wb, a[2] * wa + bz * wb, a[3] * wa + bw * wb];
  const n = Math.hypot(...r);
  return [r[0] / n, r[1] / n, r[2] / n, r[3] / n];
}

export function qangleDeg(a: Q, b: Q): number {
  const d = Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
  return (2 * Math.acos(d) * 180) / Math.PI;
}

export function qAxisAngle(axis: V3, deg: number): Q {
  const n = Math.hypot(...axis);
  const h = (deg * Math.PI) / 360;
  const s = Math.sin(h) / n;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)];
}
```

`packages/bake/src/gltf.ts`:
```ts
import { NodeIO, type Animation, type Document, type Node } from '@gltf-transform/core';
import { IDENTITY_Q, qmul, qrot, qslerp, type Q, type V3 } from './math';

export interface Rig { doc: Document; nodes: Map<string, Node>; anims: Map<string, Animation>; roots: Node[] }
export interface WorldPose { pos: Map<string, V3>; rot: Map<string, Q> }

type Path = 'translation' | 'rotation' | 'scale';
interface Track { times: ArrayLike<number>; values: ArrayLike<number>; interp: string; size: number }

export async function readRig(bytes: Uint8Array): Promise<Rig> {
  const doc = await new NodeIO().readBinary(bytes);
  const root = doc.getRoot();
  const nodes = new Map<string, Node>();
  for (const n of root.listNodes()) nodes.set(n.getName(), n);
  const anims = new Map(root.listAnimations().map(a => [a.getName(), a] as const));
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  return { doc, nodes, anims, roots: scene ? scene.listChildren() : [] };
}

/** 动作帧 f（从 1 开始）对应的采样时间 */
export const frameTime = (f: number, fps = 60): number => (f - 1) / fps;

function sampleTrack(tr: Track, t: number): number[] {
  const { times, values, interp, size } = tr;
  const cubic = interp === 'CUBICSPLINE';
  const stride = cubic ? size * 3 : size;
  const off = cubic ? size : 0;
  const at = (k: number) => Array.from({ length: size }, (_, c) => values[k * stride + off + c]!);
  const n = times.length;
  if (t <= times[0]!) return at(0);
  if (t >= times[n - 1]!) return at(n - 1);
  let k = 0;
  while (times[k + 1]! < t) k++;
  if (interp === 'STEP') return at(k);
  const u = (t - times[k]!) / (times[k + 1]! - times[k]!);
  const a = at(k);
  const b = at(k + 1);
  return size === 4 ? qslerp(a as Q, b as Q, u) : a.map((v, c) => v + (b[c]! - v) * u);
}

const trackCache = new WeakMap<Animation, Map<Node, Partial<Record<Path, Track>>>>();
function tracksOf(anim: Animation): Map<Node, Partial<Record<Path, Track>>> {
  const hit = trackCache.get(anim);
  if (hit) return hit;
  const out = new Map<Node, Partial<Record<Path, Track>>>();
  for (const ch of anim.listChannels()) {
    const node = ch.getTargetNode();
    const path = ch.getTargetPath() as Path | 'weights';
    const s = ch.getSampler();
    if (!node || !s || path === 'weights') continue;
    const entry = out.get(node) ?? {};
    entry[path] = {
      times: s.getInput()!.getArray()!, values: s.getOutput()!.getArray()!,
      interp: s.getInterpolation(), size: path === 'rotation' ? 4 : 3,
    };
    out.set(node, entry);
  }
  trackCache.set(anim, out);
  return out;
}

/** 在时间 t 求所有节点的世界位置和世界旋转；anim 为 null 时得到静止姿态 */
export function sampleWorld(rig: Rig, anim: Animation | null, t: number): WorldPose {
  const tracks = anim ? tracksOf(anim) : new Map<Node, Partial<Record<Path, Track>>>();
  const pos = new Map<string, V3>();
  const rot = new Map<string, Q>();
  const visit = (n: Node, pp: V3, pr: Q, ps: V3) => {
    const tr = tracks.get(n);
    const lt = (tr?.translation ? sampleTrack(tr.translation, t) : n.getTranslation()) as V3;
    const lr = (tr?.rotation ? sampleTrack(tr.rotation, t) : n.getRotation()) as Q;
    const ls = (tr?.scale ? sampleTrack(tr.scale, t) : n.getScale()) as V3;
    const d = qrot(pr, [lt[0] * ps[0], lt[1] * ps[1], lt[2] * ps[2]]);
    const p: V3 = [pp[0] + d[0], pp[1] + d[1], pp[2] + d[2]];
    const r = qmul(pr, lr);
    pos.set(n.getName(), p);
    rot.set(n.getName(), r);
    for (const c of n.listChildren()) visit(c, p, r, [ps[0] * ls[0], ps[1] * ls[1], ps[2] * ls[2]]);
  };
  for (const r of rig.roots) visit(r, [0, 0, 0], IDENTITY_Q, [1, 1, 1]);
  return { pos, rot };
}
```

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "feat(bake): glb reader and generic TRS animation sampler

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: 招式烘焙（`anim.ts`、`moves.ts`）

**Files:**
- Create: `packages/bake/src/moves.ts`
- Modify: `packages/bake/src/anim.ts`（整体替换）
- Test: `packages/bake/test/moves.test.ts`

**Interfaces:**
- Consumes: `readRig`、`sampleWorld`、`frameTime`、`qangleDeg`；spec 的 `MoveDef`、`MovesFile`、`BakedMove`、`FramesFile`、`ValidationError`、`ALL_SLOTS`
- Produces:
  - `animMetaSchema`（Zod）、`type AnimMeta`、`COMMON_ACTIONS`、`moveAction(slot)`
  - `DEFAULT_PROJECTILE_FROM = 'hand_R_tip'`
  - `bakeMove(slot, def, rig, meta, errors): BakedMove | null`
  - `bakeFrames(moves: MovesFile, rig, meta, glbHash) → { frames: FramesFile; errors: ValidationError[] }`
- 烘焙规则：
  - 每个攻击部位从 `from` 到 `to` 是一条线段，投影到 XY 平面后，按"间距 ≤ 半径"取 n+1 个圆（n = ⌈长度/半径⌉）；
  - 受击延伸用同样的采样点，半径为 ⌊1.2r⌋，从第 `startup−3` 帧开始到收招结束；
  - `lEff` 取生效段内所有攻击圆的 `x + r` 最大值；飞行道具取 `生成点 x + 弹体半径`；
  - 蓄力幅度：转角取第 1 帧与第 `startup` 帧之间 `from` 节点世界旋转的夹角，位移取 `to` 节点在 XY 平面上的位移。

- [ ] **Step 1: 写失败测试 `packages/bake/test/moves.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import type { MoveDef, MovesFile, ValidationError } from '@arena/spec';
import { readRig } from '../src/gltf';
import { bakeFrames, bakeMove } from '../src/moves';
import { animMetaSchema } from '../src/anim';
import { makeRigGlb, metaFor, swingBy } from './fixtures';

const jab: MoveDef = {
  block: 'strike', attackParts: [{ from: 'hand_R', to: 'hand_R_tip', radius: 100 }],
  damage: 40, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1,
};
const proj: MoveDef = {
  block: 'projectile', attackParts: [], damage: 60, hitstun: 18, blockstun: 14, guard: 'mid', knockdown: 'none',
  pushback: 400, juggle: 1, projectile: { speed: 60, radius: 150, lifetime: 90, hits: 1 },
};
const rigWith = async (name: string) => readRig(await makeRigGlb({ actions: [{ name, frames: 28, rot: { upperArm_R: swingBy(90) } }] }));

describe('bakeMove', () => {
  it('帧数来自标记：active 12..14、共 28 帧 → 前摇 11、生效 3、收招 14', async () => {
    const errors: ValidationError[] = [];
    const b = bakeMove('5L', jab, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), errors)!;
    expect(errors).toEqual([]);
    expect([b.startup, b.active, b.recovery]).toEqual([11, 3, 14]);
  });
  it('攻击圆沿手部线段按半径间距采样，取整数', async () => {
    const b = bakeMove('5L', jab, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), [])!;
    expect(b.hit[0]).toEqual([{ x: 560, y: 1420, r: 100 }, { x: 620, y: 1420, r: 100 }, { x: 680, y: 1420, r: 100 }]);
    expect(b.lEff).toBe(780);
  });
  it('受击延伸：从第 startup-3 帧开始，半径 ×1.2，生效帧与攻击圆同心', async () => {
    const b = bakeMove('5L', jab, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), [])!;
    expect(b.hurtExt).toHaveLength(28);
    expect(b.hurtExt[b.startup - 5]).toEqual([]);
    expect(b.hurtExt[b.startup - 4]!.length).toBe(3);
    expect(b.hurtExt[b.startup]).toEqual(b.hit[0]!.map(c => ({ ...c, r: 120 })));
  });
  it('蓄力幅度：前摇内转了 90°，指尖位移约 962 u', async () => {
    const b = bakeMove('5L', jab, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), [])!;
    expect(b.windup.angleDeg).toBeCloseTo(90, 0);
    expect(b.windup.travel).toBeGreaterThan(950);
    expect(b.windup.travel).toBeLessThan(975);
  });
  it('飞行道具：spawn 标记给出生成帧与生成点，lEff = 生成点 x + 半径', async () => {
    const b = bakeMove('5SP', proj, await rigWith('move_5SP'), metaFor([{ name: 'move_5SP', frames: 28, markers: { active_start: 12, active_end: 13, spawn: 12 } }]), [])!;
    expect(b.spawn).toEqual({ frame: 12, x: 680, y: 1420 });
    expect(b.lEff).toBe(830);
    expect(b.hit.every(f => f.length === 0)).toBe(true);
  });
  it('缺少动作时报错，指向 anim.json', async () => {
    const errors: ValidationError[] = [];
    expect(bakeMove('5H', jab, await rigWith('move_5L'), metaFor([]), errors)).toBeNull();
    expect(errors[0]!.path).toBe('anim.json#actions.move_5H');
  });
  it('缺少或越界的标记时报错，不产出帧表', async () => {
    const rig = await rigWith('move_5L');
    const e1: ValidationError[] = [];
    expect(bakeMove('5L', jab, rig, metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12 } }]), e1)).toBeNull();
    expect(e1[0]!.path).toBe('anim.json#actions.move_5L.markers');
    const e2: ValidationError[] = [];
    expect(bakeMove('5L', jab, rig, metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 20, active_end: 40 } }]), e2)).toBeNull();
    expect(e2[0]!.path).toBe('anim.json#actions.move_5L.markers');
  });
  it('攻击部位写了不存在的骨骼时报错，不抛异常', async () => {
    const errors: ValidationError[] = [];
    const bad = { ...jab, attackParts: [{ from: 'hand_R', to: 'claw_R', radius: 100 }] } as MoveDef;
    expect(bakeMove('5L', bad, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), errors)).toBeNull();
    expect(errors[0]).toMatchObject({ path: 'moves.json#moves.5L.attackParts', actual: ['claw_R'] });
  });
  it('飞行道具缺少 spawn 标记时报错', async () => {
    const errors: ValidationError[] = [];
    expect(bakeMove('5SP', proj, await rigWith('move_5SP'), metaFor([{ name: 'move_5SP', frames: 28, markers: { active_start: 12, active_end: 13 } }]), errors)).toBeNull();
    expect(errors[0]!.path).toBe('anim.json#actions.move_5SP.markers.spawn');
  });
});

describe('bakeFrames', () => {
  it('对 moves.json 里的每个槽位产出帧表，带 glbHash', async () => {
    const moves: MovesFile = { specVersion: '0.3', moves: { '5L': jab } };
    const { frames, errors } = bakeFrames(moves, await rigWith('move_5L'), metaFor([{ name: 'move_5L', frames: 28, markers: { active_start: 12, active_end: 14 } }]), 'abc');
    expect(errors).toEqual([]);
    expect(frames.glbHash).toBe('abc');
    expect(Object.keys(frames.moves)).toEqual(['5L']);
  });
});

describe('anim.json Schema', () => {
  it('拒绝非 60 fps', () => {
    expect(animMetaSchema.safeParse({ ...metaFor([]), fps: 30 }).success).toBe(false);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/bake/test/moves.test.ts`
Expected: FAIL，提示无法解析 `../src/moves`，并且 `animMetaSchema` 未导出。

- [ ] **Step 3: 写 `anim.ts`（替换整个文件）**

```ts
import { z } from 'zod';
import type { Slot } from '@arena/spec';

export const animMetaSchema = z.object({
  fps: z.literal(60),
  skeleton: z.string(),
  blender: z.string(),
  defaultBody: z.boolean(),
  defaults: z.array(z.string()),
  parts: z.number().int().nonnegative(),
  actions: z.record(z.string(), z.object({
    start: z.number().int(),
    end: z.number().int(),
    markers: z.record(z.string(), z.number().int()),
  })),
});
export type AnimMeta = z.infer<typeof animMetaSchema>;

export const COMMON_ACTIONS = ['idle', 'walk_f', 'walk_b', 'crouch', 'jump', 'dash_f', 'dash_b', 'block_stand',
  'block_crouch', 'hitstun', 'knockdown', 'wakeup', 'throw', 'thrown', 'win'] as const;

export const moveAction = (slot: Slot): string => `move_${slot}`;
```

- [ ] **Step 4: 写 `moves.ts`**

```ts
import { ALL_SLOTS, type AttackPart, type BakedMove, type Circle, type FramesFile, type MoveDef, type MovesFile, type Slot, type ValidationError } from '@arena/spec';
import { moveAction, type AnimMeta } from './anim';
import { frameTime, sampleWorld, type Rig, type WorldPose } from './gltf';
import { qangleDeg, type V3 } from './math';

export const DEFAULT_PROJECTILE_FROM = 'hand_R_tip';

/** glTF（米，Y 向上）→ 模拟坐标（整数 u） */
const toSim = (p: V3) => ({ x: Math.round(p[0] * 1000), y: Math.round(p[1] * 1000) });

function segmentCircles(pose: WorldPose, part: AttackPart, r: number): Circle[] {
  const a = toSim(pose.pos.get(part.from)!);
  const b = toSim(pose.pos.get(part.to)!);
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / part.radius));
  return Array.from({ length: n + 1 }, (_, k) => ({
    x: Math.round(a.x + ((b.x - a.x) * k) / n),
    y: Math.round(a.y + ((b.y - a.y) * k) / n),
    r,
  }));
}

export function bakeMove(slot: Slot, def: MoveDef, rig: Rig, meta: AnimMeta, errors: ValidationError[]): BakedMove | null {
  const name = moveAction(slot);
  const path = `anim.json#actions.${name}`;
  const act = meta.actions[name];
  const anim = rig.anims.get(name);
  if (!act || !anim) {
    errors.push({ path, actual: undefined, allowed: `缺少动作 ${name}`, hint: `在 build.py 中调用 kit.make_action('${name}', …, active=(开始, 结束))` });
    return null;
  }
  const s = act.markers['active_start'];
  const e = act.markers['active_end'];
  if (s === undefined || e === undefined || !(act.start < s && s <= e && e <= act.end)) {
    errors.push({ path: `${path}.markers`, actual: act.markers, allowed: `需要 active_start 与 active_end，且 ${act.start} < active_start ≤ active_end ≤ ${act.end}` });
    return null;
  }
  const proj = def.block === 'projectile';
  const projFrom = def.block === 'projectile' ? def.projectile.from ?? DEFAULT_PROJECTILE_FROM : null;
  const needed = [...def.attackParts.flatMap(p => [p.from, p.to]), ...(projFrom ? [projFrom] : [])];
  const missing = [...new Set(needed.filter(n => !rig.nodes.has(n)))];
  if (missing.length) {
    errors.push({ path: `moves.json#moves.${slot}.attackParts`, actual: missing, allowed: '攻击部位与生成挂点必须是标准骨骼或挂点的名字' });
    return null;
  }
  if (!proj && def.attackParts.length === 0) {
    errors.push({ path: `moves.json#moves.${slot}.attackParts`, actual: [], allowed: '至少 1 个攻击部位' });
    return null;
  }

  const startup = s - act.start;
  const active = e - s + 1;
  const recovery = act.end - e;
  const total = act.end - act.start + 1;
  const poses = Array.from({ length: total }, (_, k) => sampleWorld(rig, anim, frameTime(k + 1, meta.fps)));
  const circles = (f: number, grow: boolean) =>
    def.attackParts.flatMap(p => segmentCircles(poses[f - 1]!, p, grow ? Math.floor((p.radius * 6) / 5) : p.radius));

  const hit = Array.from({ length: active }, (_, k) => (proj ? [] : circles(startup + 1 + k, false)));
  const hurtExt = Array.from({ length: total }, (_, i) => (!proj && i + 1 >= startup - 3 ? circles(i + 1, true) : []));

  const fromNode = projFrom ?? def.attackParts[0]!.from;
  const toNode = projFrom ?? def.attackParts[0]!.to;
  const p1 = toSim(poses[0]!.pos.get(toNode)!);
  const pS = toSim(poses[startup - 1]!.pos.get(toNode)!);
  const windup = {
    angleDeg: Math.round(qangleDeg(poses[0]!.rot.get(fromNode)!, poses[startup - 1]!.rot.get(fromNode)!) * 10) / 10,
    travel: Math.round(Math.hypot(pS.x - p1.x, pS.y - p1.y)),
  };

  let lEff: number;
  let spawn: BakedMove['spawn'];
  if (def.block === 'projectile') {
    const sf = act.markers['spawn'];
    if (sf === undefined || sf < act.start || sf > act.end) {
      errors.push({ path: `${path}.markers.spawn`, actual: sf, allowed: `飞行道具招式需要 spawn 标记（${act.start}..${act.end}）` });
      return null;
    }
    const f = sf - act.start + 1;
    const sp = toSim(poses[f - 1]!.pos.get(projFrom!)!);
    spawn = { frame: f, x: sp.x, y: sp.y };
    lEff = Math.max(0, sp.x + def.projectile.radius);
  } else {
    lEff = Math.max(0, ...hit.flat().map(c => c.x + c.r));
  }
  const baked: BakedMove = { startup, active, recovery, hit, hurtExt, lEff, windup };
  if (spawn) baked.spawn = spawn;
  return baked;
}

export function bakeFrames(moves: MovesFile, rig: Rig, meta: AnimMeta, glbHash: string): { frames: FramesFile; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const frames: FramesFile = { specVersion: '0.3', glbHash, moves: {} };
  for (const slot of ALL_SLOTS) {
    const def = moves.moves[slot];
    if (!def) continue;
    const b = bakeMove(slot, def, rig, meta, errors);
    if (b) frames.moves[slot] = b;
  }
  return { frames, errors };
}
```

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "feat(bake): bake hit circles, hurt extension, lEff, windup and spawn from animations

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: 外观与骨架检查（`visual.ts`）

**Files:**
- Create: `packages/bake/src/visual.ts`
- Test: `packages/bake/test/visual.test.ts`

**Interfaces:**
- Consumes: `Rig`、`sampleWorld`、`frameTime`、`AnimMeta`、`COMMON_ACTIONS`、`SKELETON`、`toGltf`
- Produces:
  - `VISUAL_LIMITS`
  - `checkVisual(rig, meta, limits = VISUAL_LIMITS): ValidationError[]`，依次检查：骨架、三角面、贴图、包围盒高度和宽度、躯干不透明度、骨盆水平偏移、通用动作是否齐全

- [ ] **Step 1: 写失败测试 `packages/bake/test/visual.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { readRig } from '../src/gltf';
import { checkVisual } from '../src/visual';
import { commonActions, makeRigGlb, metaFor, type SynthOpts } from './fixtures';

const run = async (o: SynthOpts = {}) => {
  const actions = o.actions ?? commonActions();
  return checkVisual(await readRig(await makeRigGlb({ ...o, actions })), metaFor(actions));
};
const paths = (errs: { path: string }[]) => errs.map(e => e.path);

describe('checkVisual', () => {
  it('标准合成角色没有任何问题', async () => {
    expect(await run()).toEqual([]);
  });
  it('缺少标准骨骼', async () => {
    expect(paths(await run({ skipBones: ['hand_R_tip'] }))).toContain('fighter.glb#nodes.hand_R_tip');
  });
  it('改动了骨架静止姿态（前臂加长 5 cm）', async () => {
    expect(paths(await run({ moveBone: { name: 'hand_R', by: [0, -0.05, 0] } }))).toContain('fighter.glb#nodes.hand_R');
  });
  it('武器末端可以移动，不报错', async () => {
    expect(await run({ moveBone: { name: 'weapon_R_tip', by: [0.8, 0, 0] } })).toEqual([]);
  });
  it('三角面超过上限', async () => {
    expect(paths(await run({ body: { tris: 20001 } }))).toContain('fighter.glb#meshes');
  });
  it('贴图超过 4 张', async () => {
    expect(paths(await run({ textures: 5 }))).toContain('fighter.glb#textures');
  });
  it('包围盒过高或过宽', async () => {
    expect(paths(await run({ body: { height: 3.0 } }))).toContain('fighter.glb#bounds.height');
    expect(paths(await run({ body: { width: 1.2 } }))).toContain('fighter.glb#bounds.width');
  });
  it('躯干主体过于透明', async () => {
    expect(paths(await run({ body: { alpha: 0.3 } }))).toContain('fighter.glb#torso');
  });
  it('躯干上没有部件', async () => {
    expect(paths(await run({ body: { parent: 'head' } }))).toContain('fighter.glb#torso');
  });
  it('骨盆水平偏移超过 300 u', async () => {
    const actions = [...commonActions().filter(a => a.name !== 'idle'), { name: 'idle', frames: 10, loc: { pelvis: () => [0.5, 0, 0] as [number, number, number] } }];
    expect(paths(await run({ actions }))).toContain('anim.json#actions.idle');
  });
  it('缺少通用动作', async () => {
    expect(paths(await run({ actions: commonActions().filter(a => a.name !== 'win') }))).toContain('anim.json#actions.win');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test packages/bake/test/visual.test.ts`
Expected: FAIL，提示无法解析 `../src/visual`。

- [ ] **Step 3: 写 `visual.ts`**

```ts
import { getBounds, type Node } from '@gltf-transform/core';
import type { ValidationError } from '@arena/spec';
import { COMMON_ACTIONS, type AnimMeta } from './anim';
import { frameTime, sampleWorld, type Rig } from './gltf';
import { SKELETON, toGltf } from './skeleton';

export const VISUAL_LIMITS = {
  maxTriangles: 20000,
  maxTextures: 4,
  maxTextureSize: 2048,
  /** 包围盒高度 / 站立受击区高度 1700 */
  heightRatio: [0.8, 1.4] as const,
  /** 包围盒宽度（X）/ 受击区宽度 600，只限上限 */
  maxWidthRatio: 1.4,
  minTorsoAlpha: 0.7,
  maxRootOffset: 300,
  restTolerance: 0.002,
};
const TORSO = new Set(['pelvis', 'spine', 'chest']);

function triangles(n: Node): number {
  let t = 0;
  for (const p of n.getMesh()?.listPrimitives() ?? []) {
    const idx = p.getIndices();
    const count = idx ? idx.getCount() : p.getAttribute('POSITION')?.getCount() ?? 0;
    t += Math.floor(count / 3);
  }
  return t;
}

export function checkVisual(rig: Rig, meta: AnimMeta, limits = VISUAL_LIMITS): ValidationError[] {
  const errors: ValidationError[] = [];
  const add = (path: string, actual: unknown, allowed: string, hint?: string) => errors.push(hint ? { path, actual, allowed, hint } : { path, actual, allowed });

  // 1. 标准骨架：骨骼齐全；除武器末端外，静止位置不可改
  const rest = sampleWorld(rig, null, 0);
  for (const b of SKELETON.bones) {
    const p = rest.pos.get(b.name);
    if (!p) { add(`fighter.glb#nodes.${b.name}`, undefined, '缺少标准骨骼'); continue; }
    if (b.movable) continue;
    const want = toGltf(b.head);
    const d = Math.hypot(p[0] - want[0], p[1] - want[1], p[2] - want[2]);
    if (d > limits.restTolerance) add(`fighter.glb#nodes.${b.name}`, `偏离 ${(d * 1000).toFixed(1)} mm`, '标准骨架的静止姿态不可修改（武器末端除外）', '用 kit.set_weapon_tip 调整武器长度，不要改骨骼');
  }

  // 2. 三角面与贴图
  const meshNodes = [...rig.nodes.values()].filter(n => n.getMesh());
  const tris = meshNodes.reduce((s, n) => s + triangles(n), 0);
  if (tris > limits.maxTriangles) add('fighter.glb#meshes', tris, `三角面 ≤ ${limits.maxTriangles}`);
  const textures = rig.doc.getRoot().listTextures();
  if (textures.length > limits.maxTextures) add('fighter.glb#textures', textures.length, `贴图 ≤ ${limits.maxTextures} 张`);
  for (const t of textures) {
    let size: [number, number] | null;
    try { size = t.getSize(); } catch { size = null; } // 损坏的图片读不出尺寸时只按张数计

    if (size && Math.max(size[0], size[1]) > limits.maxTextureSize) add(`fighter.glb#textures.${t.getName()}`, size, `每张 ≤ ${limits.maxTextureSize}²`);
  }

  // 3. 包围盒
  const scene = rig.doc.getRoot().getDefaultScene() ?? rig.doc.getRoot().listScenes()[0];
  if (scene && meshNodes.length) {
    const b = getBounds(scene);
    const h = Math.round((b.max[1] - b.min[1]) * 1000);
    const w = Math.round((b.max[0] - b.min[0]) * 1000);
    const [lo, hi] = limits.heightRatio;
    if (h < lo * 1700 || h > hi * 1700) add('fighter.glb#bounds.height', h, `${lo * 1700}–${hi * 1700} mm（站立受击区 1700 的 ${lo}–${hi} 倍）`);
    if (w > limits.maxWidthRatio * 600) add('fighter.glb#bounds.width', w, `≤ ${limits.maxWidthRatio * 600} mm`);
  }

  // 4. 躯干主体：pelvis/spine/chest 上三角面最多的部件，alpha ≥ 0.7
  const torso = meshNodes.filter(n => n.getSkin() || TORSO.has(n.getParentNode()?.getName() ?? ''));
  if (torso.length === 0) add('fighter.glb#torso', 0, '躯干（pelvis/spine/chest）上至少要有一个部件');
  else {
    const main = torso.reduce((a, b) => (triangles(b) > triangles(a) ? b : a));
    const alpha = Math.min(...main.getMesh()!.listPrimitives().map(p => p.getMaterial()?.getBaseColorFactor()[3] ?? 1));
    if (alpha < limits.minTorsoAlpha) add('fighter.glb#torso', alpha, `躯干主体 alpha ≥ ${limits.minTorsoAlpha}`);
  }

  // 5. 骨盆水平偏移（动画只能原地做）
  const restX = rest.pos.get('pelvis')?.[0] ?? 0;
  for (const [name, anim] of rig.anims) {
    const frames = meta.actions[name] ? meta.actions[name]!.end - meta.actions[name]!.start + 1 : 1;
    let worst = 0;
    for (let f = 1; f <= frames; f++) {
      const x = sampleWorld(rig, anim, frameTime(f, meta.fps)).pos.get('pelvis')?.[0] ?? restX;
      worst = Math.max(worst, Math.abs(x - restX) * 1000);
    }
    if (worst > limits.maxRootOffset) add(`anim.json#actions.${name}`, Math.round(worst), `骨盆水平偏移 ≤ ${limits.maxRootOffset} u`, '位移请写在 moves.json 的积木参数里，动画要原地做');
  }

  // 6. 通用动作齐全
  for (const name of COMMON_ACTIONS) if (!rig.anims.has(name)) add(`anim.json#actions.${name}`, undefined, '缺少通用动作');
  return errors;
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "feat(bake): visual and skeleton checks for built fighters

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: 构建流水线与 CLI（`buildFighter`、`pnpm fg build`）

**Files:**
- Create: `packages/bake/src/build.ts`, `packages/bake/src/cli.ts`
- Create: `packages/bake/test/integration/mini/build.py`, `packages/bake/test/integration/mini/moves.json`
- Test: `packages/bake/test/integration/build.test.ts`

**Interfaces:**
- Consumes: `findBlender`、`runBlender`、`KIT_DIR`、`readRig`、`bakeFrames`、`checkVisual`、`animMetaSchema`；spec 的 `movesFileSchema`、`validateFighter`
- Produces:
  - `interface BuildReport { ok; errors: ValidationError[]; validation: ValidationReport | null; defaults: string[]; defaultBody: boolean; outDir: string }`
  - `buildFighter(dir, opts?: { blender?: string; outDir?: string }): Promise<BuildReport>`：在 `outDir` 写出 `fighter.glb`、`anim.json`、`frames.json`、`report.json`
  - `RUN_BUILD`：`run_build.py` 的绝对路径
  - CLI：`pnpm fg build <角色目录>`，构建通过时退出码为 0，否则为 1

- [ ] **Step 1: 写最小角色夹具**

`packages/bake/test/integration/mini/build.py`:
```python
# 最小角色：不做外形（自动套默认人偶），四个普通技共用一个出拳动作
PUNCH = {'upperArm_R': {'pitch': 90}}
for slot in ('5L', '5H', '2L', 'j.H'):
    kit.make_action('move_' + slot, 53, [(1, {}), (21, PUNCH), (23, PUNCH), (53, {})], active=(21, 23))
```

`packages/bake/test/integration/mini/moves.json`:
```json
{
  "specVersion": "0.3",
  "moves": {
    "5L": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 100 }], "damage": 30, "hitstun": 15, "blockstun": 10, "guard": "mid", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "5H": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 100 }], "damage": 30, "hitstun": 15, "blockstun": 10, "guard": "mid", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "2L": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 100 }], "damage": 30, "hitstun": 15, "blockstun": 10, "guard": "low", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "j.H": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 100 }], "damage": 30, "hitstun": 15, "blockstun": 10, "guard": "high", "knockdown": "none", "pushback": 300, "juggle": 1 }
  }
}
```

- [ ] **Step 2: 写失败测试 `packages/bake/test/integration/build.test.ts`**

```ts
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, it, expect } from 'vitest';
import { buildFighter } from '../../src/build';
import { findBlender } from '../../src/blender';
import { readRig } from '../../src/gltf';

const blender = findBlender();
const MINI = fileURLToPath(new URL('./mini/', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'arena-build-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe.skipIf(!blender)('构建流水线（需要 Blender 4.5）', () => {
  it('最小角色：Blender 重建 → 烘焙 → 校验全部通过', async () => {
    const r = await buildFighter(MINI, { blender: blender!, outDir: join(tmp, 'mini') });
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.defaultBody).toBe(true);
    expect(r.defaults).toHaveLength(15);
    const rig = await readRig(new Uint8Array(readFileSync(join(tmp, 'mini', 'fighter.glb'))));
    expect([...rig.anims.keys()]).toEqual(expect.arrayContaining(['move_5L', 'move_j.H', 'idle', 'win']));
  });
  it('真实 Blender 导出的 5L：攻击圆在身前约 0.68 m、肩高 1.42 m', async () => {
    const frames = JSON.parse(readFileSync(join(tmp, 'mini', 'frames.json'), 'utf8'));
    const m = frames.moves['5L'];
    expect([m.startup, m.active, m.recovery]).toEqual([20, 3, 30]);
    expect(m.lEff).toBeGreaterThan(760);
    expect(m.lEff).toBeLessThan(800);
    const tip = m.hit[0].at(-1);
    expect(Math.abs(tip.y - 1420)).toBeLessThan(5);
  });
  it('build.py 抛异常时返回 build.py 错误，不让进程崩溃', async () => {
    const dir = join(tmp, 'broken');
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(MINI, 'moves.json'), join(dir, 'moves.json'));
    writeFileSync(join(dir, 'build.py'), "raise RuntimeError('boom-from-build')\n");
    const r = await buildFighter(dir, { blender: blender!, outDir: join(tmp, 'broken-out') });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('build.py');
    expect(String(r.errors[0]!.actual)).toContain('boom-from-build');
  });
  it('角色目录缺少 moves.json 时直接报错', async () => {
    const dir = join(tmp, 'nomoves');
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(MINI, 'build.py'), join(dir, 'build.py'));
    const r = await buildFighter(dir, { blender: blender!, outDir: join(tmp, 'nomoves-out') });
    expect(r.errors[0]!.path).toBe('moves.json');
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm test:blender`
Expected: FAIL，提示无法解析 `../../src/build`。

- [ ] **Step 4: 写 `build.ts`**

```ts
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { movesFileSchema, validateFighter, type MovesFile, type ValidationError, type ValidationReport } from '@arena/spec';
import { animMetaSchema } from './anim';
import { findBlender, KIT_DIR, runBlender } from './blender';
import { readRig } from './gltf';
import { bakeFrames } from './moves';
import { checkVisual } from './visual';

export const RUN_BUILD = join(KIT_DIR, 'run_build.py');

export interface BuildReport {
  ok: boolean;
  errors: ValidationError[];
  validation: ValidationReport | null;
  defaults: string[];
  defaultBody: boolean;
  outDir: string;
}

const tail = (s: string, n: number) => (s.length > n ? '…' + s.slice(-n) : s);

/** 在干净 Blender 中执行 build.py → 导出 → 烘焙 → 校验；结果写入 outDir */
export async function buildFighter(dir: string, opts: { blender?: string; outDir?: string } = {}): Promise<BuildReport> {
  const fighterDir = resolve(dir);
  const outDir = resolve(opts.outDir ?? join(fighterDir, 'out'));
  const finish = (r: BuildReport): BuildReport => {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'report.json'), JSON.stringify(r, null, 2));
    return r;
  };
  const fail = (errors: ValidationError[]) => finish({ ok: false, errors, validation: null, defaults: [], defaultBody: false, outDir });

  if (!existsSync(join(fighterDir, 'build.py'))) return fail([{ path: 'build.py', actual: undefined, allowed: '角色目录必须包含 build.py' }]);
  if (!existsSync(join(fighterDir, 'moves.json'))) return fail([{ path: 'moves.json', actual: undefined, allowed: '角色目录必须包含 moves.json' }]);
  const blender = opts.blender ?? findBlender();
  if (!blender) throw new Error('找不到 Blender 4.5：请设置环境变量 ARENA_BLENDER 指向 blender.exe');

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const run = runBlender(blender, ['--python', RUN_BUILD, '--', fighterDir, outDir]);
  if (run.status !== 0 || !run.stdout.includes('ARENA_BUILD_OK')) {
    return fail([{ path: 'build.py', actual: tail(run.stderr + run.stdout, 2000), allowed: 'build.py 必须能在干净的 Blender 4.5 中无错误执行' }]);
  }

  const glb = readFileSync(join(outDir, 'fighter.glb'));
  const meta = animMetaSchema.parse(JSON.parse(readFileSync(join(outDir, 'anim.json'), 'utf8')));
  const movesRaw: unknown = JSON.parse(readFileSync(join(fighterDir, 'moves.json'), 'utf8'));
  const parsed = movesFileSchema.safeParse(movesRaw);
  if (!parsed.success) {
    return fail(validateFighter(movesRaw, { specVersion: '0.3', glbHash: '', moves: {} }).errors.filter(e => e.path.startsWith('moves.json')));
  }

  const rig = await readRig(new Uint8Array(glb));
  const glbHash = createHash('sha256').update(glb).digest('hex');
  const visual = checkVisual(rig, meta);
  const { frames, errors: bakeErrors } = bakeFrames(parsed.data as MovesFile, rig, meta, glbHash);
  writeFileSync(join(outDir, 'frames.json'), JSON.stringify(frames));
  const validation = validateFighter(movesRaw, frames);
  const errors = [...visual, ...bakeErrors, ...validation.errors];
  return finish({ ok: errors.length === 0, errors, validation, defaults: meta.defaults, defaultBody: meta.defaultBody, outDir });
}
```

- [ ] **Step 5: 写 `cli.ts`**

```ts
import { buildFighter } from './build';

const [cmd, dir] = process.argv.slice(2);
if (cmd !== 'build' || !dir) {
  console.error('用法: pnpm fg build <角色目录>');
  process.exit(2);
}
const r = await buildFighter(dir);
if (r.validation) console.log(`预算 ${r.validation.total} / ${r.validation.budget}`, JSON.stringify(r.validation.costs));
if (r.defaultBody) console.log('注意：没有自制外形，已使用默认人偶（不进美术榜）');
if (r.defaults.length) console.log(`使用了默认通用动作：${r.defaults.join(', ')}`);
for (const e of r.errors) {
  console.log(`✗ ${e.path}: ${JSON.stringify(e.actual)}（允许：${e.allowed}）${e.hint ? ` 提示：${e.hint}` : ''}`);
}
console.log(r.ok ? `✓ 构建通过：${r.outDir}` : `✗ 构建失败：${r.outDir}`);
process.exit(r.ok ? 0 : 1);
```

- [ ] **Step 6: 运行，确认通过**

Run: `pnpm test:blender`
Expected: 全部 PASS（`kit.test.ts` 和 `build.test.ts` 的 4 个用例）。

如果"最小角色"用例失败，并且报 `anim.json#actions.move_5L` 缺少动作，说明导出器没有收集到 NLA 上的动作：把 `export.py` 里的 `export_animation_mode='ACTIONS'` 改成 `'NLA_TRACKS'`（每条轨道导出为一个同名 animation），重跑，并在 ledger 里记一条 Ruling。

- [ ] **Step 7: 手动跑一次 CLI**

Run: `pnpm fg build packages/bake/test/integration/mini`
Expected: 输出 `✓ 构建通过：…`，退出码为 0；`packages/bake/test/integration/mini/out/` 下有 `fighter.glb`、`anim.json`、`frames.json`、`report.json`。看完后删掉这个 `out` 目录：`rm -rf packages/bake/test/integration/mini/out`。

- [ ] **Step 8: 运行全部单元测试和类型检查**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS（集成测试不在默认测试范围内）。

- [ ] **Step 9: 提交**

```bash
git add -A
git commit -m "feat(bake): buildFighter pipeline and fg build CLI

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: 示例角色一：纸鹤拳师 `paper-crane`（均衡型）

**Files:**
- Create: `fighters/paper-crane/build.py`, `fighters/paper-crane/moves.json`, `fighters/paper-crane/DESIGN.md`
- Test: `packages/bake/test/integration/fighters.test.ts`

**Interfaces:**
- Consumes: `buildFighter`；spec 的 `compileFighter`；sim 的 `runMatch`
- Produces: 一个能通过构建、可复现、能上场对战的角色包；`fighters.test.ts` 里的 `FIGHTERS` 列表（Task 11 往里追加）

- [ ] **Step 1: 写失败测试 `packages/bake/test/integration/fighters.test.ts`**

```ts
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, it, expect } from 'vitest';
import { compileFighter } from '@arena/spec';
import { makeTestFighter } from '@arena/spec/testing';
import { runMatch, type FrameInput, type InputSource } from '@arena/sim';
import { buildFighter } from '../../src/build';
import { findBlender } from '../../src/blender';

const blender = findBlender();
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'arena-fighters-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

export const FIGHTERS = ['paper-crane'];

/** 两份帧表的最大数值差（忽略 glbHash） */
function maxDiff(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (Array.isArray(a) && Array.isArray(b)) return a.length !== b.length ? Infinity : Math.max(0, ...a.map((v, i) => maxDiff(v, b[i])));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).filter(k => k !== 'glbHash').sort();
    const kb = Object.keys(b).filter(k => k !== 'glbHash').sort();
    if (ka.join() !== kb.join()) return Infinity;
    return Math.max(0, ...ka.map(k => maxDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])));
  }
  return a === b ? 0 : Infinity;
}

function randomSource(seed: number): InputSource {
  let s = seed >>> 0;
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
  const one = (): FrameInput => { const v = r(); return { dir: 1 + (v % 9), buttons: (v >>> 8) % 100 < 15 ? (v >>> 16) & 15 : 0 }; };
  return () => [one(), one()];
}

describe.skipIf(!blender)('示例角色（需要 Blender 4.5）', () => {
  for (const id of FIGHTERS) {
    it(`${id}：构建通过、自制外形、两次构建帧表一致、能上场对战`, async () => {
      const dir = join(ROOT, 'fighters', id);
      const a = await buildFighter(dir, { blender: blender!, outDir: join(tmp, `${id}-a`) });
      expect(a.errors).toEqual([]);
      expect(a.defaultBody).toBe(false);
      expect(a.validation!.total).toBeLessThanOrEqual(1000);
      const b = await buildFighter(dir, { blender: blender!, outDir: join(tmp, `${id}-b`) });
      const fa = JSON.parse(readFileSync(join(tmp, `${id}-a`, 'frames.json'), 'utf8'));
      const fb = JSON.parse(readFileSync(join(tmp, `${id}-b`, 'frames.json'), 'utf8'));
      expect(b.ok).toBe(true);
      expect(maxDiff(fa, fb)).toBeLessThanOrEqual(1);
      const moves = JSON.parse(readFileSync(join(dir, 'moves.json'), 'utf8'));
      const fighter = compileFighter(id, moves, fa);
      const { world } = runMatch(fighter, makeTestFighter('dummy'), randomSource(5), { maxFrames: 1200 });
      expect(world.frame).toBeGreaterThan(100); // 随机对局可能提前结束，这里只验证能正常运行
    });
  }
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test:blender`
Expected: FAIL。`paper-crane` 用例报 `build.py` 错误："角色目录必须包含 build.py"。

- [ ] **Step 3: 写 `fighters/paper-crane/moves.json`**

```json
{
  "specVersion": "0.3",
  "moves": {
    "5L": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 90 }], "damage": 40, "hitstun": 16, "blockstun": 12, "guard": "mid", "knockdown": "none", "pushback": 300, "juggle": 1, "cancel": ["special"] },
    "5H": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 110 }], "damage": 100, "hitstun": 22, "blockstun": 16, "guard": "mid", "knockdown": "none", "pushback": 450, "juggle": 1, "cancel": ["special"] },
    "2L": { "block": "strike", "attackParts": [{ "from": "shin_R", "to": "foot_R_tip", "radius": 90 }], "damage": 30, "hitstun": 15, "blockstun": 11, "guard": "low", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "j.H": { "block": "strike", "attackParts": [{ "from": "shin_R", "to": "foot_R_tip", "radius": 110 }], "damage": 80, "hitstun": 18, "blockstun": 14, "guard": "high", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "5SP": { "block": "projectile", "attackParts": [], "damage": 60, "hitstun": 18, "blockstun": 14, "guard": "mid", "knockdown": "none", "pushback": 400, "juggle": 1, "projectile": { "speed": 55, "radius": 140, "lifetime": 100, "hits": 1, "from": "hand_R_tip" } },
    "2SP": { "block": "anti_air", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 140 }], "damage": 110, "hitstun": 20, "blockstun": 12, "guard": "mid", "knockdown": "hard", "pushback": 300, "juggle": 2, "invuln": { "kind": "air", "frames": 8 }, "antiAir": { "rise": 900 } },
    "super": { "block": "anti_air", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 160 }, { "from": "foreArm_L", "to": "hand_L_tip", "radius": 160 }], "damage": 220, "hitstun": 30, "blockstun": 20, "guard": "mid", "knockdown": "hard", "pushback": 500, "juggle": 3, "invuln": { "kind": "all", "frames": 12 }, "antiAir": { "rise": 1200 } }
  }
}
```

- [ ] **Step 4: 写 `fighters/paper-crane/build.py`**

```python
# 纸鹤拳师：白纸折叠的轻盈身形，红色腰带、斗笠、背后一对纸翼。
# 打法：远程纸鹤牵制，对手跳进来就用升鹤对空。
S = kit.STANCE
W = kit.pose_with

PAPER = kit.material('paper', color=(0.93, 0.91, 0.86), roughness=0.9)
CREASE = kit.material('crease', color=(0.75, 0.72, 0.66), roughness=0.9)
RED = kit.material('sash', color=(0.75, 0.08, 0.10), roughness=0.6)
INK = kit.material('ink', color=(0.05, 0.05, 0.06), roughness=0.4)

# 外形
kit.add_part('pelvis', 'lathe', None, profile=[(0.0, -0.05), (0.17, -0.02), (0.15, 0.12), (0.0, 0.14)], segments=6, material=PAPER)
kit.add_part('spine', 'box', (0.22, 0.20, 0.22), offset=(0, 0, 0.10), material=PAPER)
kit.add_part('spine', 'torus', (0.13, 0.025), offset=(0, 0, 0.04), material=RED)
kit.add_part('chest', 'extrude', None, profile=[(-0.12, 0.0), (0.12, 0.0), (0.16, 0.22), (-0.16, 0.22)], depth=0.26, material=PAPER)
kit.add_part('neck', 'cylinder', (0.045, 0.10), offset=(0, 0, 0.05), material=CREASE)
kit.add_part('head', 'sphere', (0.10, 0.09, 0.11), offset=(0, 0, 0.10), material=PAPER)
kit.add_part('head', 'cone', (0.16, 0.12), offset=(0, 0, 0.20), material=CREASE)
kit.add_part('head', 'box', (0.02, 0.10, 0.012), offset=(0.095, 0, 0.11), material=INK)
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'capsule', (0.045, 0.22), offset=(0, 0, -0.15), material=PAPER)
    kit.add_part('foreArm_' + side, 'cone', (0.09, 0.24), offset=(0, 0, -0.13), rotation=(180, 0, 0), material=PAPER)
    kit.add_part('hand_' + side, 'box', (0.07, 0.05, 0.08), offset=(0, 0, -0.05), material=CREASE)
    kit.add_part('thigh_' + side, 'capsule', (0.06, 0.30), offset=(0, 0, -0.21), material=PAPER)
    kit.add_part('shin_' + side, 'cylinder', (0.05, 0.40), offset=(0, 0, -0.21), material=PAPER)
    kit.add_part('foot_' + side, 'box', (0.17, 0.07, 0.04), offset=(0.07, 0, -0.06), material=INK)
WING = [(0.0, 0.0), (-0.35, 0.25), (-0.10, 0.05)]
kit.add_part('chest', 'extrude', None, profile=WING, depth=0.02, offset=(-0.12, 0.12, 0.15), material=PAPER)
kit.add_part('chest', 'extrude', None, profile=WING, depth=0.02, offset=(-0.12, -0.12, 0.15), material=PAPER)

# 招式姿势
PULL_R = W(S, upperArm_R={'pitch': 10}, foreArm_R={'pitch': 120})
JAB = W(S, upperArm_R={'pitch': 90}, foreArm_R={'pitch': 0})
WIND_H = W(S, spine={'pitch': -10}, upperArm_R={'pitch': -30}, foreArm_R={'pitch': 100})
PALM = W(S, spine={'pitch': 15}, chest={'pitch': 10}, upperArm_R={'pitch': 65}, foreArm_R={'pitch': 0},
         thigh_L={'pitch': 35}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
LOWKICK = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
            foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
TUCKISH = W(S, thigh_R={'pitch': 80}, shin_R={'pitch': -100}, thigh_L={'pitch': 60}, shin_L={'pitch': -100})
AIRKICK = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': 10}, thigh_L={'pitch': 40}, shin_L={'pitch': -100})
WIND_T = W(S, upperArm_R={'pitch': -50}, foreArm_R={'pitch': 90})
RELEASE = W(S, chest={'pitch': 10}, upperArm_R={'pitch': 60}, foreArm_R={'pitch': 0})
PREP = W(S, pelvis={'loc': (0, 0, -0.15)}, thigh_L={'pitch': 45}, shin_L={'pitch': -80},
         thigh_R={'pitch': 30}, shin_R={'pitch': -70}, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 60})
RISE = W(S, spine={'pitch': -5}, upperArm_R={'pitch': 160}, foreArm_R={'pitch': 0}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
STORM = W(S, head={'pitch': -20}, upperArm_R={'pitch': 170}, foreArm_R={'pitch': 0},
          upperArm_L={'pitch': 170}, foreArm_L={'pitch': 0})

# 招式动作：(帧, 姿势)；前摇 = active 开始帧 - 1
kit.make_action('move_5L', 30, [(1, S), (6, PULL_R), (12, JAB), (14, JAB), (30, S)], active=(12, 14))
kit.make_action('move_5H', 46, [(1, S), (9, WIND_H), (18, PALM), (22, PALM), (46, S)], active=(19, 22))
kit.make_action('move_2L', 37, [(1, S), (8, CHAMBER), (15, LOWKICK), (17, LOWKICK), (37, S)], active=(15, 17))
kit.make_action('move_j.H', 44, [(1, S), (8, TUCKISH), (16, AIRKICK), (21, AIRKICK), (44, S)], active=(16, 21))
kit.make_action('move_5SP', 49, [(1, S), (10, WIND_T), (20, RELEASE), (23, RELEASE), (49, S)], active=(21, 23), spawn=21)
kit.make_action('move_2SP', 48, [(1, S), (6, PREP), (13, RISE), (18, RISE), (48, S)], active=(13, 18))
kit.make_action('move_super', 58, [(1, S), (7, PREP), (15, STORM), (22, STORM), (58, S)], active=(15, 22))
```

- [ ] **Step 5: 写 `fighters/paper-crane/DESIGN.md`**

```markdown
# 纸鹤拳师 paper-crane

- **形象**：白纸折叠的轻盈拳师，红腰带、斗笠、背后一对纸翼，喇叭形纸袖。
- **定位**：均衡型，远程牵制加对空反击。
- **预期打法**：
  - 中距离用 `5SP` 纸鹤逼对手行动；
  - 对手跳进来就用 `2SP` 升鹤（前 8 帧对空中攻击无敌）；
  - 近身用 `5L` 取消成纸鹤，或者用 `2L` 低扫；
  - 能量满后用超必杀"千鹤风暴"（全身无敌的双臂上升）反制压制。
- **弱点**：升鹤和千鹤被防后收招很长；`5H` 前摇 18 帧，容易被抢先打断。
```

- [ ] **Step 6: 构建并按校验结果微调**

Run: `pnpm fg build fighters/paper-crane`
Expected: `✓ 构建通过`，预算 ≤ 1000，并且没有"默认人偶"提示。

如果校验器报 `frames.json#moves.<槽位>.startup` 或 `.recovery` 低于允许值（这说明实际臂展比设计估算的大），按报错里的允许值调整 `build.py` 中对应动作：把 `active` 的开始帧、结束帧和其后的关键帧整体后移，使前摇不少于允许值；收招不足就加长动作总帧数。然后重跑，直到通过。每做一次调整，在 ledger 里记一条 Ruling，写明"槽位、原帧数 → 新帧数、校验器给出的允许值"。

如果报 `fighter.glb#bounds.width`，把翅膀轮廓的 `-0.35` 改成 `-0.30` 再重跑。

确认通过后删掉构建产物：`rm -rf fighters/paper-crane/out`（这个目录已被 gitignore）。

- [ ] **Step 7: 运行集成测试**

Run: `pnpm test:blender`
Expected: 全部 PASS，包括 `paper-crane` 用例：两次构建一致，对局能正常跑起来。

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "feat(fighters): paper-crane example fighter built with arena_kit

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: 示例角色二：黄铜冲角 `brass-ram`（突进压制型）

**Files:**
- Create: `fighters/brass-ram/build.py`, `fighters/brass-ram/moves.json`, `fighters/brass-ram/DESIGN.md`
- Modify: `packages/bake/test/integration/fighters.test.ts`（`FIGHTERS` 列表）

**Interfaces:**
- Consumes: 同 Task 10
- Produces: 第二个示例角色。两个角色风格和打法明显不同，供 P0c 渲染和对战使用。

- [ ] **Step 1: 把 brass-ram 加入测试列表（先让测试失败）**

`fighters.test.ts` 中：
```ts
export const FIGHTERS = ['paper-crane', 'brass-ram'];
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test:blender`
Expected: `brass-ram` 用例 FAIL，报"角色目录必须包含 build.py"；`paper-crane` 用例 PASS。

- [ ] **Step 3: 写 `fighters/brass-ram/moves.json`**

```json
{
  "specVersion": "0.3",
  "moves": {
    "5L": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 100 }], "damage": 45, "hitstun": 16, "blockstun": 12, "guard": "mid", "knockdown": "none", "pushback": 350, "juggle": 1 },
    "5H": { "block": "strike", "attackParts": [{ "from": "foreArm_R", "to": "hand_R_tip", "radius": 120 }], "damage": 120, "hitstun": 22, "blockstun": 16, "guard": "mid", "knockdown": "none", "pushback": 500, "juggle": 1 },
    "2L": { "block": "strike", "attackParts": [{ "from": "shin_R", "to": "foot_R_tip", "radius": 90 }], "damage": 35, "hitstun": 15, "blockstun": 11, "guard": "low", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "j.H": { "block": "strike", "attackParts": [{ "from": "thigh_R", "to": "shin_R", "radius": 150 }], "damage": 90, "hitstun": 18, "blockstun": 14, "guard": "high", "knockdown": "none", "pushback": 300, "juggle": 1 },
    "6SP": { "block": "rush", "attackParts": [{ "from": "head", "to": "head_tip", "radius": 160 }], "damage": 100, "hitstun": 20, "blockstun": 14, "guard": "mid", "knockdown": "soft", "pushback": 600, "juggle": 1, "rush": { "distance": 1800, "fromFrame": 4, "toFrame": 12 } },
    "super": { "block": "rush", "attackParts": [{ "from": "head", "to": "head_tip", "radius": 180 }], "damage": 260, "hitstun": 30, "blockstun": 20, "guard": "mid", "knockdown": "hard", "pushback": 700, "juggle": 2, "invuln": { "kind": "all", "frames": 8 }, "rush": { "distance": 2600, "fromFrame": 6, "toFrame": 20 } }
  }
}
```

- [ ] **Step 4: 写 `fighters/brass-ram/build.py`**

```python
# 黄铜冲角：厚重的黄铜蒸汽机器人，钢制羊角、胸口红色炉心。
# 打法：用冲角突进撞进对手身边，近身用勾拳和低扫压制。
S = kit.STANCE
W = kit.pose_with

BRASS = kit.material('brass', color=(0.78, 0.56, 0.20), metallic=0.9, roughness=0.35)
STEEL = kit.material('steel', color=(0.35, 0.36, 0.38), metallic=0.8, roughness=0.45)
GLOW = kit.material('core', color=(0.9, 0.2, 0.1), emissive=(1.0, 0.25, 0.1), emissive_strength=4.0)

# 外形
kit.add_part('pelvis', 'box', (0.34, 0.28, 0.18), offset=(0, 0, 0.04), material=STEEL)
kit.add_part('spine', 'cylinder', (0.13, 0.22), offset=(0, 0, 0.10), material=STEEL)
kit.add_part('chest', 'box', (0.42, 0.36, 0.30), offset=(0.02, 0, 0.10), material=BRASS)
kit.add_part('chest', 'sphere', (0.05, 0.05, 0.05), offset=(0.22, 0, 0.12), material=GLOW)
kit.add_part('neck', 'cylinder', (0.06, 0.10), offset=(0, 0, 0.05), material=STEEL)
kit.add_part('head', 'box', (0.20, 0.18, 0.16), offset=(0.02, 0, 0.08), material=BRASS)
kit.add_part('head', 'torus', (0.09, 0.03), offset=(0, 0.10, 0.12), rotation=(90, 0, 0), material=STEEL)
kit.add_part('head', 'torus', (0.09, 0.03), offset=(0, -0.10, 0.12), rotation=(90, 0, 0), material=STEEL)
for side in ('L', 'R'):
    kit.add_part('upperArm_' + side, 'sphere', (0.11, 0.11, 0.10), material=BRASS)
    kit.add_part('upperArm_' + side, 'cylinder', (0.055, 0.28), offset=(0, 0, -0.15), material=STEEL)
    kit.add_part('foreArm_' + side, 'cylinder', (0.075, 0.26), offset=(0, 0, -0.13), material=BRASS)
    kit.add_part('hand_' + side, 'box', (0.12, 0.11, 0.11), offset=(0, 0, -0.05), material=STEEL)
    kit.add_part('thigh_' + side, 'cylinder', (0.07, 0.40), offset=(0, 0, -0.21), material=STEEL)
    kit.add_part('shin_' + side, 'cylinder', (0.085, 0.40), offset=(0, 0, -0.21), material=BRASS)
    kit.add_part('foot_' + side, 'box', (0.22, 0.12, 0.06), offset=(0.07, 0, -0.06), material=STEEL)

# 招式姿势
PULL = W(S, upperArm_R={'pitch': 20}, foreArm_R={'pitch': 120})
HOOK = W(S, upperArm_R={'pitch': 80}, foreArm_R={'pitch': 20})
WIND_H = W(S, spine={'pitch': -10}, upperArm_R={'pitch': -30}, foreArm_R={'pitch': 100})
HAMMER = W(S, spine={'pitch': 15}, chest={'pitch': 10}, upperArm_R={'pitch': 65}, foreArm_R={'pitch': 0},
           thigh_L={'pitch': 35}, shin_L={'pitch': -20})
CHAMBER = W(S, thigh_R={'pitch': 70}, shin_R={'pitch': -90})
LOWKICK = W(S, pelvis={'loc': (0, 0, -0.25)}, spine={'pitch': 10}, thigh_R={'pitch': 50}, shin_R={'pitch': 20},
            foot_R={'pitch': -20}, thigh_L={'pitch': 60}, shin_L={'pitch': -90})
KNEE = W(S, thigh_R={'pitch': 95}, shin_R={'pitch': -100}, thigh_L={'pitch': 30}, shin_L={'pitch': -60})
CHARGE = W(S, spine={'pitch': 30}, chest={'pitch': 10}, head={'pitch': 20}, upperArm_R={'pitch': 10}, upperArm_L={'pitch': 10})
CROUCH_WIND = W(kit.CROUCH, spine={'pitch': 25})
RAMPAGE = W(CHARGE, upperArm_R={'pitch': 70}, foreArm_R={'pitch': 0}, upperArm_L={'pitch': 70}, foreArm_L={'pitch': 0})

# 招式动作
kit.make_action('move_5L', 29, [(1, S), (5, PULL), (11, HOOK), (13, HOOK), (29, S)], active=(11, 13))
kit.make_action('move_5H', 50, [(1, S), (9, WIND_H), (19, HAMMER), (24, HAMMER), (50, S)], active=(20, 24))
kit.make_action('move_2L', 37, [(1, S), (8, CHAMBER), (15, LOWKICK), (17, LOWKICK), (37, S)], active=(15, 17))
kit.make_action('move_j.H', 36, [(1, S), (7, KNEE), (13, KNEE), (18, KNEE), (36, S)], active=(13, 18))
kit.make_action('move_6SP', 47, [(1, S), (4, CHARGE), (21, CHARGE), (47, S)], active=(17, 21))
kit.make_action('move_super', 72, [(1, S), (10, CROUCH_WIND), (24, RAMPAGE), (30, RAMPAGE), (72, S)], active=(25, 30))
```

- [ ] **Step 5: 写 `fighters/brass-ram/DESIGN.md`**

```markdown
# 黄铜冲角 brass-ram

- **形象**：厚重的黄铜蒸汽机器人，钢制羊角、胸口红色炉心、方块拳套。
- **定位**：突进压制型，没有飞行道具，也没有对空技。
- **预期打法**：
  - 用 `6SP` 冲角（1.8 m 突进，击倒）撞进对手身边；
  - 近身用 `5L` 勾拳、`2L` 低扫做上下择；
  - 跳入用 `j.H` 膝压；
  - 能量满后用超必杀"暴走冲撞"（2.6 m 突进，前 8 帧全身无敌）穿过对手的牵制。
- **弱点**：冲角被防后收招 26 帧，容易被反击；没有对空手段，怕对手的空中压制。
```

- [ ] **Step 6: 构建并按校验结果微调**

Run: `pnpm fg build fighters/brass-ram`
Expected: `✓ 构建通过`，预算 ≤ 1000，并且没有"默认人偶"提示。

如果出现 `startup`、`recovery` 或 `bounds.width` 报错，按 Task 10 Step 6 的方法调整并记录 Ruling。

确认通过后：`rm -rf fighters/brass-ram/out`。

- [ ] **Step 7: 运行全部测试**

Run: `pnpm test:blender && pnpm test && pnpm typecheck`
Expected: 全部 PASS。两个示例角色都能构建、可复现、能上场对战。

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "feat(fighters): brass-ram example fighter built with arena_kit

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## 完成标准（对应 spec §10 中属于 P0b 的部分）

- [ ] `pnpm test`（单元测试）、`pnpm typecheck`、`pnpm test:blender`（集成测试）全部通过。
- [ ] `blender-kit` 提供：标准模板（锁定的骨架）、`arena_kit`（8 种部件形状、语义关节角、带标记的动作、贴图之外的材质）、15 个默认通用动作、默认人偶。
- [ ] `bake` 从真实 Blender 导出的 GLB 烘焙出 P0a 校验器能接受的 `frames.json`；外观检查覆盖三角面、贴图、包围盒、躯干不透明度、骨盆偏移、骨架是否被改动。
- [ ] 两个示例角色在干净环境里两次重建的帧表一致（±1 u），编译后能在 `@arena/sim` 里正常对局。
- [ ] `pnpm fg build <目录>` 给出中文报错、成本明细，以及是否使用默认资源的提示。
