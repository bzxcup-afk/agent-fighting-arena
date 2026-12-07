# S3 蒙皮衣物积木与预览近景（T1 + T4）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给参赛模型两块蒙皮衣物积木 `kit.add_sleeve`（沿骨链的连续袖管 / 裤管）和 `kit.add_skirt`（跟着双腿走的下摆），配齐导出前检查、烘焙校验、布衣与硬壳两份外形范例；再让 `blender_view` 能对准骨骼拍近景、`arena_render_preview` 的三视图加一张上半身近景。

**Architecture:** 新文件 `arena_kit/cloth.py` 用 bmesh 生成网格，自带 UV、平滑着色，并写入顶点组权重；网格以 OBJECT 方式挂在骨架下，加 Armature 修改器，导出时走已经验证过的蒙皮管线（`export_skins=True`）。Python 侧在导出前检查顶点组，`packages/bake` 的 `checkVisual` 做权威校验（关节只能是本角色存在的标准骨、每顶点最多 4 个影响、权重和为 1），并修正躯干检查：蒙皮网格只有在关节含 `pelvis` / `spine` / `chest` 时才算躯干。判定只由骨骼和 `moves.json` 决定，衣物不影响判定。

**Tech Stack:** Python（Blender 4.5 `bpy` / `bmesh`，`unittest`）、TypeScript（`@gltf-transform/core`、Vitest、zod）、Babylon.js 预览页。

**Spec:** [S3 外形工具设计](../../specs/2026-12-05-s3-appearance-tools-design.md) 第一批第 1、4、5 项；[S3 赛季计划](../../specs/2026-12-07-s3-season-plan.md) T1、T4。

## Global Constraints

- 判定（受击框、攻击部位）只由骨骼和 `moves.json` 决定，外形工具一律不影响判定。
- 三角面 ≤ 20000、贴图 ≤ 4 张 × 2048² 的上限不变；构建产物逐字节确定。
- 蒙皮权重只允许指向标准骨骼（含 `body` 启用的翅膀 / 尾巴组）；每个顶点权重和为 1；影响骨数 ≤ 4（glTF 限制）。
- 工具保持「积木」层级（「一条袖子」而不是「一个武僧」），返回 Blender 对象，作者可以继续用 bpy 改。
- 范例两种都给：布衣范例和硬壳范例，避免所有模型都改去做布衣。
- `add_sleeve` / `add_skirt` 各计 1 个作者部件（`STATE['parts']`）。
- 写文件用 LF 行尾。改了 `packages/` 合并后要 `pnpm docker:image` 重建镜像；有战役在跑时不合并。共享主目录有其他会话，单独开工作树（分支 `feat/s3-cloth-tools`）；只 `git add` 具体文件。
- Blender 相关测试需要本机 Blender 4.5：Python 单测经 `pnpm test:blender -- packages/bake/test/integration/kit.test.ts` 运行（它在 Blender 里跑 `packages/blender-kit/tests/run.py`）。

## Review Focus

1. **体型缩放后的骨架**：`manifest.json` 的 `body` 改了身高、手臂长后，袖管仍贴着缩放后的骨骼（取骨骼的 `head_local` / `tail_local`，不读 `skeleton.json` 的常数）。Task 1 有测试。
2. **骨链不连续或骨骼不存在**（如 `['upperArm_L', 'shin_L']`、`['wing_L']` 但没启用翅膀）：报中文 `ValueError`，说明要传父子相连的骨骼。Task 1 有测试。
3. **只有袖子没有躯干部件的角色**：躯干检查必须报错，不能因为“有蒙皮网格”就放过。Task 3 有测试。
4. **作者用 bpy 自己写的蒙皮**：顶点组名字不是骨骼、某些顶点没有权重时，导出前给出能看懂的错误，而不是导出一个顶点飞到原点的模型。Task 2 有测试。
5. **构建确定性**：带袖子和下摆的角色在两个干净目录各构建一次，`fighter.glb` 逐字节相同（`canonicalize_meshes` 会重排面，要确认顶点组和 UV 跟着保留）。Task 4 有测试。

---

### Task 1: `kit.add_sleeve` 与 `kit.add_skirt`

**Files:**
- Create: `packages/blender-kit/arena_kit/cloth.py`
- Modify: `packages/blender-kit/arena_kit/__init__.py`
- Test: `packages/blender-kit/tests/test_cloth.py`

**Interfaces:**
- Produces:
  - `add_sleeve(bones, radii, material=None, segments=12, rings=6, blend=0.2, name=None) -> bpy.types.Object`
    - `bones`：父子相连的骨骼链，如 `['upperArm_L', 'foreArm_L']`、`['thigh_R', 'shin_R']`
    - `radii`：每个关节处的半径，长度 = `len(bones) + 1`（起点、每个中间关节、终点），之间线性插值
    - `rings`：每根骨骼上的环数
    - `blend`：关节两侧权重渐变的总宽度，占骨骼长度的比例（0–1）
  - `add_skirt(top, bottom, length, material=None, segments=24, rings=8, depth=0.8, follow=0.8, name=None) -> bpy.types.Object`
    - 环中心在 `pelvis` 头部的正下方，从 `pelvis` 高度往下 `length` 米；`top` / `bottom` 是左右半径，前后半径乘 `depth`
    - 权重：第 t 层（0 = 顶、1 = 底），方位角 a（y = sin a 指向左）：`L = (1 + sin a) / 2`，`thigh_L = t·follow·L`、`thigh_R = t·follow·(1 − L)`、`pelvis = 1 − t·follow`
  - 两者都：以 OBJECT 方式挂在骨架下（`obj.parent = armature()`，`parent_type = 'OBJECT'`），加名为 `Armature` 的 ARMATURE 修改器指向骨架；平滑着色；生成名为 `UVMap` 的 UV（u 沿圆周 0→1，v 沿长度 0→1）；`STATE['parts'] += 1`

- [ ] **Step 1: 写失败的测试**

```python
# packages/blender-kit/tests/test_cloth.py
import unittest

import bpy
import arena_kit as kit


def weights(obj, vi):
    return {obj.vertex_groups[g.group].name: g.weight for g in obj.data.vertices[vi].groups if g.weight > 0}


class SleeveTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_sleeve_is_skinned_tube_with_uv(self):
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05], segments=12, rings=6)
        self.assertEqual(s.parent, kit.armature())
        self.assertEqual(s.parent_type, 'OBJECT')
        mods = [m for m in s.modifiers if m.type == 'ARMATURE']
        self.assertEqual(len(mods), 1)
        self.assertEqual(mods[0].object, kit.armature())
        self.assertEqual(len(s.data.vertices), 12 * (2 * 6 + 1))
        self.assertIn('UVMap', s.data.uv_layers)
        self.assertTrue(all(p.use_smooth for p in s.data.polygons))
        self.assertEqual(kit.STATE['parts'], 1)

    def test_sleeve_weights_sum_to_one_and_blend_at_elbow(self):
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05], segments=12, rings=6, blend=0.2)
        for v in s.data.vertices:
            self.assertAlmostEqual(sum(g.weight for g in v.groups), 1.0, places=5)
        top = weights(s, 0)
        self.assertEqual(top, {'upperArm_L': 1.0})
        elbow = weights(s, 12 * 6)  # 第 6 环正好在肘部
        self.assertAlmostEqual(elbow['upperArm_L'], 0.5, places=5)
        self.assertAlmostEqual(elbow['foreArm_L'], 0.5, places=5)
        end = weights(s, len(s.data.vertices) - 1)
        self.assertEqual(end, {'foreArm_L': 1.0})

    def test_sleeve_follows_bone_positions_and_radii(self):
        arm = kit.armature()
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05], segments=12, rings=6)
        shoulder = arm.matrix_world @ arm.data.bones['upperArm_L'].head_local
        ring0 = [s.matrix_world @ s.data.vertices[k].co for k in range(12)]
        center = sum(ring0, ring0[0] * 0) / 12
        self.assertLess((center - shoulder).length, 1e-4)
        self.assertAlmostEqual((ring0[0] - center).length, 0.07, places=4)

    def test_sleeve_rejects_bad_chains(self):
        with self.assertRaises(ValueError):
            kit.add_sleeve(['upperArm_L', 'shin_L'], [0.1, 0.1, 0.1])
        with self.assertRaises(ValueError):
            kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.1, 0.1])
        with self.assertRaises(ValueError):
            kit.add_sleeve(['wing_L'], [0.1, 0.1])  # 没启用翅膀，骨架里没有这根骨
        with self.assertRaises(ValueError):
            kit.add_sleeve(['upperArm_L'], [0.1, -0.1])


class SkirtTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_skirt_weights(self):
        s = kit.add_skirt(0.18, 0.3, 0.5, segments=24, rings=8, follow=0.8)
        self.assertEqual(len(s.data.vertices), 24 * 9)
        for v in s.data.vertices:
            self.assertAlmostEqual(sum(g.weight for g in v.groups), 1.0, places=5)
        self.assertEqual(weights(s, 0), {'pelvis': 1.0})
        bottom_left = weights(s, 8 * 24 + 6)  # 最底一环，方位角 90°（正左）
        self.assertAlmostEqual(bottom_left['pelvis'], 0.2, places=5)
        self.assertAlmostEqual(bottom_left['thigh_L'], 0.8, places=5)
        self.assertNotIn('thigh_R', bottom_left)
        self.assertEqual(kit.STATE['parts'], 1)

    def test_skirt_hangs_from_pelvis(self):
        arm = kit.armature()
        pz = (arm.matrix_world @ arm.data.bones['pelvis'].head_local).z
        s = kit.add_skirt(0.18, 0.3, 0.5)
        zs = [(s.matrix_world @ v.co).z for v in s.data.vertices]
        self.assertAlmostEqual(max(zs), pz, places=4)
        self.assertAlmostEqual(min(zs), pz - 0.5, places=4)


class ScaledBodyTest(unittest.TestCase):
    def test_sleeve_tracks_scaled_skeleton(self):
        kit.reset()
        kit.new_fighter()
        kit.scale_skeleton({'height': 1.1, 'arm': 1.1, 'leg': 1.0, 'wings': False, 'tail': False})
        arm = kit.armature()
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05], segments=12, rings=6)
        wrist = arm.matrix_world @ arm.data.bones['foreArm_L'].tail_local
        last = [s.matrix_world @ s.data.vertices[-1 - k].co for k in range(12)]
        center = sum(last, last[0] * 0) / 12
        self.assertLess((center - wrist).length, 1e-4)
```

> `scale_skeleton` 的真实参数形状以 `arena_kit/body.py` 为准（`body_from_dir` 读 `manifest.json`）；写测试前先读 `body.py`，按它接受的参数改 `ScaledBodyTest`。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: FAIL，输出里有 `AttributeError: module 'arena_kit' has no attribute 'add_sleeve'`

- [ ] **Step 3: 实现 `cloth.py`**

```python
# packages/blender-kit/arena_kit/cloth.py
"""蒙皮衣物积木：连续网格 + 顶点组权重，跟着骨骼变形。判定不受影响（只由骨骼和 moves.json 决定）。"""
import math

import bmesh
import bpy
from mathutils import Vector

from .skeleton import armature
from .state import STATE


def _frame(d):
    d = d.normalized()
    a = Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 1, 0))
    u = d.cross(a).normalized()
    return u, d.cross(u).normalized()


def _skinned_object(name, bm, material, groups):
    """bm 的顶点顺序与 groups[i]（{骨骼名: 权重}）一一对应。"""
    arm = armature()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    if material is not None:
        mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = arm
    obj.parent_type = 'OBJECT'
    obj.matrix_parent_inverse = arm.matrix_world.inverted()
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    vgs = {}
    for i, g in enumerate(groups):
        for bone, w in g.items():
            if w <= 0:
                continue
            if bone not in vgs:
                vgs[bone] = obj.vertex_groups.new(name=bone)
            vgs[bone].add([i], w, 'REPLACE')
    STATE['parts'] += 1
    return obj


def _uv_tube(bm, rows, segments):
    """rows：每环的顶点列表；给侧面建面并写 UV（u 沿圆周、v 沿长度）。"""
    uv = bm.loops.layers.uv.new('UVMap')
    n = len(rows) - 1
    for i in range(n):
        for k in range(segments):
            k2 = (k + 1) % segments
            f = bm.faces.new((rows[i][k], rows[i][k2], rows[i + 1][k2], rows[i + 1][k]))
            coords = ((k, i), (k + 1, i), (k + 1, i + 1), (k, i + 1))
            for loop, (a, b) in zip(f.loops, coords):
                loop[uv].uv = (a / segments, b / n)


def add_sleeve(bones, radii, material=None, segments=12, rings=6, blend=0.2, name=None):
    """蒙皮袖管 / 裤管：沿父子相连的骨骼链（如 ['upperArm_L', 'foreArm_L']）生成一条连续管子，关节处权重渐变，
    弯肘、屈膝时网格连续变形而不是两段硬块。radii 是起点、每个中间关节、终点的半径（长度 = 骨骼数 + 1），之间线性插值。
    blend 是关节两侧权重渐变的总宽度（占骨骼长度的比例）。自带 UV 和平滑着色，计 1 个部件；返回 Blender 对象。"""
    arm = armature()
    if not bones:
        raise ValueError('kit.add_sleeve：bones 至少要有一根骨骼')
    for b in bones:
        if b not in arm.data.bones:
            raise ValueError('kit.add_sleeve：骨架里没有 %s（翅膀、尾巴要先在 manifest.json 的 body 里启用）' % b)
    for a, b in zip(bones, bones[1:]):
        parent = arm.data.bones[b].parent
        if parent is None or parent.name != a:
            raise ValueError('kit.add_sleeve：骨骼要父子相连，%s 的父骨骼不是 %s' % (b, a))
    if len(radii) != len(bones) + 1:
        raise ValueError('kit.add_sleeve：radii 需要 %d 个（起点、每个中间关节、终点）' % (len(bones) + 1))
    if any(r <= 0 for r in radii):
        raise ValueError('kit.add_sleeve：半径必须大于 0')
    if not 0 <= blend <= 1:
        raise ValueError('kit.add_sleeve：blend 要在 0–1 之间')
    mw = arm.matrix_world
    pts = [mw @ arm.data.bones[b].head_local for b in bones] + [mw @ arm.data.bones[bones[-1]].tail_local]
    bm = bmesh.new()
    rows, groups = [], []
    half = blend / 2
    for bi, bone in enumerate(bones):
        p0, p1 = pts[bi], pts[bi + 1]
        u, v = _frame(p1 - p0)
        first = 0 if bi == 0 else 1  # 中间关节那一环只建一次
        for j in range(first, rings + 1):
            s = j / rings
            c = p0.lerp(p1, s)
            r = radii[bi] + (radii[bi + 1] - radii[bi]) * s
            w = {bone: 1.0}
            if half > 0 and s > 1 - half and bi + 1 < len(bones):
                t = (s - (1 - half)) / blend
                w = {bone: 1 - t, bones[bi + 1]: t}
            elif half > 0 and s < half and bi > 0:
                t = (half - s) / blend
                w = {bone: 1 - t, bones[bi - 1]: t}
            if s == 1 and bi + 1 < len(bones):
                w = {bone: 0.5, bones[bi + 1]: 0.5} if half > 0 else {bones[bi + 1]: 1.0}
            row = []
            for k in range(segments):
                a = 2 * math.pi * k / segments
                row.append(bm.verts.new(c + r * (math.cos(a) * u + math.sin(a) * v)))
                groups.append(w)
            rows.append(row)
    _uv_tube(bm, rows, segments)
    return _skinned_object(name or 'sleeve_%s' % bones[0], bm, material, groups)


def add_skirt(top, bottom, length, material=None, segments=24, rings=8, depth=0.8, follow=0.8, name=None):
    """蒙皮下摆 / 长袍下摆：从骨盆高度往下垂 length 米，顶部半径 top、底部半径 bottom（左右方向；前后乘 depth）。
    越往下越跟着同侧大腿走（底部跟随比例 follow），抬腿、踢腿时下摆随腿摆动，而不是被腿穿过。
    自带 UV 和平滑着色，计 1 个部件；返回 Blender 对象。"""
    if top <= 0 or bottom <= 0 or length <= 0:
        raise ValueError('kit.add_skirt：top、bottom、length 都要大于 0')
    if not 0 <= follow <= 1:
        raise ValueError('kit.add_skirt：follow 要在 0–1 之间')
    arm = armature()
    p = arm.matrix_world @ arm.data.bones['pelvis'].head_local
    bm = bmesh.new()
    rows, groups = [], []
    for i in range(rings + 1):
        t = i / rings
        r = top + (bottom - top) * t
        z = p.z - length * t
        row = []
        for k in range(segments):
            a = 2 * math.pi * k / segments
            row.append(bm.verts.new((p.x + r * depth * math.cos(a), p.y + r * math.sin(a), z)))
            left = (1 + math.sin(a)) / 2
            lw, rw = t * follow * left, t * follow * (1 - left)
            groups.append({'pelvis': 1 - t * follow, 'thigh_L': lw, 'thigh_R': rw})
        rows.append(row)
    _uv_tube(bm, rows, segments)
    return _skinned_object(name or 'skirt', bm, material, groups)
```

> 第 6 环的索引：`add_sleeve` 每根骨骼建 `rings + 1` 环，第二根起跳过首环，所以两根骨骼共 `2·rings + 1` 环，肘部是第 `rings` 环（顶点从 `12 * 6` 起）。`add_skirt` 方位角 90° 是 `k = segments / 4`（24 段时 k = 6）。

`__init__.py` 加一行：`from .cloth import add_sleeve, add_skirt`。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: PASS（全部 Python 单测通过）

- [ ] **Step 5: 提交**

```bash
git add packages/blender-kit/arena_kit/cloth.py packages/blender-kit/arena_kit/__init__.py packages/blender-kit/tests/test_cloth.py
git commit -m "feat(blender-kit): 蒙皮衣物积木 add_sleeve / add_skirt"
```

---

### Task 2: 导出前的蒙皮检查（Python 侧）

**Files:**
- Modify: `packages/blender-kit/arena_kit/export.py`
- Test: `packages/blender-kit/tests/test_export.py`

**Interfaces:**
- Produces: `check_skins()`（`export.py` 内部函数，`export()` 在 `canonicalize_meshes()` 之前调用）：对每个带 ARMATURE 修改器的作者网格，检查顶点组名都是骨架里的骨骼、每个顶点的权重和大于 0；违反时抛 `ValueError`，消息含网格名、问题和改法

- [ ] **Step 1: 写失败的测试**

在 `test_export.py` 里加（照文件里现有用例的 `setUp`）：

```python
    def test_skin_with_unknown_group_rejected(self):
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05])
        s.vertex_groups.new(name='cloth_extra').add([0], 0.5, 'REPLACE')
        with self.assertRaisesRegex(ValueError, 'cloth_extra'):
            kit.export(self.out)

    def test_skin_with_unweighted_vertex_rejected(self):
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05])
        for g in s.vertex_groups:
            g.remove([0])
        with self.assertRaisesRegex(ValueError, '没有权重'):
            kit.export(self.out)

    def test_sleeve_exports_as_gltf_skin(self):
        kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05])
        meta = kit.export(self.out)
        self.assertEqual(meta['parts'], 1)
```

> `self.out` 用该文件现有用例的临时目录写法；没有的话在 `setUp` 里 `self.out = tempfile.mkdtemp()`。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: FAIL（前两个用例没有抛异常）

- [ ] **Step 3: 实现**

```python
def check_skins():
    """作者蒙皮网格（带 Armature 修改器）的顶点组必须都是骨架里的骨骼、每个顶点都要有权重，否则导出的模型会有顶点飞到原点。"""
    bones = set(armature().data.bones.keys())
    for obj in author_meshes():
        if not any(m.type == 'ARMATURE' for m in obj.modifiers):
            continue
        bad = [g.name for g in obj.vertex_groups if g.name not in bones]
        if bad:
            raise ValueError('%s：顶点组 %s 不是骨架里的骨骼。蒙皮只能绑标准骨骼（翅膀、尾巴要先在 manifest.json 的 body 里启用），删掉这些顶点组或改成骨骼名' % (obj.name, ', '.join(bad)))
        for v in obj.data.vertices:
            if sum(g.weight for g in v.groups) <= 0:
                raise ValueError('%s：第 %d 个顶点没有权重。蒙皮网格的每个顶点都要绑到至少一根骨骼' % (obj.name, v.index))
```

在 `export()` 里 `canonicalize_meshes()` 之前加 `check_skins()`。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/blender-kit/arena_kit/export.py packages/blender-kit/tests/test_export.py
git commit -m "feat(blender-kit): 导出前检查蒙皮顶点组和权重"
```

---

### Task 3: 烘焙校验认识蒙皮（TS 侧，权威）

**Files:**
- Modify: `packages/bake/src/visual.ts:69-104`
- Modify: `packages/bake/test/fixtures.ts`（`SynthOpts` 与 `makeRigGlb`）
- Test: `packages/bake/test/visual.test.ts`

**Interfaces:**
- Produces:
  - `SynthOpts.skinned?: { joints: string[]; weights?: number[][]; extraSet?: boolean; size?: [number, number, number]; alpha?: number }[]`：在 `Armature` 下建带 skin 的盒子网格；`weights[i]` 是第 i 个顶点对 `joints` 的权重（缺省每个顶点全给第一根），`extraSet` 为真时多写一组 `JOINTS_1` / `WEIGHTS_1`
  - 新的错误路径 `fighter.glb#skins.<节点名>`
  - 躯干规则：`n.getSkin()` 只有在关节名含 `pelvis` / `spine` / `chest` 时才算躯干

- [ ] **Step 1: 扩展夹具**

在 `fixtures.ts` 的 `makeRigGlb` 里，`for (const [k, m] of (o.meshes ?? []).entries())` 循环之后加：

```ts
  for (const [k, s] of (o.skinned ?? []).entries()) {
    const [sx, sy, sz] = s.size ?? [0.3, 0.6, 0.3];
    const p = [-sx / 2, -sy / 2, -sz / 2, sx / 2, -sy / 2, -sz / 2, sx / 2, sy / 2, -sz / 2, -sx / 2, sy / 2, -sz / 2,
      -sx / 2, -sy / 2, sz / 2, sx / 2, -sy / 2, sz / 2, sx / 2, sy / 2, sz / 2, -sx / 2, sy / 2, sz / 2];
    const box = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2];
    const joints = new Uint16Array(8 * 4);
    const weights = new Float32Array(8 * 4);
    for (let v = 0; v < 8; v++) {
      const w = s.weights?.[v] ?? [1];
      for (let j = 0; j < Math.min(4, s.joints.length); j++) { joints[v * 4 + j] = j; weights[v * 4 + j] = w[j] ?? 0; }
    }
    const skin = doc.createSkin(`skin${k}`);
    for (const j of s.joints) skin.addJoint(nodes.get(j) ?? doc.createNode(j));
    const alpha = s.alpha ?? 1;
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(p)).setBuffer(buf))
      .setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(joints).setBuffer(buf))
      .setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(weights).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(box)).setBuffer(buf))
      .setMaterial(doc.createMaterial(`s${k}`).setBaseColorFactor([0.5, 0.5, 0.5, alpha]).setAlphaMode(alpha < 1 ? 'BLEND' : 'OPAQUE'));
    if (s.extraSet) {
      prim.setAttribute('JOINTS_1', doc.createAccessor().setType('VEC4').setArray(new Uint16Array(32)).setBuffer(buf));
      prim.setAttribute('WEIGHTS_1', doc.createAccessor().setType('VEC4').setArray(new Float32Array(32)).setBuffer(buf));
    }
    root.addChild(doc.createNode(`skinned${k}`).setMesh(doc.createMesh(`skinned${k}`).addPrimitive(prim)).setSkin(skin));
  }
```

`SynthOpts` 类型里加上 `skinned?: { joints: string[]; weights?: number[][]; extraSet?: boolean; size?: [number, number, number]; alpha?: number }[];`。

- [ ] **Step 2: 写失败的测试**

在 `visual.test.ts` 的 `describe` 里加：

```ts
  it('合法的蒙皮袖子（只绑手臂）不报错', async () => {
    expect(await run({ skinned: [{ joints: ['upperArm_L', 'foreArm_L'], weights: Array.from({ length: 8 }, (_, v) => (v < 4 ? [1, 0] : [0.5, 0.5])) }] })).toEqual([]);
  });
  it('只有袖子、没有躯干部件：躯干检查报错', async () => {
    expect(paths(await run({ body: null, skinned: [{ joints: ['upperArm_L', 'foreArm_L'] }] }))).toContain('fighter.glb#torso');
  });
  it('绑了骨盆的蒙皮下摆算躯干', async () => {
    expect(paths(await run({ body: null, skinned: [{ joints: ['pelvis', 'thigh_L', 'thigh_R'] }] }))).not.toContain('fighter.glb#torso');
  });
  it('蒙皮关节不是标准骨骼', async () => {
    expect(paths(await run({ skinned: [{ joints: ['cloth_1'] }] }))).toContain('fighter.glb#skins.skinned0');
  });
  it('影响骨数超过 4（有第二组 JOINTS_1）', async () => {
    expect(paths(await run({ skinned: [{ joints: ['upperArm_L'], extraSet: true }] }))).toContain('fighter.glb#skins.skinned0');
  });
  it('有顶点权重和不为 1', async () => {
    expect(paths(await run({ skinned: [{ joints: ['upperArm_L', 'foreArm_L'], weights: [[0.3, 0.3]] }] }))).toContain('fighter.glb#skins.skinned0');
  });
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm vitest run packages/bake/test/visual.test.ts`
Expected: 前三条中至少“只有袖子”那条 FAIL（现在任何蒙皮都算躯干），后三条 FAIL（还没有 `skins` 检查）

- [ ] **Step 4: 实现**

在 `visual.ts` 第 2 节（三角面与贴图）之后加第 2b 节：

```ts
  // 2b. 蒙皮：关节只能是本角色存在的标准骨骼；每顶点最多 4 个影响（只能有 JOINTS_0）；权重和为 1
  const boneNames = new Set(rig.nodes.keys());
  for (const n of meshNodes) {
    const skin = n.getSkin();
    if (!skin) continue;
    const at = `fighter.glb#skins.${n.getName()}`;
    const bad = skin.listJoints().map(j => j.getName()).filter(j => !boneNames.has(j) || !SKELETON.bones.some(b => b.name === j));
    if (bad.length) { add(at, bad, '蒙皮只能绑标准骨骼（翅膀、尾巴要在 manifest.json 的 body 里启用）'); continue; }
    for (const p of n.getMesh()!.listPrimitives()) {
      if (p.getAttribute('JOINTS_1') || p.getAttribute('WEIGHTS_1')) { add(at, 'JOINTS_1', '每个顶点最多受 4 根骨骼影响'); break; }
      const w = p.getAttribute('WEIGHTS_0');
      if (!w) continue;
      const el: number[] = [];
      for (let i = 0; i < w.getCount(); i++) {
        const s = w.getElement(i, el).reduce((a, b) => a + b, 0);
        if (Math.abs(s - 1) > 0.01) { add(at, `第 ${i} 个顶点权重和 ${s.toFixed(3)}`, '每个顶点的蒙皮权重和必须为 1'); break; }
      }
    }
  }
```

> `rig.nodes` 的键是否就是骨骼名，以 `src/gltf.ts` 的 `readRig` 为准；若 `rig.nodes` 只含标准骨，`boneNames.has(j)` 一条就够，去掉 `SKELETON.bones.some` 的重复判断。

第 4 节躯干那一行改为：

```ts
  const skinOnTorso = (n: Node) => n.getSkin()?.listJoints().some(j => TORSO.has(j.getName())) ?? false;
  const torso = meshNodes.filter(n => skinOnTorso(n) || TORSO.has(n.getParentNode()?.getName() ?? ''));
```

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm vitest run packages/bake`
Expected: 全部 PASS

- [ ] **Step 6: 提交**

```bash
git add packages/bake/src/visual.ts packages/bake/test/fixtures.ts packages/bake/test/visual.test.ts
git commit -m "feat(bake): 校验蒙皮关节、影响数和权重和；只绑手脚的蒙皮网格不算躯干"
```

---

### Task 4: 布衣、硬壳两份外形范例 + 真实构建与确定性

**Files:**
- Create: `packages/agent-kit/examples/looks/robe.py`（布衣：蒙皮袖子 × 2、裤管 × 2、长袍下摆、躯干和头部用 `add_part`）
- Create: `packages/agent-kit/examples/looks/armor.py`（硬壳：`add_part` 甲片、`mirror=True`、`smooth=True` 的对照写法）
- Modify: `packages/bake/test/integration/build.test.ts`
- Modify: `packages/bake/test/integration/determinism.test.ts`

**Interfaces:**
- Consumes: `kit.add_sleeve`、`kit.add_skirt`（Task 1），`check_skins`（Task 2），蒙皮校验（Task 3）
- Produces: 两份能直接当 `build.py` 用的外形范例（只搭外形，不写招式动作；动作缺省由 `finalize` 补默认）

- [ ] **Step 1: 写范例**

`robe.py`（每份不超过 60 行，只示范技法，不做成品角色；注释用中文写清每块积木的用途）：

```python
# 布衣写法：袖子、裤管、下摆用蒙皮积木（跨关节连续变形），躯干、头、手脚用刚性部件。
CLOTH = kit.material('cloth', color=(0.62, 0.18, 0.12), roughness=0.85)
TRIM = kit.material('trim', color=(0.85, 0.7, 0.35), roughness=0.5, metallic=0.3)
SKIN = kit.material('skin', color=(0.86, 0.68, 0.55), roughness=0.6)

# 躯干与头：刚性部件，平滑着色
kit.add_part('chest', 'capsule', (0.15, 0.22), offset=(0, 0, 0.08), material=CLOTH, smooth=True)
kit.add_part('spine', 'capsule', (0.13, 0.12), material=CLOTH, smooth=True)
kit.add_part('pelvis', 'torus', (0.14, 0.03), offset=(0, 0, 0.02), material=TRIM, smooth=True)  # 腰带
kit.add_part('head', 'sphere', (0.1, 0.09, 0.12), offset=(0, 0, 0.1), material=SKIN, smooth=True)

# 袖子：肩到腕一条连续管子，袖口外张
for side in ('L', 'R'):
    kit.add_sleeve(['upperArm_' + side, 'foreArm_' + side], [0.075, 0.07, 0.095], material=CLOTH, blend=0.25)
    kit.add_part('hand_' + side, 'sphere', (0.045, 0.04, 0.06), offset=(0, 0, -0.05), material=SKIN, smooth=True)
    # 裤管：大腿到脚踝，收脚
    kit.add_sleeve(['thigh_' + side, 'shin_' + side], [0.09, 0.075, 0.06], material=CLOTH)
    kit.add_part('foot_' + side, 'box', (0.2, 0.08, 0.06), offset=(0.05, 0, -0.06), material=TRIM)

# 长袍下摆：越往下越跟着同侧大腿走
kit.add_skirt(0.17, 0.3, 0.45, material=CLOTH, follow=0.85)
```

`armor.py`：同样结构，但全部用 `add_part`：胸甲 `box` + `smooth=False`、肩甲 `sphere` 半球加 `mirror=True`、护臂护腿 `cylinder`，演示“甲片接缝就是关节”的硬壳写法。部件位置照 `robe.py` 的骨骼选，行数不超过 60。

- [ ] **Step 2: 写失败的集成测试**

在 `build.test.ts` 里加（`MINI` 已定义；`ROBE`、`ARMOR` 指向两份范例）：

```ts
  for (const [name, file] of [['robe', 'robe.py'], ['armor', 'armor.py']] as const) {
    it(`外形范例 ${name} 能通过构建和全部校验`, async () => {
      const dir = join(tmp, `${name}-src`);
      mkdirSync(dir, { recursive: true });
      copyFileSync(join(MINI, 'moves.json'), join(dir, 'moves.json'));
      copyFileSync(fileURLToPath(new URL(`../../../agent-kit/examples/looks/${file}`, import.meta.url)), join(dir, 'build.py'));
      const r = await buildFighter(dir, { blender: blender!, outDir: join(tmp, name) });
      expect(r.errors).toEqual([]);
      expect(r.ok).toBe(true);
      const rig = await readRig(new Uint8Array(readFileSync(join(tmp, name, 'fighter.glb'))));
      const skins = [...rig.nodes.values()].filter(n => n.getSkin());
      if (name === 'robe') expect(skins.length).toBe(5); // 2 袖 + 2 裤管 + 1 下摆
      else expect(skins.length).toBe(0);
    });
  }
```

在 `determinism.test.ts` 照现有用例再加一条：把 `robe.py` 作为 `build.py`（配 `mini/moves.json`）放进两个干净目录各构建一次，断言 `fighter.glb` 与 `frames.json` 逐字节相同。

- [ ] **Step 3: 运行，确认失败后再确认通过**

Run: `pnpm test:blender -- packages/bake/test/integration/build.test.ts packages/bake/test/integration/determinism.test.ts`
Expected: 先 FAIL（范例文件不存在），写好范例后 PASS。若 `robe` 的包围盒或躯干检查报错，按报错调范例的尺寸，不要放宽校验。

- [ ] **Step 4: 渲染器里看一眼**

启动竞技场开发服务器，把 `robe` 的构建产物放进 `fighters/` 后跑 `arena:prepare`（见 `apps/arena/README.md`），打开角色页，播放 `move_5H`、`walk_f`、`crouch`：袖子在肘部连续弯曲、下摆随腿摆动、没有破面或顶点飞到原点。截图留在仓库外。

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/examples/looks/robe.py packages/agent-kit/examples/looks/armor.py packages/bake/test/integration/build.test.ts packages/bake/test/integration/determinism.test.ts
git commit -m "feat(agent-kit): 布衣、硬壳两份外形范例，真实构建与确定性测试"
```

---

### Task 5: 规范分节与 SKILL 文档

**Files:**
- Modify: `packages/agent-kit/src/spec-sections.ts`（分节列表第 23–24 行附近，新增 `looks` 分节和生成函数）
- Modify: `packages/agent-kit/SKILL.md:33, 39`
- Test: `packages/agent-kit/test/spec-sections.test.ts`、`packages/agent-kit/test/skill.test.ts`

**Interfaces:**
- Consumes: 两份范例（Task 4）；`cloth.py` 的 docstring（Task 1，`kit` 分节按 `def` + docstring 自动生成，不用手改）
- Produces: `arena_get_spec` 新分节 `looks`：标题“外形写法范例：布衣（蒙皮衣物积木）与硬壳（刚性部件）”，正文是一段说明 + 两份范例原文

- [ ] **Step 1: 写失败的测试**

在 `spec-sections.test.ts` 加：

```ts
  it('looks 分节给出布衣和硬壳两份范例', () => {
    const t = text('looks');
    for (const s of ['## looks/robe.py', '## looks/armor.py', 'kit.add_sleeve', 'kit.add_skirt', 'mirror=True']) expect(t, s).toContain(s);
    expect(t).toContain('两种都可以');
  });
  it('kit 分节自动列出 add_sleeve / add_skirt', () => {
    const t = text('kit');
    expect(t).toContain('### kit.add_sleeve(');
    expect(t).toContain('### kit.add_skirt(');
    expect(t).toContain('from .cloth import add_sleeve, add_skirt');
  });
```

在 `skill.test.ts` 加一条：`SKILL.md` 的分节索引里有 `` `looks` ``，搭外形那一步提到 `kit.add_sleeve`。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/spec-sections.test.ts packages/agent-kit/test/skill.test.ts`
Expected: FAIL（没有 `looks` 分节；SKILL 没提）

- [ ] **Step 3: 实现**

`spec-sections.ts`：分节列表里 `examples` 之后加

```ts
  { id: 'looks', title: '外形写法范例：布衣（蒙皮衣物积木）与硬壳（刚性部件）', src: { gen: looks } },
```

并加生成函数：

```ts
export const LOOKS_NOTE = [
  '两份外形写法范例，只示范技法，不是成品角色。两种都可以，按你的角色设定选，也可以混用（比如布衣外面套几块甲片）：',
  '- **布衣**：袖子、裤管、下摆用 `kit.add_sleeve` / `kit.add_skirt`，跨关节连续变形、下摆跟着腿走；躯干、头、手脚仍用 `kit.add_part`。',
  '- **硬壳**：全部用 `kit.add_part`，甲片之间的接缝正好落在关节上。',
  '衣物积木只影响外观，不影响受击框和攻击判定；它们和 `add_part` 一样计入部件数和三角面上限。',
].join('\n');

function looks(repo: string): string {
  const d = join(repo, 'packages/agent-kit/examples/looks');
  const files = ['robe.py', 'armor.py'].map(f => `## looks/${f}\n\n\`\`\`python\n${readFileSync(join(d, f), 'utf8').trim()}\n\`\`\``);
  return [LOOKS_NOTE, ...files].join('\n\n');
}
```

`SKILL.md`：
- 第 33 行分节索引在 `` `examples` `` 之后加 `` · `looks` 外形写法范例（布衣与硬壳） ``。
- 第 39 行“搭外形”一句改为：在 `blender_exec` 里试 `kit.add_part`，衣服袖子、裤管、长袍下摆可以用蒙皮积木 `kit.add_sleeve` / `kit.add_skirt`（写法见 `looks` 分节），用 `blender_view` 看效果（`target` 可以对准某根骨骼拍近景）；其余文字不变。

如果 `packages/agent-kit/SKILL-ai.md` 或题面 `eval/tasks/public/*.md` 列了分节清单，同步加上 `looks`（`grep -rn "examples\` 动作写法范例" packages/agent-kit eval/tasks` 查）。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run packages/agent-kit`
Expected: 全部 PASS

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/src/spec-sections.ts packages/agent-kit/SKILL.md packages/agent-kit/test/spec-sections.test.ts packages/agent-kit/test/skill.test.ts
git commit -m "docs(agent-kit): 新增 looks 分节（布衣与硬壳外形范例），SKILL 提到衣物积木"
```

---

### Task 6: `blender_view` 对准骨骼拍近景

**Files:**
- Modify: `packages/agent-kit/blender/session_server.py:48-80, 114`
- Modify: `packages/agent-kit/src/blender-tools.ts:68-81`
- Modify: `packages/agent-kit/src/tools.ts:96-97`
- Test: `packages/agent-kit/test/blender-tools.test.ts`、`packages/agent-kit/test/integration/blender-session.test.ts`

**Interfaces:**
- Produces:
  - 工具参数：`blender_view { view?, action?, frame?, target?: string, distance?: number }`；`distance` 0.3–3 米，缺省 0.8，只在给了 `target` 时有效
  - RPC：`render` 请求多两个字段 `target`（`null` 或骨骼名）、`distance`
  - Python：`render(path, view, action, frame, size, target=None, distance=0.8)`：有 `target` 时，看向该骨骼**当前姿态**下的头部世界坐标，相机沿原机位方向放在距离 `distance` 处

- [ ] **Step 1: 写失败的测试**

`blender-tools.test.ts`（照第 103–106 行的写法）：

```ts
  it('target / distance 透传给会话；缺省为 null 和 0.8', async () => {
    const ws = makeWs();
    const calls: unknown[][] = [];
    const spy = { request: async (...a: unknown[]) => { calls.push(a); return { ok: true }; } } as never;
    await blenderView({ ws, session: () => spy, container: false }, { view: 'front', target: 'foreArm_L', distance: 0.6 });
    await blenderView({ ws, session: () => spy, container: false }, { view: 'front' });
    const renders = calls.filter(c => c[0] === 'render').map(c => c[1] as Record<string, unknown>);
    expect(renders[0]).toMatchObject({ target: 'foreArm_L', distance: 0.6 });
    expect(renders[1]).toMatchObject({ target: null, distance: 0.8 });
  });
  it('distance 超出 0.3–3 米报 bad_input', async () => {
    const ws = makeWs();
    await expect(blenderView(ctx(ws), { target: 'head', distance: 5 })).rejects.toMatchObject({ code: 'bad_input' });
  });
```

> `makeWs`、`ctx` 用该测试文件里现成的辅助函数名（读文件开头确认）；`spy` 的形状照第 103 行那个用例。

`integration/blender-session.test.ts`（照“render 写出 PNG”用例）：

```ts
  it('render 可以对准骨骼拍近景；未知骨骼返回错误', async () => {
    const ok = await s.request('render', { path: join(dir, 'close.png'), view: 'three_quarter', action: null, frame: 1, size: 320, target: 'foreArm_L', distance: 0.6 });
    expect(ok.ok).toBe(true);
    expect(existsSync(join(dir, 'close.png'))).toBe(true);
    const bad = await s.request('render', { path: join(dir, 'bad.png'), view: 'front', action: null, frame: 1, size: 320, target: 'nope', distance: 0.6 });
    expect(bad.ok).toBe(false);
  });
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/blender-tools.test.ts`
Expected: FAIL（RPC 里没有 `target` / `distance`）

- [ ] **Step 3: 实现**

`blender-tools.ts`：`blenderView` 的参数类型加 `target?: string; distance?: number`；开头校验：

```ts
  const distance = a.distance ?? 0.8;
  if (a.target !== undefined && (!(distance >= 0.3) || !(distance <= 3))) throw new KitError('bad_input', 'distance 要在 0.3–3 米之间');
```

RPC 参数加 `target: a.target ?? null, distance`。

`tools.ts` 第 96–97 行：描述改为“渲染当前会话的画面（机位 front / side / back / three_quarter，可指定动作和帧；给 target（骨骼名）时对准该骨骼拍近景，distance 为距离，默认 0.8 米），不计次数”，`input` 加 `target: z.string().min(1).optional(), distance: z.number().optional()`。

`session_server.py`：

```python
def render(path, view='three_quarter', action=None, frame=1, size=640, target=None, distance=0.8):
    ...  # 原有的动作、帧设置不变
    x, y, z = VIEWS[view]
    tx, ty, tz = 0.0, 0.0, 0.95
    if target:
        pb = arm.pose.bones.get(target)
        if pb is None:
            raise ValueError('没有骨骼 %s；可用：%s' % (target, ', '.join(b.name for b in arm.pose.bones)))
        c = arm.matrix_world @ pb.head
        d = (Vector((x, y, z)) - Vector((tx, ty, tz))).normalized()
        tx, ty, tz = c.x, c.y, c.z
        x, y, z = c.x + d.x * distance, c.y + d.y * distance, c.z + d.z * distance
    cam.location = (x, y, z)
    cam.rotation_euler = Vector((tx - x, ty - y, tz - z)).to_track_quat('-Z', 'Y').to_euler()
```

（替换原来的 `x, y, z = VIEWS[view]` 到 `cam.rotation_euler = ...` 这几行；`scene.frame_set` 必须在取 `pb.head` 之前，原代码已如此。）第 114 行的分发加上 `req.get('target'), req.get('distance', 0.8)`。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run packages/agent-kit/test/blender-tools.test.ts && pnpm test:blender -- packages/agent-kit/test/integration/blender-session.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/blender/session_server.py packages/agent-kit/src/blender-tools.ts packages/agent-kit/src/tools.ts packages/agent-kit/test/blender-tools.test.ts packages/agent-kit/test/integration/blender-session.test.ts
git commit -m "feat(agent-kit): blender_view 可以对准骨骼拍近景"
```

---

### Task 7: 对战渲染器预览加上半身近景

**Files:**
- Modify: `apps/arena/src/preview-mode.ts:8-13, 51-53, 89-92`
- Modify: `packages/agent-kit/src/preview.ts:83-86`
- Modify: `packages/agent-kit/src/tools.ts:102`（工具描述）
- Test: `packages/agent-kit/test/preview.test.ts:18`

**Interfaces:**
- Produces: 预览页机位 `view=closeup`（看向上半身：目标 `(0, 1.25, 0)`，相机 `(1.1, 1.4, 1.3)`，三分之四前侧方）；`arena_render_preview` 不给 `move` 时依次出 `view-front`、`view-side`、`view-back`、`view-closeup`，再接各招式首生效帧

- [ ] **Step 1: 写失败的测试**

`preview.test.ts` 第 18 行改为：

```ts
    expect(s.slice(0, 4).map(x => x.name)).toEqual(['view-front', 'view-side', 'view-back', 'view-closeup']);
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run packages/agent-kit/test/preview.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`preview.ts` 第 83 行：`(['front', 'side', 'back', 'closeup'] as const)`。

`preview-mode.ts`：
- `VIEW_POS` 加 `closeup: [1.1, 1.4, 1.3]`；新增 `const VIEW_TARGET_Y: Record<string, number> = { closeup: 1.25 };`
- 第 53 行错误提示加上 `closeup`
- 第 92 行 `camera.setTarget(new Vector3(0, 1.0, 0));` 改为 `camera.setTarget(new Vector3(0, move ? 1.0 : VIEW_TARGET_Y[view] ?? 1.0, 0));`

`tools.ts` 第 102 行描述：“不给 move 时出三视图、一张上半身近景和每个招式的第一个生效帧……”。

> 注意 MCP 单次最多内联返回 8 张图：多一张近景后，不给 `move` 时能内联的招式帧少一张。描述里原有“超出部分请传 move 参数分批查看”的提示保留。

- [ ] **Step 4: 运行测试，并在浏览器里看近景**

Run: `pnpm vitest run packages/agent-kit`
Expected: PASS

然后启动竞技场开发服务器，打开 `?mode=preview&p1=<任一角色>&view=closeup`：上半身（胸、肩、肘、头）占满画面，不切头。若构图不对，只调 `VIEW_POS.closeup` 和 `VIEW_TARGET_Y.closeup`。

- [ ] **Step 5: 提交**

```bash
git add apps/arena/src/preview-mode.ts packages/agent-kit/src/preview.ts packages/agent-kit/src/tools.ts packages/agent-kit/test/preview.test.ts
git commit -m "feat(agent-kit,arena): 对战渲染器预览加上半身近景"
```

---

### Task 8: 收尾

- [ ] **Step 1: 全量测试**

Run: `pnpm test && pnpm test:blender`
Expected: 全部 PASS

- [ ] **Step 2: 重建镜像并做一次容器构建**

Run: `pnpm docker:image`，然后 `pnpm test:blender -- packages/agent-kit/test/integration/container-build.test.ts`
Expected: PASS（容器里构建 `robe` 范例与本机逐字节一致；如果该测试只覆盖 `bodytail`，照它的写法给 `robe.py` 加一条）

- [ ] **Step 3: 更新文档**

- [S3 外形工具设计](../../specs/2026-12-05-s3-appearance-tools-design.md) 的状态改为“第一批 1、4、5 已实现”，待定问题 1（命名）写上结论：`add_sleeve` / `add_skirt`。
- [S3 赛季计划](../../specs/2026-12-07-s3-season-plan.md) 的 T1、T4 标注已完成并链到本计划。
- 项目记忆索引加一行：设计或排查蒙皮衣物时看 `arena_kit/cloth.py` 和本计划；记下“只绑手脚的蒙皮网格不算躯干”。

```bash
git add docs/specs/2026-12-05-s3-appearance-tools-design.md docs/specs/2026-12-07-s3-season-plan.md docs/project-memory/README.md
git commit -m "docs: S3 外形工具第一批完成"
```
