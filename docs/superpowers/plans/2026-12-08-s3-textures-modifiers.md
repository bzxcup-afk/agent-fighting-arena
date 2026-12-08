# S3 程序化贴图与安全应用修改器（T2 + T3）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给参赛模型两类外形积木：`kit.texture` / `kit.normal_texture` 按参数逐像素生成可复现的贴图（条纹、格子、渐变、噪声、缝线、布纹，以及由高度生成的法线贴图），`kit.material` 能接贴图，`kit.add_part` 能自动生成 UV；`kit.apply_modifiers` 在导出前安全应用细分、倒角、加厚、镜像，导出前对仍挂着、会被丢掉的修改器和超面数直接报错。

**Architecture:** 新文件 `arena_kit/texture.py` 用 Blender 自带的 numpy 在 Python 里算像素，写进 `bpy.data.images`，再接到 Principled BSDF 上，由 glTF 导出器嵌入 GLB；不用 Cycles 烘焙。UV 投影写在 `parts.py` 的 `_place` 里，默认不生成，老脚本的产物逐字节不变。新文件 `arena_kit/modifiers.py` 按白名单逐个 `modifier_apply`，保留 Armature 修改器；`export.py` 在导出前检查残留修改器、贴图张数和三角面。烘焙校验（≤ 4 张、≤ 2048²、三角面 ≤ 20000）已有，不改。

**Tech Stack:** Python（Blender 4.5 `bpy` / `bmesh` / `numpy`，`unittest`）、TypeScript（Vitest，烘焙确定性集成测试）。

**Spec:** [S3 外形工具设计](../../specs/2026-12-05-s3-appearance-tools-design.md) 第一批第 2、3 项；[S3 赛季计划](../../specs/2026-12-07-s3-season-plan.md) P1 的 T2、T3。

## 开工前提

赛季计划把 T2、T3 放在 P1，并写明“先看 T1 的效果再决定是否进 S3”。开工前确认两件事：

1. P0 的 R1 回测、R2 bal-3、D1 已排期，本计划不挤占它们。
2. 用户同意 T2、T3 进 S3。两项都改参赛模型能看到的 `kit` 分节，要赶在 §5 第 5 步“提示词冻结”之前合并，否则顺延到 S4。

## Global Constraints

- 判定只由骨骼和 `moves.json` 决定，贴图和修改器一律不影响判定。
- 贴图 ≤ 4 张、每张 ≤ 2048²，三角面 ≤ 20000，上限不变；工具在超限时直接报错并提示合并图集（atlas）。
- 不用 Cycles 烘焙：像素只由参数和种子决定。构建产物逐字节确定（同平台两次构建相同）；跨平台以 Docker 产物为准（见 [P0b 烘焙验证记录](../../project-memory/P0B_BAKE.md) 与 T1 验收记录）。
- **老脚本产物不变**：`add_part` 默认不生成 UV，`material` 不传贴图时节点树和现在一样。`fighters/` 里的角色重建后 `fighter.glb` 逐字节不变。
- 细分级数 ≤ 2；修改器白名单：`SUBSURF`、`BEVEL`、`SOLIDIFY`、`MIRROR`，`ARMATURE` 保留不应用。
- 不引入外部素材文件，不联网。
- 写文件用 LF 行尾（`export.py` 目前已是 LF）。共享主目录有其他会话，单独开工作树（分支 `feat/s3-textures-modifiers`），只 `git add` 具体文件。改了 `packages/` 合并后要 `pnpm docker:image` 重建镜像；有战役在跑时不合并。
- Blender 相关测试需要本机 Blender 4.5：`pnpm test:blender -- packages/bake/test/integration/kit.test.ts` 会在 Blender 里跑 `packages/blender-kit/tests/run.py`。

## Review Focus

1. **生成图从未存盘**：`bpy.data.images.new` 生成的图没有文件路径，glTF 导出器必须仍能把它嵌进 GLB，而且两次构建字节相同。Task 5 的确定性测试覆盖；若导出器跳过未存盘图，Task 1 的 `image.pack()` 是兜底。
2. **颜色空间**：法线、粗糙度贴图要设成 `Non-Color`，否则导出后法线方向偏、粗糙度被 gamma 拉高。Task 2 有测试。
3. **蒙皮网格上应用修改器**：袖管带 Armature 修改器时再加细分，应用后顶点组权重要跟着插值、每顶点权重和仍为 1，且网格停在静止姿态（不能把当前动作帧的姿态烤进去）。Task 4 有测试。
4. **镜像部件**：`add_part(..., mirror=True)` 生成的镜像件 UV 不能翻面出错，绕向翻转后 UV 仍在 0–1。Task 3 有测试。
5. **导出前残留修改器**：作者用 bpy 加了修改器但忘了应用，现在导出时会被悄悄丢掉；改为报错，指出物体名和修改器名，并提示调用 `kit.apply_modifiers`。Task 4 有测试。

---

### Task 1: `kit.texture` 与 `kit.normal_texture`

**Files:**
- Create: `packages/blender-kit/arena_kit/texture.py`
- Modify: `packages/blender-kit/arena_kit/__init__.py`
- Test: `packages/blender-kit/tests/test_texture.py`

**Interfaces:**
- Produces:
  - `texture(name, size=512, layers=(), seed=0, color_space='sRGB') -> bpy.types.Image`
  - `normal_texture(name, size=512, layers=(), seed=0, strength=1.0) -> bpy.types.Image`（`Non-Color`，由 `layers` 合成的灰度当高度）
  - `layers` 是字典列表，从下往上叠，每层有 `type` 和可选 `opacity`（0–1，默认 1）：
    - `{'type': 'solid', 'color': (r, g, b)}`
    - `{'type': 'stripes', 'color', 'count', 'ratio'=0.5, 'axis'='u'|'v'|'diag'}`
    - `{'type': 'checker', 'color', 'count'}`
    - `{'type': 'gradient', 'color', 'color2', 'axis'='v'}`
    - `{'type': 'noise', 'color', 'color2', 'scale'=8, 'octaves'=3}`
    - `{'type': 'stitch', 'color', 'at'=(0.5,), 'width'=0.01, 'dashes'=24, 'axis'='u'}`
    - `{'type': 'weave', 'count'=32, 'amount'=0.35}`（只调暗底色，模拟经纬线起伏）
  - 颜色是 0–1 的 RGB，按存储值写入（sRGB 图就是显示色）。
  - 常量 `TEXTURE_SIZES = (64, 128, 256, 512, 1024, 2048)`、`TEXTURE_LAYERS = ('solid', 'stripes', 'checker', 'gradient', 'noise', 'stitch', 'weave')`。

- [ ] **Step 1: 写失败的测试**

```python
# packages/blender-kit/tests/test_texture.py
import unittest

import bpy
import arena_kit as kit


def pixels(img):
    buf = [0.0] * (img.size[0] * img.size[1] * 4)
    img.pixels.foreach_get(buf)
    return buf


class TextureTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_solid_fills_every_pixel(self):
        img = kit.texture('cloth', 64, [{'type': 'solid', 'color': (0.2, 0.4, 0.6)}])
        self.assertEqual(tuple(img.size), (64, 64))
        px = pixels(img)
        self.assertAlmostEqual(px[0], 0.2, places=2)
        self.assertAlmostEqual(px[-2], 0.6, places=2)
        self.assertEqual(px[3], 1.0)

    def test_same_params_same_pixels_seed_changes_noise(self):
        layers = [{'type': 'solid', 'color': (0.5, 0.5, 0.5)},
                  {'type': 'noise', 'color': (0, 0, 0), 'color2': (1, 1, 1), 'scale': 8}]
        a = pixels(kit.texture('a', 128, layers, seed=1))
        b = pixels(kit.texture('b', 128, layers, seed=1))
        c = pixels(kit.texture('c', 128, layers, seed=2))
        self.assertEqual(a, b)
        self.assertNotEqual(a, c)

    def test_checker_alternates(self):
        img = kit.texture('chk', 64, [{'type': 'checker', 'color': (1, 1, 1), 'count': 2},
                                      ], seed=0)
        px = pixels(img)
        at = lambda x, y: px[(y * 64 + x) * 4]
        self.assertNotEqual(at(8, 8), at(40, 8))
        self.assertEqual(at(8, 8), at(40, 40))

    def test_bad_size_layer_and_param_raise(self):
        with self.assertRaisesRegex(ValueError, '64'):
            kit.texture('x', 100, [])
        with self.assertRaisesRegex(ValueError, 'sparkle'):
            kit.texture('x', 64, [{'type': 'sparkle'}])
        with self.assertRaisesRegex(ValueError, 'count'):
            kit.texture('x', 64, [{'type': 'stripes', 'color': (1, 1, 1), 'count': 0}])

    def test_normal_texture_is_non_color_and_flat_when_no_height(self):
        img = kit.normal_texture('n', 64, [{'type': 'solid', 'color': (0.5, 0.5, 0.5)}])
        self.assertEqual(img.colorspace_settings.name, 'Non-Color')
        px = pixels(img)
        self.assertAlmostEqual(px[0], 0.5, places=2)
        self.assertAlmostEqual(px[1], 0.5, places=2)
        self.assertAlmostEqual(px[2], 1.0, places=2)

    def test_normal_texture_tilts_on_stripes(self):
        img = kit.normal_texture('n2', 64, [{'type': 'stripes', 'color': (1, 1, 1), 'count': 4, 'axis': 'u'}], strength=2.0)
        px = pixels(img)
        reds = {round(px[(8 * 64 + x) * 4], 2) for x in range(64)}
        self.assertGreater(len(reds), 1)  # 条纹边缘的法线向 ±X 倾斜

    def test_images_are_embedded_for_export(self):
        img = kit.texture('emb', 64, [{'type': 'solid', 'color': (1, 0, 0)}])
        self.assertIsNotNone(img.packed_file)
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: FAIL，`AttributeError: module 'arena_kit' has no attribute 'texture'`

- [ ] **Step 3: 实现**

```python
# packages/blender-kit/arena_kit/texture.py
"""程序化贴图：按参数和种子逐像素生成，不用 Cycles 烘焙，同一输入总是同一张图。"""
import bpy
import numpy as np

TEXTURE_SIZES = (64, 128, 256, 512, 1024, 2048)
TEXTURE_LAYERS = ('solid', 'stripes', 'checker', 'gradient', 'noise', 'stitch', 'weave')


def _hash(ix, iy, seed):
    """整数格点哈希 → [0, 1)。全部用 uint32 环绕运算，跨平台一致。"""
    with np.errstate(over='ignore'):
        h = (ix.astype(np.uint32) * np.uint32(374761393)
             + iy.astype(np.uint32) * np.uint32(668265263)
             + np.uint32(seed & 0xFFFFFFFF) * np.uint32(2246822519))
        h = (h ^ (h >> np.uint32(13))) * np.uint32(1274126177)
        h = h ^ (h >> np.uint32(16))
    return h.astype(np.float64) / 4294967296.0


def _value_noise(u, v, scale, octaves, seed):
    total, amp, norm = np.zeros_like(u), 1.0, 0.0
    for o in range(octaves):
        f = scale * (2 ** o)
        x, y = u * f, v * f
        x0, y0 = np.floor(x), np.floor(y)
        tx, ty = x - x0, y - y0
        tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
        # 对 f 取模，让噪声在 UV 边界无缝
        xi0, yi0 = np.mod(x0, f).astype(np.int64), np.mod(y0, f).astype(np.int64)
        xi1, yi1 = np.mod(x0 + 1, f).astype(np.int64), np.mod(y0 + 1, f).astype(np.int64)
        s = seed + o * 7919
        a, b = _hash(xi0, yi0, s), _hash(xi1, yi0, s)
        c, d = _hash(xi0, yi1, s), _hash(xi1, yi1, s)
        total += amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty)
        norm += amp
        amp *= 0.5
    return total / norm


def _num(layer, key, default, lo, hi, integer=False):
    v = layer.get(key, default)
    if (integer and type(v) is not int) or not isinstance(v, (int, float)) or not lo <= v <= hi:
        raise ValueError('kit.texture：%s 层的 %s 要在 %s–%s 之间%s' % (layer['type'], key, lo, hi, '的整数' if integer else ''))
    return v


def _color(layer, key):
    c = layer.get(key)
    if c is None or len(c) != 3 or any(not 0 <= x <= 1 for x in c):
        raise ValueError('kit.texture：%s 层的 %s 要是 0–1 的 (r, g, b)' % (layer['type'], key))
    return np.array(c, dtype=np.float64)


def _axis(layer, u, v):
    a = layer.get('axis', 'u')
    if a == 'u':
        return u
    if a == 'v':
        return v
    if a == 'diag':
        return (u + v) / 2
    raise ValueError("kit.texture：axis 只能是 'u'、'v' 或 'diag'")


def _compose(size, layers, seed):
    if size not in TEXTURE_SIZES:
        raise ValueError('kit.texture：size 只能是 %s' % ', '.join(map(str, TEXTURE_SIZES)))
    c = (np.arange(size, dtype=np.float64) + 0.5) / size
    u, v = np.meshgrid(c, c)  # v 沿行，第 0 行是图像底部（Blender 像素顺序）
    rgb = np.ones((size, size, 3))
    for layer in layers:
        kind = layer.get('type')
        if kind not in TEXTURE_LAYERS:
            raise ValueError('kit.texture：未知图层 %s，可选：%s' % (kind, ', '.join(TEXTURE_LAYERS)))
        opacity = _num(layer, 'opacity', 1.0, 0.0, 1.0)
        if kind == 'weave':
            n = _num(layer, 'count', 32, 1, 512, True)
            amount = _num(layer, 'amount', 0.35, 0.0, 1.0)
            warp, weft = np.abs(np.sin(np.pi * u * n)), np.abs(np.sin(np.pi * v * n))
            over = (np.floor(u * n) + np.floor(v * n)) % 2 == 0
            shade = np.where(over, warp, weft)
            rgb *= (1 - opacity * amount * (1 - shade))[..., None]
            continue
        if kind == 'solid':
            mask, col = np.ones_like(u), _color(layer, 'color')
            out = np.broadcast_to(col, rgb.shape)
        elif kind == 'stripes':
            n = _num(layer, 'count', 0, 1, 512, True)  # 缺省 0 会报错：必须给 count
            ratio = _num(layer, 'ratio', 0.5, 0.0, 1.0)
            mask = ((_axis(layer, u, v) * n) % 1 < ratio).astype(np.float64)
            out = np.broadcast_to(_color(layer, 'color'), rgb.shape)
        elif kind == 'checker':
            n = _num(layer, 'count', 0, 1, 512, True)
            mask = ((np.floor(u * n) + np.floor(v * n)) % 2 == 0).astype(np.float64)
            out = np.broadcast_to(_color(layer, 'color'), rgb.shape)
        elif kind == 'gradient':
            t = _axis({**layer, 'axis': layer.get('axis', 'v')}, u, v)[..., None]
            mask = np.ones_like(u)
            out = _color(layer, 'color') * (1 - t) + _color(layer, 'color2') * t
        elif kind == 'noise':
            scale = _num(layer, 'scale', 8, 1, 256, True)
            octaves = _num(layer, 'octaves', 3, 1, 6, True)
            t = _value_noise(u, v, scale, octaves, seed)[..., None]
            mask = np.ones_like(u)
            out = _color(layer, 'color') * (1 - t) + _color(layer, 'color2') * t
        else:  # stitch
            width = _num(layer, 'width', 0.01, 0.001, 0.2)
            dashes = _num(layer, 'dashes', 24, 1, 512, True)
            along = _axis(layer, u, v)
            across = v if layer.get('axis', 'u') == 'u' else u
            at = layer.get('at', (0.5,))
            line = np.zeros_like(u, dtype=bool)
            for p in at:
                line |= np.abs(across - p) < width / 2
            mask = (line & ((along * dashes) % 1 < 0.5)).astype(np.float64)
            out = np.broadcast_to(_color(layer, 'color'), rgb.shape)
        a = (mask * opacity)[..., None]
        rgb = rgb * (1 - a) + out * a
    return rgb


def _image(name, rgb, color_space):
    size = rgb.shape[0]
    img = bpy.data.images.new(name, size, size, alpha=False)
    img.colorspace_settings.name = color_space
    rgba = np.concatenate([np.clip(rgb, 0, 1), np.ones((size, size, 1))], axis=2)
    # 先量化到 8 位再写入，PNG 编码前后像素一致
    img.pixels.foreach_set((np.round(rgba * 255) / 255).astype(np.float32).ravel())
    img.file_format = 'PNG'
    img.pack()
    return img


def texture(name, size=512, layers=(), seed=0, color_space='sRGB'):
    """程序化贴图：layers 从下往上叠（solid / stripes / checker / gradient / noise / stitch / weave），
    像素只由参数和种子决定。size 取 64–2048 的 2 的幂。返回 Blender 图像，交给 kit.material(base_color_map=…)。
    全角色最多 4 张贴图；需要更多图案时把它们画进同一张图的不同区域（图集）。"""
    if color_space not in ('sRGB', 'Non-Color'):
        raise ValueError("kit.texture：color_space 只能是 'sRGB' 或 'Non-Color'")
    return _image(name, _compose(size, layers, seed), color_space)


def normal_texture(name, size=512, layers=(), seed=0, strength=1.0):
    """由图层合成的灰度当高度，生成切线空间法线贴图（Non-Color），交给 kit.material(normal_map=…)。
    strength 是起伏强度（0–10）。适合布纹、缝线、甲片刻纹。"""
    if not 0 <= strength <= 10:
        raise ValueError('kit.normal_texture：strength 要在 0–10 之间')
    h = _compose(size, layers, seed).mean(axis=2)
    # 中心差分，环绕取邻居，贴图边界无缝
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * size / 2
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * size / 2
    k = strength / size * 4
    nx, ny, nz = -dx * k, -dy * k, np.ones_like(h)
    n = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([nx / n, ny / n, nz / n], axis=2) * 0.5 + 0.5
    return _image(name, rgb, 'Non-Color')
```

`__init__.py` 加一行：

```python
from .texture import TEXTURE_SIZES, TEXTURE_LAYERS, texture, normal_texture
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: `test_texture` 全部 PASS，其他测试不受影响。

- [ ] **Step 5: 提交**

```bash
git add packages/blender-kit/arena_kit/texture.py packages/blender-kit/arena_kit/__init__.py packages/blender-kit/tests/test_texture.py
git commit -m "feat(blender-kit): 程序化贴图 kit.texture / kit.normal_texture"
```

---

### Task 2: `kit.material` 接贴图

**Files:**
- Modify: `packages/blender-kit/arena_kit/parts.py`（`material` 函数）
- Test: `packages/blender-kit/tests/test_texture.py`（追加）

**Interfaces:**
- Consumes: Task 1 的 `texture` / `normal_texture`
- Produces: `material(name, color=…, alpha=1.0, metallic=0.0, roughness=0.5, emissive=…, emissive_strength=0.0, base_color_map=None, normal_map=None, normal_strength=1.0, roughness_map=None)`
  - `base_color_map`：Image Texture → Base Color。给了贴图时 `color` 不再生效（glTF 只导出贴图）。
  - `roughness_map`：Image Texture（Non-Color）→ Separate Color → G 通道 → Roughness（glTF 的 metallicRoughness 约定取 G）。
  - `normal_map`：Image Texture（Non-Color）→ Normal Map 节点（`strength`）→ Normal。
  - 三个参数都不给时，节点树与现在完全相同。

- [ ] **Step 1: 写失败的测试**

```python
# 追加到 packages/blender-kit/tests/test_texture.py
class MaterialMapTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def _bsdf(self, m):
        return m.node_tree.nodes['Principled BSDF']

    def test_no_maps_keeps_plain_node_tree(self):
        m = kit.material('plain', color=(1, 0, 0))
        self.assertEqual(sorted(n.type for n in m.node_tree.nodes), ['BSDF_PRINCIPLED', 'OUTPUT_MATERIAL'])

    def test_base_color_map_links_image(self):
        img = kit.texture('c', 64, [{'type': 'solid', 'color': (0, 1, 0)}])
        m = kit.material('tex', base_color_map=img)
        link = self._bsdf(m).inputs['Base Color'].links[0]
        self.assertEqual(link.from_node.type, 'TEX_IMAGE')
        self.assertEqual(link.from_node.image, img)

    def test_normal_and_roughness_maps_are_non_color(self):
        n = kit.normal_texture('n', 64, [{'type': 'weave', 'count': 8}])
        r = kit.texture('r', 64, [{'type': 'noise', 'color': (0.3, 0.3, 0.3), 'color2': (0.9, 0.9, 0.9)}], color_space='Non-Color')
        m = kit.material('full', normal_map=n, normal_strength=0.6, roughness_map=r)
        nm = self._bsdf(m).inputs['Normal'].links[0].from_node
        self.assertEqual(nm.type, 'NORMAL_MAP')
        self.assertAlmostEqual(nm.inputs['Strength'].default_value, 0.6)
        sep = self._bsdf(m).inputs['Roughness'].links[0].from_node
        self.assertEqual(sep.type, 'SEPARATE_COLOR')
        self.assertEqual(self._bsdf(m).inputs['Roughness'].links[0].from_socket.name, 'Green')

    def test_srgb_image_as_normal_map_raises(self):
        img = kit.texture('c2', 64, [{'type': 'solid', 'color': (0.5, 0.5, 1)}])
        with self.assertRaisesRegex(ValueError, 'Non-Color'):
            kit.material('bad', normal_map=img)
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: FAIL，`TypeError: material() got an unexpected keyword argument 'base_color_map'`

- [ ] **Step 3: 实现**

`parts.py` 的 `material` 改为：

```python
def material(name, color=(0.8, 0.8, 0.8), alpha=1.0, metallic=0.0, roughness=0.5,
             emissive=(0.0, 0.0, 0.0), emissive_strength=0.0,
             base_color_map=None, normal_map=None, normal_strength=1.0, roughness_map=None):
    """只用 glTF 能导出的 Principled BSDF 参数。base_color_map / normal_map / roughness_map 接 kit.texture、
    kit.normal_texture 生成的图（法线、粗糙度图要是 Non-Color）；给了 base_color_map 时 color 不再生效。
    带贴图的部件要有 UV：add_sleeve / add_skirt 自带，add_part 传 uv='box' | 'cylinder' | 'sphere'。"""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs['Alpha'].default_value = alpha
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Emission Color'].default_value = (emissive[0], emissive[1], emissive[2], 1.0)
    bsdf.inputs['Emission Strength'].default_value = emissive_strength
    if alpha < 1.0:
        m.surface_render_method = 'BLENDED'

    def image_node(img, linear, label):
        if img is None:
            return None
        if linear and img.colorspace_settings.name != 'Non-Color':
            raise ValueError('kit.material：%s 要用 Non-Color 贴图（kit.normal_texture，或 kit.texture(..., color_space=\'Non-Color\')）' % label)
        node = nodes.new('ShaderNodeTexImage')
        node.image = img
        return node

    base = image_node(base_color_map, False, 'base_color_map')
    if base is not None:
        links.new(base.outputs['Color'], bsdf.inputs['Base Color'])
    rough = image_node(roughness_map, True, 'roughness_map')
    if rough is not None:
        sep = nodes.new('ShaderNodeSeparateColor')
        links.new(rough.outputs['Color'], sep.inputs['Color'])
        links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    normal = image_node(normal_map, True, 'normal_map')
    if normal is not None:
        nm = nodes.new('ShaderNodeNormalMap')
        nm.inputs['Strength'].default_value = normal_strength
        links.new(normal.outputs['Color'], nm.inputs['Color'])
        links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return m
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: PASS，`test_parts.py` 原有用例不变。

- [ ] **Step 5: 提交**

```bash
git add packages/blender-kit/arena_kit/parts.py packages/blender-kit/tests/test_texture.py
git commit -m "feat(blender-kit): kit.material 支持底色、法线、粗糙度贴图"
```

---

### Task 3: `add_part` 的 UV 投影

**Files:**
- Modify: `packages/blender-kit/arena_kit/parts.py`（`_place`、`add_part`、`make_part`）
- Test: `packages/blender-kit/tests/test_parts.py`（追加）

**Interfaces:**
- Produces: `add_part(..., uv=None)` 与 `make_part(..., uv=None)`；`uv` 取 `None`（默认，不生成 UV，与现在相同）、`'box'`、`'cylinder'`、`'sphere'`。生成的 UV 层名 `UVMap`，坐标在 0–1。

- [ ] **Step 1: 写失败的测试**

```python
# 追加到 packages/blender-kit/tests/test_parts.py
class PartUvTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def _uvs(self, obj):
        layer = obj.data.uv_layers['UVMap']
        return [tuple(d.uv) for d in layer.data]

    def test_default_has_no_uv(self):
        p = kit.add_part('chest', 'box', (0.3, 0.2, 0.3))
        self.assertEqual(len(p.data.uv_layers), 0)

    def test_each_projection_stays_in_unit_square(self):
        for shape, size, uv in [('box', (0.3, 0.2, 0.4), 'box'), ('cylinder', (0.1, 0.3), 'cylinder'),
                                ('sphere', (0.1, 0.1, 0.12), 'sphere'), ('capsule', (0.1, 0.2), 'cylinder')]:
            p = kit.add_part('chest', shape, size, uv=uv)
            uvs = self._uvs(p)
            self.assertTrue(uvs)
            self.assertTrue(all(-1e-6 <= c <= 1 + 1e-6 for xy in uvs for c in xy), shape)
            self.assertGreater(len(set(round(u, 3) for u, _ in uvs)), 2, shape)

    def test_mirror_twin_gets_uv_too(self):
        a, b = kit.add_part('upperArm_L', 'cylinder', (0.06, 0.25), uv='cylinder', mirror=True)
        self.assertEqual(sorted(self._uvs(a)), sorted(self._uvs(b)))

    def test_unknown_projection_raises(self):
        with self.assertRaisesRegex(ValueError, 'uv'):
            kit.add_part('chest', 'box', (0.3, 0.2, 0.3), uv='planar')
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: FAIL，`TypeError: add_part() got an unexpected keyword argument 'uv'`

- [ ] **Step 3: 实现**

在 `parts.py` 加投影函数，`_place` 多一个 `uv` 参数，在 `_shape` 之后、镜像缩放之前调用（UV 按部件自身坐标算，镜像件和本体 UV 相同）：

```python
UV_PROJECTIONS = ('box', 'cylinder', 'sphere')


def _project_uv(bm, mode):
    """按部件自身坐标投影 UV（0–1）。box：按面法线主轴取另外两轴；cylinder：绕 Z 展开；sphere：经纬度。"""
    if mode not in UV_PROJECTIONS:
        raise ValueError('kit.add_part：uv 只能是 None、%s' % '、'.join("'%s'" % m for m in UV_PROJECTIONS))
    layer = bm.loops.layers.uv.new('UVMap')
    lo = Vector([min(v.co[i] for v in bm.verts) for i in range(3)])
    hi = Vector([max(v.co[i] for v in bm.verts) for i in range(3)])
    span = Vector([max(hi[i] - lo[i], 1e-9) for i in range(3)])
    norm = lambda co, i: (co[i] - lo[i]) / span[i]
    bm.normal_update()
    for f in bm.faces:
        axis = max(range(3), key=lambda i: abs(f.normal[i]))
        centre = f.calc_center_median()
        for loop in f.loops:
            co = loop.vert.co
            if mode == 'box':
                a, b = [i for i in range(3) if i != axis]
                uv = (norm(co, a), norm(co, b))
            else:
                # 接缝处用面中心的方位，避免同一个面跨过 0/1 接缝被拉满整张图
                ang = math.atan2(co.y, co.x)
                ref = math.atan2(centre.y, centre.x)
                if ang - ref > math.pi:
                    ang -= 2 * math.pi
                elif ref - ang > math.pi:
                    ang += 2 * math.pi
                u = min(max(ang / (2 * math.pi) + 0.5, 0.0), 1.0)
                if mode == 'cylinder':
                    uv = (u, norm(co, 2))
                else:
                    r = max(co.length, 1e-9)
                    uv = (u, 1.0 - math.acos(max(-1.0, min(1.0, co.z / r))) / math.pi)
            loop[layer].uv = uv
```

`_place(...)` 签名末尾加 `uv=None`，在 `bm = _shape(...)` 之后加：

```python
    if uv is not None:
        _project_uv(bm, uv)
```

`add_part` 和 `make_part` 加 `uv=None` 参数并原样传给 `_place`（两处 `_place` 调用都传）。`add_part` 文档字符串追加一句：“uv='box' | 'cylinder' | 'sphere' 生成 UV，配合 kit.material 的贴图使用；默认不生成。”

- [ ] **Step 4: 跑测试确认通过，并确认老角色产物不变**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: PASS

Run: `pnpm test:blender -- packages/bake/test/integration/determinism.test.ts`
Expected: PASS（paper-crane 用例不传 `uv`，产物与改动前一致）

再手工核对一次：在主目录 `main` 上构建 `fighters/paper-crane` 记下 `out/frames.json` 的 `glbHash`，切到本分支重建，`glbHash` 相同。

- [ ] **Step 5: 提交**

```bash
git add packages/blender-kit/arena_kit/parts.py packages/blender-kit/tests/test_parts.py
git commit -m "feat(blender-kit): add_part 可选 UV 投影（box / cylinder / sphere）"
```

---

### Task 4: `kit.apply_modifiers` 与导出前检查

**Files:**
- Create: `packages/blender-kit/arena_kit/modifiers.py`
- Modify: `packages/blender-kit/arena_kit/__init__.py`、`packages/blender-kit/arena_kit/export.py`
- Test: `packages/blender-kit/tests/test_modifiers.py`、`packages/blender-kit/tests/test_export.py`（追加）

**Interfaces:**
- Produces:
  - `apply_modifiers(obj) -> int`：按修改器栈顺序应用白名单修改器（`SUBSURF` 级数 ≤ 2、`BEVEL`、`SOLIDIFY`、`MIRROR`），保留 `ARMATURE`；应用时骨架切到静止姿态（`pose_position = 'REST'`），结束后恢复。返回该物体应用后的三角面数。遇到白名单外的修改器或细分 > 2 级时报错，物体保持原样（先全部检查，再应用）。
  - `MODIFIER_TYPES = ('SUBSURF', 'BEVEL', 'SOLIDIFY', 'MIRROR')`
  - `export.py` 新增 `_check_before_export()`，在 `_check_skins()` 之后调用：
    1. 作者网格上还有非 `ARMATURE` 修改器 → `ValueError`：`'%s：修改器 %s 不会被导出。先调用 kit.apply_modifiers(obj)，或删掉它'`
    2. 作者网格材质用到的不同图像超过 4 张 → `ValueError`，列出图像名，提示合并成图集
    3. 作者网格三角面合计超过 20000 → `ValueError`，列出最贵的 3 个部件及面数

- [ ] **Step 1: 写失败的测试**

```python
# packages/blender-kit/tests/test_modifiers.py
import unittest

import bpy
import arena_kit as kit


def tris(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


class ApplyModifiersTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_subsurf_and_bevel_are_applied(self):
        p = kit.add_part('chest', 'box', (0.3, 0.2, 0.3))
        before = tris(p)
        p.modifiers.new('bev', 'BEVEL').width = 0.01
        p.modifiers.new('sub', 'SUBSURF').levels = 1
        n = kit.apply_modifiers(p)
        self.assertEqual(len(p.modifiers), 0)
        self.assertEqual(n, tris(p))
        self.assertGreater(n, before)

    def test_skinned_sleeve_keeps_armature_and_weights(self):
        s = kit.add_sleeve(['upperArm_L', 'foreArm_L'], [0.07, 0.06, 0.05])
        rest = [v.co.copy() for v in s.data.vertices[:12]]
        kit.make_action('pose', 10, {1: {'foreArm_L': (90, 0, 0)}})
        kit.armature().animation_data_create()
        kit.armature().animation_data.action = bpy.data.actions['pose']
        bpy.context.scene.frame_set(1)
        s.modifiers.new('sub', 'SUBSURF').levels = 1
        kit.apply_modifiers(s)
        self.assertEqual([m.type for m in s.modifiers], ['ARMATURE'])
        self.assertEqual(kit.armature().data.pose_position, 'POSE')
        for v in s.data.vertices:
            self.assertAlmostEqual(sum(g.weight for g in v.groups), 1.0, places=4)
        # 肩部那一环仍在静止位置附近（细分会内缩少许），没有被烤进弯肘姿态
        top = max(s.data.vertices, key=lambda v: v.co.z)
        self.assertLess(abs(top.co.z - max(c.z for c in rest)), 0.02)

    def test_rejects_unknown_type_and_deep_subsurf_without_changes(self):
        p = kit.add_part('chest', 'box', (0.3, 0.2, 0.3))
        p.modifiers.new('sub', 'SUBSURF').levels = 1
        p.modifiers.new('rem', 'REMESH')
        with self.assertRaisesRegex(ValueError, 'REMESH'):
            kit.apply_modifiers(p)
        self.assertEqual(len(p.modifiers), 2)
        q = kit.add_part('spine', 'box', (0.2, 0.2, 0.2))
        q.modifiers.new('sub', 'SUBSURF').levels = 3
        with self.assertRaisesRegex(ValueError, '2'):
            kit.apply_modifiers(q)
```

追加到 `test_export.py`（沿用该文件已有的导出夹具与临时目录写法）：

```python
class ExportGuardTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        kit.new_fighter()

    def test_leftover_modifier_raises(self):
        p = kit.add_part('chest', 'box', (0.3, 0.2, 0.3), name='vest')
        p.modifiers.new('sub', 'SUBSURF')
        with self.assertRaisesRegex(ValueError, 'vest.*apply_modifiers'):
            kit.export(tempfile.mkdtemp())

    def test_more_than_four_images_raises(self):
        for i in range(5):
            img = kit.texture('t%d' % i, 64, [{'type': 'solid', 'color': (i / 5, 0, 0)}])
            kit.add_part('chest', 'box', (0.1, 0.1, 0.1), uv='box', material=kit.material('m%d' % i, base_color_map=img))
        with self.assertRaisesRegex(ValueError, '4'):
            kit.export(tempfile.mkdtemp())

    def test_triangle_budget_names_costliest_parts(self):
        kit.add_part('chest', 'sphere', (0.2, 0.2, 0.2), segments=128, name='huge')
        kit.add_part('head', 'sphere', (0.1, 0.1, 0.1), segments=96, name='big')
        with self.assertRaisesRegex(ValueError, 'huge'):
            kit.export(tempfile.mkdtemp())
```

`segments=128` 的球约 128 × 64 × 2 ≈ 16k 面，加上 96 段的球约 9k 面，合计超过 20000。实现时用 `tris()` 实际量一次，若不够就把段数调高。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: FAIL，`AttributeError: module 'arena_kit' has no attribute 'apply_modifiers'`，以及导出用例未抛错

- [ ] **Step 3: 实现**

```python
# packages/blender-kit/arena_kit/modifiers.py
"""安全应用修改器：导出用 export_apply=False，未应用的修改器会被丢掉，所以要在 build.py 里显式应用。"""
import bpy

from .skeleton import armature

MODIFIER_TYPES = ('SUBSURF', 'BEVEL', 'SOLIDIFY', 'MIRROR')


def _tris(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def apply_modifiers(obj):
    """按修改器栈顺序应用细分（≤ 2 级）、倒角、加厚、镜像，保留蒙皮用的 Armature 修改器。
    应用时骨架切到静止姿态，蒙皮网格不会把当前动作帧烤进去。返回应用后的三角面数（全角色上限 20000）。"""
    todo = [m for m in obj.modifiers if m.type != 'ARMATURE']
    for m in todo:
        if m.type not in MODIFIER_TYPES:
            raise ValueError('kit.apply_modifiers：%s 的修改器 %s（%s）不在允许范围：%s' % (obj.name, m.name, m.type, ', '.join(MODIFIER_TYPES)))
        if m.type == 'SUBSURF' and max(m.levels, m.render_levels) > 2:
            raise ValueError('kit.apply_modifiers：%s 的细分 %s 级数超过 2' % (obj.name, m.name))
    arm = armature()
    saved = arm.data.pose_position
    arm.data.pose_position = 'REST'
    try:
        bpy.context.view_layer.update()
        for m in todo:
            with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj]):
                bpy.ops.object.modifier_apply(modifier=m.name)
    finally:
        arm.data.pose_position = saved
        bpy.context.view_layer.update()
    return _tris(obj)
```

`modifier_apply` 应用非首位修改器时 Blender 只打印警告，结果正确（Armature 在前、细分在后时，只把细分作用到原始网格上）。`render_levels` 也要设：导出时 Blender 用的是视图级数，统一检查两者。

`__init__.py` 加：

```python
from .modifiers import MODIFIER_TYPES, apply_modifiers
```

`export.py` 加检查并在 `export()` 里 `_check_skins()` 之后调用：

```python
MAX_TEXTURES = 4
MAX_TRIANGLES = 20000


def _check_before_export():
    """导出前把会被静默丢掉或必然被烘焙拒收的情况提前报出来，错误信息指向具体部件。"""
    meshes = author_meshes()
    for obj in meshes:
        left = [m.name for m in obj.modifiers if m.type != 'ARMATURE']
        if left:
            raise ValueError('%s：修改器 %s 不会被导出。先调用 kit.apply_modifiers(obj)，或删掉它' % (obj.name, ', '.join(left)))
    images = set()
    for obj in meshes:
        for slot in obj.material_slots:
            if slot.material and slot.material.node_tree:
                images.update(n.image.name for n in slot.material.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image)
    if len(images) > MAX_TEXTURES:
        raise ValueError('用到了 %d 张贴图（%s），上限 %d 张。把几种图案画进同一张图的不同区域（图集）' % (len(images), ', '.join(sorted(images)), MAX_TEXTURES))
    counts = []
    for obj in meshes:
        obj.data.calc_loop_triangles()
        counts.append((len(obj.data.loop_triangles), obj.name))
    total = sum(n for n, _ in counts)
    if total > MAX_TRIANGLES:
        top = '、'.join('%s %d' % (name, n) for n, name in sorted(counts, reverse=True)[:3])
        raise ValueError('三角面合计 %d，上限 %d。最贵的部件：%s' % (total, MAX_TRIANGLES, top))
```

注意 `calc_loop_triangles` 数的是原始网格；修改器在这一步之前已确认全部应用或只剩 Armature，所以数字就是导出后的面数。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test:blender -- packages/bake/test/integration/kit.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/blender-kit/arena_kit/modifiers.py packages/blender-kit/arena_kit/__init__.py packages/blender-kit/arena_kit/export.py packages/blender-kit/tests/test_modifiers.py packages/blender-kit/tests/test_export.py
git commit -m "feat(blender-kit): kit.apply_modifiers 与导出前修改器、贴图、面数检查"
```

---

### Task 5: 范例、规范分节与构建确定性

**Files:**
- Modify: `packages/agent-kit/examples/looks/robe.py`、`packages/agent-kit/examples/looks/armor.py`
- Modify: `packages/agent-kit/src/spec-sections.ts`（`LOOKS_NOTE`）
- Modify: `packages/bake/test/integration/determinism.test.ts`、`packages/agent-kit/test/integration/container-build.test.ts`
- Modify: `packages/bake/test/integration/build.test.ts`
- Test: `packages/agent-kit/test/spec-sections.test.ts`（追加）

**Interfaces:**
- Consumes: Task 1–4 的全部公开函数。`kit` 分节由 `kitApi` 从文档字符串自动生成，新函数写好文档字符串即可出现，不用手改。

- [ ] **Step 1: 写失败的测试**

`build.test.ts` 追加一个用例：用 robe 范例加 `mini` 的动作构建（沿用 T1 加的拼接写法），断言 GLB 里有贴图：

```ts
it('带贴图和细分的布衣范例能通过烘焙，GLB 内嵌贴图', async () => {
  const report = await buildFighter(robeDir());  // 与同文件 T1 用例相同的拼接目录
  expect(report.ok, JSON.stringify(report.errors)).toBe(true);
  const doc = await new NodeIO().readBinary(readFileSync(join(report.outDir, 'fighter.glb')));
  const textures = doc.getRoot().listTextures();
  expect(textures.length).toBeGreaterThanOrEqual(2);
  expect(textures.length).toBeLessThanOrEqual(4);
  for (const t of textures) expect(t.getMimeType()).toBe('image/png');
}, 600_000);
```

`spec-sections.test.ts` 追加：

```ts
it('kit 分节列出贴图与修改器函数', () => {
  const text = specSection(REPO, 'kit');
  for (const name of ['kit.texture(', 'kit.normal_texture(', 'kit.apply_modifiers(']) expect(text).toContain(name);
});
it('looks 分节提到贴图要配 UV', () => {
  expect(specSection(REPO, 'looks')).toContain("uv='box'");
});
```

（`specSection` / `REPO` 用该测试文件已有的导入名。）

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm exec vitest run packages/agent-kit/test/spec-sections.test.ts`
Expected: FAIL（`looks` 分节还没有 `uv='box'`；`kit` 分节在 Task 1–4 合并后已含函数名，这一条会直接通过）

Run: `pnpm test:blender -- packages/bake/test/integration/build.test.ts`
Expected: FAIL（范例还没用贴图，`textures.length` 为 0）

- [ ] **Step 3: 改范例和说明**

`robe.py` 的材质改成带布纹，躯干件加 UV：

```python
WEAVE = kit.texture('robe_weave', 512, [
    {'type': 'solid', 'color': (0.62, 0.18, 0.12)},
    {'type': 'noise', 'color': (0.5, 0.14, 0.1), 'color2': (0.7, 0.22, 0.15), 'scale': 16, 'opacity': 0.5},
    {'type': 'weave', 'count': 48, 'amount': 0.25},
    {'type': 'stitch', 'color': (0.85, 0.7, 0.35), 'at': (0.04, 0.96), 'width': 0.008, 'dashes': 40, 'axis': 'u'},
], seed=3)
WEAVE_N = kit.normal_texture('robe_weave_n', 512, [{'type': 'weave', 'count': 48, 'amount': 1.0}], strength=1.5)
CLOTH = kit.material('cloth', roughness=0.85, base_color_map=WEAVE, normal_map=WEAVE_N, normal_strength=0.6)
```

`kit.add_part('chest', ...)`、`'spine'` 两处加 `uv='cylinder'`。

`armor.py` 给胸甲演示倒角 + 一级细分（刚性件也能用修改器）：

```python
plate = kit.add_part('chest', 'box', (0.32, 0.24, 0.3), offset=(0, 0, 0.08), material=STEEL, smooth=True, name='breastplate')
plate.modifiers.new('edge', 'BEVEL').width = 0.015
plate.modifiers.new('round', 'SUBSURF').levels = 1
kit.apply_modifiers(plate)
```

（替换 armor.py 里原有的胸甲那一行，保留其余部件。）

`spec-sections.ts` 的 `LOOKS_NOTE` 改为：

```ts
export const LOOKS_NOTE = [
  '两份外形写法范例，只示范技法，不是成品角色。两种都可以，按角色设定选用或混搭，并接上自己为 moves.json 制作的招式动作。',
  '- **布衣**：袖子、裤管、下摆用 `kit.add_sleeve` / `kit.add_skirt`，跨关节连续变形、下摆跟着腿走；躯干、头、手脚仍用 `kit.add_part`。布纹、缝线用 `kit.texture` / `kit.normal_texture` 生成，接到 `kit.material` 上。',
  '- **硬壳**：全部用 `kit.add_part`，甲片之间的接缝正好落在关节上；倒角、细分用 bpy 加修改器后调用 `kit.apply_modifiers`，否则导出时会丢掉。',
  "贴图要配 UV：衣物积木自带，`kit.add_part` 传 `uv='box'`、`'cylinder'` 或 `'sphere'`。全角色最多 4 张贴图、三角面合计 ≤ 20000。",
  '衣物积木、贴图、修改器只影响外观，不影响受击框和攻击判定；衣物积木和 `add_part` 一样计入部件数和三角面上限。',
].join('\n');
```

- [ ] **Step 4: 确定性测试**

`determinism.test.ts` 与 `container-build.test.ts` 里 T1 加的布衣用例已经读 `robe.py`，范例改完就自动覆盖贴图和修改器，不需要新用例。跑：

Run: `pnpm test:blender -- packages/bake/test/integration/determinism.test.ts packages/bake/test/integration/build.test.ts`
Expected: PASS（两次构建 `fighter.glb` 逐字节相同，GLB 内嵌 PNG）

Run: `pnpm test:blender -- packages/agent-kit/test/integration/container-build.test.ts`（需先 `pnpm docker:image`；没有镜像时该文件自动跳过，要确认它确实跑了）
Expected: PASS（容器内两次构建逐字节相同；与本机除 `glbHash` 外帧表一致）

Run: `pnpm test && pnpm typecheck`
Expected: 全部通过

- [ ] **Step 5: 浏览器核对**

`pnpm --filter @arena/app build` 后，用本地开发服务器打开布衣范例的预览页（`?mode=preview&p1=<id>&view=closeup`，`look=pbr` 与 `look=classic` 各一次），确认布纹和法线起伏可见、没有接缝错位或发黑。截图放仓库外（例如 `E:/fg-scratch/s3tex/`），文档里只写结论，不写本机路径。

- [ ] **Step 6: 文档与记忆**

- [S3 外形工具设计](../../specs/2026-12-05-s3-appearance-tools-design.md) 顶部状态改为“第一批第 1–5 项已实现”，验收记录追加一段：两种贴图、法线贴图、修改器应用的结论，以及确定性测试结果。
- [S3 赛季计划](../../specs/2026-12-07-s3-season-plan.md) P1 表 T2、T3 标“已完成”并链接本计划。
- [项目记忆索引](../../project-memory/README.md) 的 S3 蒙皮衣物那一条补一句：贴图只由参数生成、法线粗糙度图必须 Non-Color、修改器必须 `kit.apply_modifiers` 否则导出前报错。

- [ ] **Step 7: 提交**

```bash
git add packages/agent-kit/examples/looks/robe.py packages/agent-kit/examples/looks/armor.py packages/agent-kit/src/spec-sections.ts packages/agent-kit/test/spec-sections.test.ts packages/bake/test/integration/build.test.ts docs/specs/2026-12-05-s3-appearance-tools-design.md docs/specs/2026-12-07-s3-season-plan.md docs/project-memory/README.md
git commit -m "feat(agent-kit): 布衣范例用上程序化贴图，硬壳范例演示修改器"
```

---

## 完成标准

- `pnpm test`、`pnpm typecheck`、`pnpm test:blender`（kit、build、determinism，以及有镜像时的 container-build）全部通过。
- `fighters/paper-crane` 在本分支重建，`glbHash` 与 `main` 相同（老脚本产物不变）。
- 布衣范例在 PBR 和 classic 下的近景截图核对过，结论写进设计文档。
- 合并后重建构建镜像；合并时间早于提示词冻结，否则顺延到 S4。
