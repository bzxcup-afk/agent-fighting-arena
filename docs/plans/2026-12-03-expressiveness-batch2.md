# 表现力优化第二批 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 完成二期剩余各项：制作工具 B3（腿部反解内置 + 锁地）、B4（3×3 连拍预览）、B5（构建时的观感提示）、B7（平滑着色、对称部件）；渲染层 C1（动作过渡混合）、A6（程序化音效）、A7（两骨段宽幅刀光）；外加第一批遗留：大招演出改按模拟帧计时。

**Architecture:** 两条线，没有共享文件。制作线改 `packages/blender-kit`（新 `legs.py`，`pose.py`、`parts.py`、`export.py`）、`packages/bake`（新 `quality.ts`）、`packages/agent-kit`（预览拼图、构建返回提示、范例和指引）。渲染线改 `packages/render`（`arena-renderer.ts`、`fighter-view.ts`、`fx.ts`、`fx-view.ts`，新 `ribbon-trail.ts`、`sound.ts`）、`packages/spec/src/fx.ts`（拖尾两个可选字段）和 `apps/arena`（音效开关）。全部只影响画面和制作体验：不改模拟、规则、平衡；现有角色重新构建后 `frames.json` 不变。

**Tech Stack:** TypeScript + Vitest + Babylon.js（`NullEngine` 测试）+ Playwright（预览拼图）+ Web Audio；Blender 4.5 Python（`unittest`，在 Blender 里跑）。

**Spec:** `docs/specs/2026-12-03-expressiveness-roadmap.md`（§4 二期 A6、A7、B3、B4、B5、B7，三期 C1 标注"可提前到二期"；§5 第二批清单；§6 用户决定）

## Global Constraints

- 不改 `packages/sim`、规则数值、平衡、通用 AI；不触发新赛季。现有角色（`fighters/*`）重新构建，`frames.json` 逐字节不变；`anim.json` 只多一个可选字段 `keys`，`report.json` 只多 `hints`。
- 旧接口行为不变：`kit.make_action` 不写 `lock` 与现在完全相同；`kit.add_part` 默认 `smooth=False, mirror=False` 与现在完全相同；`fx.json` 的 `specVersion` 仍是 `'0.3'`，新字段都可选，旧文件照样通过校验。
- 不引入外部资源、不下载：音效全部用 Web Audio 实时合成，刀光不用贴图。
- 范例 `packages/agent-kit/examples/ember-monk/build.py` ≤ 150 行；`moves.json` 不改（与 `fighters/paper-crane/moves.json` 逐字节相同）。
- Blender：`E:/webgame/tools/blender-4.5.10-windows-x64/blender.exe`。kit 单测（在 worktree 根目录）：`"<blender>" -b --factory-startup --python-exit-code 1 --python packages/blender-kit/tests/run.py`。构建集成测试：`pnpm test:blender`。本机 `python3` 是应用商店占位，用 `python`。`pnpm --filter … test` 可能不打印结果，用 `pnpm vitest run <目录>`。
- 在 worktree `E:/fightinggame-expr2`（分支 `feat/expressiveness-batch2`）里做。仓库是 LF；**例外：`packages/blender-kit/arena_kit/pose.py` 在索引里本来就是 CRLF，保持 CRLF、不得混用**。其他文件写完用 `git ls-files --eol <文件>` 确认 `i/lf w/lf`，出现 CRLF 用 `sed -i 's/\r$//' <文件>`。
- 提交说明末尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。不提交 `docs/project-memory/`、`eval/tasks/private/`、预览图、构建产物。不合并、不推送。不跑付费模型。不启动开发服务器、不改任何 `launch.json`（浏览器检查由主控统一做）。
- 共享主目录 `E:/fightinggame` 不切分支、不在里面改文件。

## Review Focus

1. **拖进度 / 暂停 / 重开不留残余**：过渡混合、大招演出、刀光、音效在 `renderer.reset()` 后全部归零；暂停（只 render 不 onStep）时混合不推进、刀光不增长、不出声（Task 6、7、8、9 测试）。
2. **锁地遇到骨盆前倾、改过腿长的体型、够不到的目标**：脚踝仍在锁定点（前两种）；够不到时腿伸直指向目标，不出现 NaN（Task 1 测试）。
3. **构建提示遇到"不规整"的角色**：动作是直接用 bpy 建的（没有 `keys`）、没有锁地标记、只有飞行道具招式、全是默认动作——不崩溃、不报假提示，旧角色照常构建（Task 3 测试）。
4. **连拍遇到极短招式**：前摇 1 帧、生效 1 帧、收招 1 帧时帧号去重、标签不乱；飞行道具招式取生成帧当"最远"（Task 4 测试）。
5. **对称部件用在不分左右的骨骼上、或用挤出轮廓**：给出清楚的中文错误；镜像出来的网格法线朝外（Task 5 测试）。

---

## 文件结构

| 文件 | 责任 |
|---|---|
| `packages/blender-kit/arena_kit/legs.py`（新） | `solve()` 两段腿解算、`legs()` 给姿势解腿、`lock_span()` 逐帧锁地 |
| `packages/blender-kit/arena_kit/pose.py` | `make_action(..., lock=)` 校验并调用锁地；记录作者关键帧数 `act['arena_keys']` |
| `packages/blender-kit/arena_kit/parts.py` | `add_part` / `make_part` 的 `smooth`、`mirror` |
| `packages/blender-kit/arena_kit/export.py` | `anim.json` 每个动作写 `keys`（有记录时） |
| `packages/blender-kit/arena_kit/__init__.py` | 导出 `legs` |
| `packages/blender-kit/tests/test_legs.py`（新）、`test_parts.py`、`test_export.py` | kit 单测 |
| `packages/bake/src/anim.ts` | `animMetaSchema` 加可选 `keys` |
| `packages/bake/src/quality.ts`（新） | `qualityHints()`：默认动作、关键帧数、锁地脚滑、视觉与判定错位 |
| `packages/bake/src/build.ts` | `BuildReport.hints` |
| `packages/agent-kit/src/build.ts`、`tools.ts` | `BuildSummary.qualityHints`；工具说明 |
| `packages/agent-kit/src/preview.ts` | `sheetFrames()`、拼图 `chromeSheet`、给 `move` 时返回一张 3×3 |
| `packages/agent-kit/examples/ember-monk/build.py`、`pose-helpers.py`、`motion-guide.md` | 改用 `kit.legs` / 锁地；指引补新工具 |
| `packages/render/src/arena-renderer.ts`、`fighter-view.ts` | 大招演出按模拟帧计时；过渡混合 |
| `packages/spec/src/fx.ts`、`docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md` | 拖尾 `to`、`lead` |
| `packages/render/src/fx.ts`、`fx-view.ts`、`ribbon-trail.ts`（新） | 刀光提前、两骨段宽幅刀光 |
| `packages/render/src/sound.ts`（新）、`index.ts` | `soundCues()`、`SoundFx`、`webAudioPlayer()` |
| `apps/arena/src/audio.ts`（新）、`play.ts`、`replay-ui.ts`、`index.html` | 接音效、F7 静音（记在 localStorage） |

制作线 Task 1–5，渲染线 Task 6–9，两线不共享文件。线内按顺序：Task 2、3 用 Task 1 的接口；Task 6、7 都改 `fighter-view.ts` 和 `arena-renderer.ts`；Task 9 改 `arena-renderer.ts` 的构造参数。

---

### Task 1: B3 腿部反解内置 + 锁地

**Files:**
- Create: `packages/blender-kit/arena_kit/legs.py`
- Modify: `packages/blender-kit/arena_kit/pose.py`（`make_action` 加 `lock`；**CRLF 文件**）
- Modify: `packages/blender-kit/arena_kit/__init__.py`
- Test: `packages/blender-kit/tests/test_legs.py`（新）

**Interfaces:**
- Produces:
  - `kit.legs(pose: dict, r: tuple[float, float] | None = None, l: tuple[float, float] | None = None) -> dict`：`r` / `l` 是脚踝的 `(前后, 离地高)`（米；前后相对骨盆静止位置，站立时离地高 0.10）。读 `pose['pelvis']` 的 `loc`、`pitch`。返回新姿势，输入不变。骨长从当前骨架读（改了 `body.leg` / `height` 也对）。
  - `kit.make_action(name, length, keys, active=None, spawn=None, lock=None)`：`lock={'L': (f0, f1), 'R': (f0, f1)}`，在 f0..f1 帧逐帧重解那条腿，脚踝停在第 f0 帧的位置、脚掌放平；写 pose marker `lock_L_start` / `lock_L_end`（R 同理）。
  - `legs.solve(side, hip_x, hip_z, ax, az, tilt=0.0) -> (thigh, shin, foot)`（度）。

- [ ] **Step 1: 写失败的测试** `packages/blender-kit/tests/test_legs.py`

```python
import unittest

import bpy
import arena_kit as kit


class LegsTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter()

    def head(self, name):
        bpy.context.view_layer.update()
        return self.obj.pose.bones[name].head

    def test_ankles_land_on_targets(self):
        p = kit.legs({'pelvis': {'loc': (.05, 0, -.10)}}, r=(-.26, .10), l=(.24, .10))
        kit.apply_pose(self.obj, p)
        self.assertAlmostEqual(self.head('foot_R').x, -.26, places=3)
        self.assertAlmostEqual(self.head('foot_R').z, .10, places=3)
        self.assertAlmostEqual(self.head('foot_L').x, .24, places=3)
        self.assertAlmostEqual(self.head('foot_L').z, .10, places=3)

    def test_pelvis_tilt_is_compensated(self):
        p = kit.legs({'pelvis': {'loc': (0, 0, -.12), 'pitch': 20}}, r=(-.2, .10), l=(.2, .10))
        kit.apply_pose(self.obj, p)
        self.assertAlmostEqual(self.head('foot_R').x, -.2, places=3)
        self.assertAlmostEqual(self.head('foot_L').z, .10, places=3)

    def test_foot_stays_flat(self):
        kit.apply_pose(self.obj, {})
        rest = self.obj.pose.bones['foot_L'].tail.z - self.head('foot_L').z
        kit.apply_pose(self.obj, kit.legs({'pelvis': {'loc': (0, 0, -.2), 'pitch': 15}}, l=(.3, .10)))
        bpy.context.view_layer.update()
        now = self.obj.pose.bones['foot_L'].tail.z - self.obj.pose.bones['foot_L'].head.z
        self.assertAlmostEqual(now, rest, places=3)

    def test_scaled_legs(self):
        kit.reset()
        self.obj = kit.new_fighter({'height': 1000, 'arm': 1000, 'leg': 1150, 'wings': False, 'tail': False})
        kit.apply_pose(self.obj, kit.legs({'pelvis': {'loc': (0, 0, -.1)}}, r=(-.3, .10)))
        self.assertAlmostEqual(self.head('foot_R').x, -.3, places=3)
        self.assertAlmostEqual(self.head('foot_R').z, .10, places=3)

    def test_unreachable_target_straightens_without_nan(self):
        p = kit.legs({}, r=(0, -2.0))
        for n in ('thigh_R', 'shin_R', 'foot_R'):
            v = p[n]['pitch']
            self.assertEqual(v, v)  # 不是 NaN
        self.assertAlmostEqual(p['shin_R']['pitch'], 0.0, places=1)

    def test_input_not_mutated_and_other_bones_kept(self):
        base = {'pelvis': {'loc': (0, 0, -.1)}, 'chest': {'yaw': 10}}
        p = kit.legs(base, l=(.2, .10))
        self.assertNotIn('thigh_L', base)
        self.assertEqual(p['chest'], {'yaw': 10})
        self.assertNotIn('thigh_R', p)

    def test_bad_target_rejected_in_chinese(self):
        with self.assertRaises(ValueError) as cm:
            kit.legs({}, r=(.1,))
        self.assertIn('kit.legs', str(cm.exception))

    def _foot_track(self, act, side, frames):
        self.obj.animation_data.action = act
        out = []
        for f in frames:
            bpy.context.scene.frame_set(f)
            out.append(self.obj.pose.bones['foot_' + side].head.copy())
        self.obj.animation_data.action = None
        return out

    def test_lock_keeps_ankle_planted_while_pelvis_travels(self):
        a = kit.legs({'pelvis': {'loc': (0, 0, -.08)}}, r=(-.25, .10), l=(.25, .10))
        b = kit.pose_from(a, pelvis={'loc': (.2, 0, -.15)})  # 腿的角度不重解：不锁的话左脚会跟着骨盆走 0.2 m
        act = kit.make_action('m_lock', 20, [(1, a), (20, b)], lock={'L': (1, 20)})
        track = self._foot_track(act, 'L', range(1, 21))
        for p in track:
            self.assertAlmostEqual(p.x, track[0].x, delta=.002)
            self.assertAlmostEqual(p.z, track[0].z, delta=.002)
        self.assertEqual(act.pose_markers['lock_L_start'].frame, 1)
        self.assertEqual(act.pose_markers['lock_L_end'].frame, 20)

    def test_without_lock_foot_moves(self):
        a = kit.legs({'pelvis': {'loc': (0, 0, -.08)}}, r=(-.25, .10), l=(.25, .10))
        b = kit.pose_from(a, pelvis={'loc': (.2, 0, -.15)})
        act = kit.make_action('m_free', 20, [(1, a), (20, b)])
        track = self._foot_track(act, 'L', (1, 20))
        self.assertGreater(abs(track[1].x - track[0].x), .1)

    def test_bad_lock_rejected_before_action_created(self):
        for bad in ({'X': (1, 5)}, {'L': (5, 3)}, {'L': (0, 5)}, {'L': (1, 99)}, {'L': 5}):
            with self.assertRaises(ValueError) as cm:
                kit.make_action('m_bad', 20, [(1, {}), (20, {})], lock=bad)
            self.assertIn('锁地', str(cm.exception))
            self.assertIsNone(bpy.data.actions.get('m_bad'))
```

- [ ] **Step 2: 运行，确认失败**

Run: `"E:/webgame/tools/blender-4.5.10-windows-x64/blender.exe" -b --factory-startup --python-exit-code 1 --python packages/blender-kit/tests/run.py`
Expected: FAIL —— `AttributeError: module 'arena_kit' has no attribute 'legs'`，以及 `make_action() got an unexpected keyword argument 'lock'`。

- [ ] **Step 3: 新建 `packages/blender-kit/arena_kit/legs.py`**

```python
"""腿部反解：侧视平面（x 向前、z 向上，骨架坐标，米）里给脚踝位置，求大腿 / 小腿 / 脚掌的 pitch。

骨长从当前骨架读，manifest 里改了 body.leg / height 也对。膝盖总往前弯；够不到时腿伸直指向目标。
脚掌保持静止朝向（平贴地面）。只解侧视平面：锁地段内不要给这条腿写 yaw / roll，骨盆也不要 yaw。
"""
import math

import bpy

from .pose import local_rotation, pose_from
from .skeleton import armature


def _leg(side):
    bones = armature().data.bones
    th, sh = bones['thigh_' + side], bones['shin_' + side]
    return th.head_local.z, th.length, sh.length


def solve(side, hip_x, hip_z, ax, az, tilt=0.0):
    """髋关节在 (hip_x, hip_z)、骨盆前倾 tilt 度时，让脚踝到 (ax, az) 的 (thigh, shin, foot) pitch（度）。"""
    _, a, b = _leg(side)
    dx, dz = ax - hip_x, hip_z - az
    r = max(.04, min((a + b) * .999, math.hypot(dx, dz)))
    knee = math.degrees(math.acos(max(-1.0, min(1.0, (r * r - a * a - b * b) / (2 * a * b)))))
    glob = math.degrees(math.atan2(dx, dz) + math.acos(max(-1.0, min(1.0, (a * a + r * r - b * b) / (2 * a * r)))))
    return glob + tilt, -knee, knee - glob


def legs(pose, r=None, l=None):
    """在 pose 上解腿：r / l 是右 / 左脚踝的 (前后, 离地高)（米；前后相对骨盆静止位置，站立时离地高 0.10）。
    骨盆移动、下沉、前倾时脚留在给定位置。只给一条腿就只解那条。返回新姿势，pose 不变。"""
    pel = pose.get('pelvis') or {}
    x, _, z = pel.get('loc', (0.0, 0.0, 0.0))
    tilt = pel.get('pitch', 0.0)
    out = {}
    for side, tgt in (('R', r), ('L', l)):
        if tgt is None:
            continue
        if not isinstance(tgt, (tuple, list)) or len(tgt) != 2:
            raise ValueError('kit.legs：%s 要写成 (前后, 离地高)，收到 %r' % (side.lower(), tgt))
        hip_z, _, _ = _leg(side)
        th, sh, ft = solve(side, x, hip_z + z, tgt[0], tgt[1], tilt)
        out['thigh_' + side], out['shin_' + side], out['foot_' + side] = {'pitch': th}, {'pitch': sh}, {'pitch': ft}
    return pose_from(pose, **out)


def check_lock(lock, length):
    """校验 make_action 的 lock 参数；不合法时抛中文 ValueError。"""
    if not isinstance(lock, dict):
        raise ValueError('锁地 lock 要写成 {"L": (开始帧, 结束帧)}，收到 %r' % (lock,))
    for side, span in lock.items():
        if side not in ('L', 'R'):
            raise ValueError('锁地 lock 的键只能是 "L" 或 "R"，收到 %r' % (side,))
        if not isinstance(span, (tuple, list)) or len(span) != 2:
            raise ValueError('锁地 lock["%s"] 要写成 (开始帧, 结束帧)，收到 %r' % (side, span))
        f0, f1 = span
        if not (isinstance(f0, int) and isinstance(f1, int) and 1 <= f0 < f1 <= length):
            raise ValueError('锁地 lock["%s"] 要满足 1 ≤ 开始 < 结束 ≤ %d，收到 %r' % (side, length, span))


def lock_span(obj, side, f0, f1):
    """f0..f1 帧逐帧重解这条腿：脚踝停在第 f0 帧的位置，脚掌放平。调用时动作已挂在 obj 上。"""
    scene = bpy.context.scene
    keep = scene.frame_current
    scene.frame_set(f0)
    t = obj.pose.bones['foot_' + side].head.copy()
    names = ('thigh_', 'shin_', 'foot_')
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        pel = obj.pose.bones['pelvis']
        v = pel.tail - pel.head
        tilt = math.degrees(math.atan2(v.x, v.z))
        hip = obj.pose.bones['thigh_' + side].head
        for n, pitch in zip(names, solve(side, hip.x, hip.z, t.x, t.z, tilt)):
            pb = obj.pose.bones[n + side]
            pb.rotation_quaternion = local_rotation(obj.data.bones[n + side], pitch)
            pb.keyframe_insert('rotation_quaternion', frame=f, group=pb.name)
    scene.frame_set(keep)
```

- [ ] **Step 4: 改 `pose.py` 的 `make_action`（保持 CRLF）**

签名加 `lock=None`，文档串末尾补一句：`lock={'L': (开始, 结束)} 让这只脚在该帧段锁地（逐帧重解腿，脚掌放平）`。

在 `spawn` 校验之后、`obj = armature()` 之前加：

```python
    if lock is not None:
        from .legs import check_lock
        check_lock(lock, length)
```

在插入关键帧的循环之后、`eases = …` 之前加：

```python
    if lock:
        from .legs import lock_span
        for side in sorted(lock):
            f0, f1 = lock[side]
            lock_span(obj, side, f0, f1)
            act.pose_markers.new('lock_%s_start' % side).frame = f0
            act.pose_markers.new('lock_%s_end' % side).frame = f1
```

（`legs.py` 在模块顶层 import `pose`，所以 `pose.py` 里只能在函数内延迟 import，避免循环导入。）

`__init__.py`：在 `from .pose import …` 一行之后加 `from .legs import legs`。

改完确认：`file packages/blender-kit/arena_kit/pose.py` 显示 CRLF，`git diff` 里没有混合行尾（新加的行也是 `\r\n` 结尾）。

- [ ] **Step 5: 运行，确认通过**

Run: 同 Step 2。
Expected: 全部 OK（原有 51 个 + 新增 10 个）。

- [ ] **Step 6: 跑 agent-kit 测试（`kitApi` 分节会自动收录带文档串的公开函数）**

Run: `pnpm vitest run packages/agent-kit`
Expected: 全部通过。若有快照 / 断言依赖函数清单，按新增的 `legs` 更新。

- [ ] **Step 7: 提交**

```bash
git add packages/blender-kit/arena_kit/legs.py packages/blender-kit/arena_kit/pose.py packages/blender-kit/arena_kit/__init__.py packages/blender-kit/tests/test_legs.py
git commit -m "feat(kit): kit.legs 腿部反解（按骨架读腿长），make_action 支持 lock 锁地"
```

---

### Task 2: 范例与指引改用 `kit.legs` / 锁地

**Files:**
- Modify: `packages/agent-kit/examples/ember-monk/build.py`
- Modify: `packages/agent-kit/examples/pose-helpers.py`
- Modify: `packages/agent-kit/examples/motion-guide.md`
- Modify: `packages/agent-kit/test/spec-sections.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `kit.legs(pose, r=(x, z), l=(x, z))`、`make_action(..., lock={'L': (f0, f1)})`。

- [ ] **Step 1: 改测试（先红）** `spec-sections.test.ts`

- `examples` 分节的断言列表里把 `'def legs'` 换成 `'kit.legs('`，并加 `'lock='`。
- `motion 带表现力指引…` 一例：`expect(t).toContain('def legs(')` 换成 `expect(t).toContain('kit.legs(')`；加 `expect(t).not.toContain('def legs(')`。
- 删掉 `motion 里的 legs() 把脚踝解到指定落点（正运动学校验）` 整个用例（反解已移到 kit，正确性由 Task 1 的 Blender 测试保证），同时删掉只为它导入的 `spawnSync` 等（若别处没用）。

Run: `pnpm vitest run packages/agent-kit/test/spec-sections.test.ts`
Expected: FAIL（范例和指引里还是 `def legs`）。

- [ ] **Step 2: 改 `ember-monk/build.py`**

- 删掉本地的 `LEG` 常量、`legs()` 函数和 `from math import …`（确认文件别处不再用 `acos/atan2/degrees/hypot`）。
- `base()` 的最后一行改成：

```python
    return kit.pose_from(kit.legs(p, r=(rx, rz), l=(lx, lz)), **bones)
```

- 文件头第三行注释里的"⑥ 脚踝反解，骨盆移动时支撑脚锁地"改成"⑥ kit.legs 定脚踝、lock= 让支撑脚锁地"。
- 给至少两个招式加 `lock=`：`move_6SP` 的左脚（前脚当轴，整个出招到收招都踩住）和 `move_5H` 或 `move_5L` 的支撑脚（骨盆前送的那段）。帧段取"这只脚在关键帧里的目标没变"的那段。
- `build.py` 行数必须 ≤ 150（删 `legs()` 会空出十来行）。

- [ ] **Step 3: 改 `pose-helpers.py`**

- 删掉 `legs()` 和 `from math import …` 一行；`pose()` 里 `if feet: legs(p, *feet)` 改成：

```python
    if feet:
        p = kit.legs(p, r=feet[0:2], l=feet[2:4])
```

- 文件头说明改成："动作辅助函数（粘进 build.py 用）。腿用 kit.legs 反解（骨长按体型自动缩放），不靠手填膝盖角度。"；`feet` 参数说明改成"feet 是 (右脚前后, 右脚离地高, 左脚前后, 左脚离地高)，交给 kit.legs"。用法示例保留，加一行：`#   kit.make_action("move_5H", 40, [...], active=(19, 22), lock={"L": (1, 40)})   # 前脚整招踩住`。

- [ ] **Step 4: 改 `motion-guide.md`**

- "## kit 自带的写法"一节：把"反解出来的膝盖总往前弯…（见 ember-monk 的 `sweep()`）"这一条保留，在它前面加两条：
  - `` `kit.legs(姿势, r=(前后, 离地高), l=(…))`：给脚踝落点，解出大腿 / 小腿 / 脚掌（骨长按 manifest 的 body 自动缩放；骨盆移动、下沉、前倾时脚留在原地）。``
  - `` `make_action(..., lock={'L': (开始帧, 结束帧)})`：这段帧里左脚逐帧锁地、脚掌放平——关键帧之间骨盆移动时支撑脚也不滑。锁地段内不要给这条腿写 yaw。``
- "## 不要手填膝盖角度"一节第一句改成："下面的辅助函数一次描述全身，腿交给 `kit.legs` 反解，脚不会滑、不会悬空；帧与帧之间只改要变的量。直接粘进 `build.py` 开头附近使用。"

- [ ] **Step 5: 构建范例并跑测试**

Run（按顺序）：
1. `pnpm fg packages/agent-kit/examples/ember-monk --out <临时目录>` —— Expected: 构建成功，预算不超过 1000。
2. `pnpm vitest run packages/agent-kit` —— Expected: 全部通过（含 `build.py ≤ 150 行`）。
3. `pnpm test:blender` —— Expected: 全部通过（ember-monk 集成测试 + 现有角色）。
4. Blender kit 单测 —— Expected: 全部 OK。

用 Task 8 第一批留下的方式出侧视预览（见 `E:/fightinggame-expr1/.superpowers/sdd/2026-12-03-expressiveness-batch1/task-8-report.md` 的预览做法），确认 6SP、加了锁地的招式支撑脚不再滑、姿势与改动前一致。预览图放 `.superpowers/sdd/<本计划工作区>/ember-previews/`，不提交。

- [ ] **Step 6: 提交**

```bash
git add packages/agent-kit/examples packages/agent-kit/test/spec-sections.test.ts
git commit -m "feat(agent-kit): 范例与动作指引改用 kit.legs 和锁地"
```

---

### Task 3: B5 构建时的观感提示

**Files:**
- Modify: `packages/blender-kit/arena_kit/pose.py`（记 `act['arena_keys']`；**CRLF**）
- Modify: `packages/blender-kit/arena_kit/export.py`
- Modify: `packages/blender-kit/tests/test_export.py`
- Modify: `packages/bake/src/anim.ts`
- Create: `packages/bake/src/quality.ts`
- Modify: `packages/bake/src/build.ts`
- Test: `packages/bake/test/quality.test.ts`（新）
- Modify: `packages/agent-kit/src/build.ts`、`packages/agent-kit/src/tools.ts`
- Modify: `packages/agent-kit/test/`（构建工具的现有测试文件，`grep -l "build(" packages/agent-kit/test`）
- Modify: `packages/agent-kit/examples/motion-guide.md`（"做完自检"）

**Interfaces:**
- Consumes: Task 1 的 pose marker 名 `lock_<L|R>_start` / `lock_<L|R>_end`。
- Produces: `qualityHints(rig: Rig, meta: AnimMeta, moves: MovesFile, frames: FramesFile): string[]`（≤ 10 行）；`BuildReport.hints?: string[]`；`BuildSummary.qualityHints: string[]`；`anim.json` 的 `actions[name].keys?: number`。

- [ ] **Step 1: kit 侧先写失败测试**（`test_export.py` 里加）

```python
    def test_anim_json_records_author_key_count(self):
        kit.make_action('move_5L', 20, [(1, {}), (6, {}), (12, {}), (20, {})], active=(10, 12))
        meta = kit.export(self.out)  # 沿用本文件现有用例的导出目录写法
        self.assertEqual(meta['actions']['move_5L']['keys'], 4)

    def test_bpy_made_action_has_no_key_count(self):
        act = bpy.data.actions.new('raw')
        act.use_fake_user = True
        meta = kit.export(self.out)
        self.assertNotIn('keys', meta['actions']['raw'])
```

（照本文件已有用例的 `setUp`、输出目录、建骨架方式写；锁地插的逐帧键不计入 `keys`。）

Run: Blender kit 单测。Expected: FAIL（`KeyError: 'keys'`）。

- [ ] **Step 2: kit 侧实现**

`pose.py`（CRLF）`make_action` 里 `act.frame_end = length` 之后加：

```python
    act['arena_keys'] = len(resolved)
```

`export.py` 里 `actions[act.name] = {…}` 改成：

```python
        entry = {
            'start': int(act.frame_range[0]),
            'end': int(act.frame_range[1]),
            'markers': {m.name: int(m.frame) for m in act.pose_markers},
        }
        if 'arena_keys' in act:
            entry['keys'] = int(act['arena_keys'])
        actions[act.name] = entry
```

Run: Blender kit 单测。Expected: 全部 OK。

- [ ] **Step 3: bake 侧先写失败测试** `packages/bake/test/quality.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { makeTestPack } from '@arena/spec/testing';
import { commonActions, makeRigGlb, swingBy } from '../src/testing';
import { readRig } from '../src/gltf';
import { qualityHints } from '../src/quality';
import type { AnimMeta } from '../src/anim';

const meta = (actions: AnimMeta['actions'], defaults: string[] = []): AnimMeta =>
  ({ fps: 60, skeleton: 'arena-humanoid-v1', blender: '4.5', defaultBody: false, defaults, parts: 1, actions });

describe('qualityHints', () => {
  it('规整的角色：没有提示', async () => {
    const pack = makeTestPack();
    const rig = await readRig(await makeRigGlb({ actions: commonActions(4) }));
    const acts = Object.fromEntries([...rig.anims.keys()].map(n => [n, { start: 1, end: 4, markers: {}, keys: 9 }]));
    expect(qualityHints(rig, meta(acts), pack.moves, pack.frames)).toEqual([]);
  });

  it('默认动作、关键帧偏少各一行', async () => {
    const pack = makeTestPack();
    const rig = await readRig(await makeRigGlb({ actions: commonActions(4) }));
    const h = qualityHints(rig, meta({ move_5L: { start: 1, end: 20, markers: {}, keys: 4 }, raw: { start: 1, end: 5, markers: {} } }, ['idle', 'walk_f']), pack.moves, pack.frames);
    expect(h[0]).toContain('idle、walk_f');
    expect(h.some(l => l.includes('5L 4'))).toBe(true);
    expect(h.join('\n')).not.toContain('raw');
  });

  it('锁地段脚滑超过 15 mm 时提示，带帧段和毫米数', async () => {
    const pack = makeTestPack();
    const glb = await makeRigGlb({ actions: [...commonActions(4), { name: 'move_5L', frames: 20, rot: { thigh_L: swingBy(0, 40) } }] });
    const rig = await readRig(glb);
    const h = qualityHints(rig, meta({ move_5L: { start: 1, end: 20, markers: { lock_L_start: 1, lock_L_end: 20 }, keys: 9 } }), pack.moves, pack.frames);
    expect(h.some(l => /脚滑：move_5L 左脚锁地段（1–20 帧）滑了 \d+ mm/.test(l))).toBe(true);
  });

  it('最多 10 行', async () => {
    const pack = makeTestPack();
    const rig = await readRig(await makeRigGlb({ actions: commonActions(4) }));
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`move_x${i}`, { start: 1, end: 20, markers: { lock_L_start: 1, lock_L_end: 2 }, keys: 1 }]));
    expect(qualityHints(rig, meta(many, ['idle']), pack.moves, pack.frames).length).toBeLessThanOrEqual(10);
  });
});
```

（`makeRigGlb` / `swingBy` / `commonActions` 的导入路径照 `packages/bake/test` 里现有测试写；`swingBy(from, to)` 是"从 from 度摆到 to 度"的动画——以 `packages/bake/src/testing.ts` 的实际签名为准，目的只是让大腿摆动、脚踝明显移动。测试包里招式的 `attackParts` 若在合成动画下触发"视觉与判定错位"提示，第一例改成只断言没有"默认动作 / 关键帧 / 脚滑"三类提示。）

Run: `pnpm vitest run packages/bake/test/quality.test.ts`
Expected: FAIL（`Cannot find module '../src/quality'`）。

- [ ] **Step 4: 实现 `packages/bake/src/quality.ts`，并给 `anim.ts` 加字段**

`anim.ts` 的 action 对象加 `keys: z.number().int().nonnegative().optional(),`。

```ts
import type { FramesFile, MovesFile, Slot } from '@arena/spec';
import { moveAction, type AnimMeta } from './anim';
import { frameTime, sampleWorld, type Rig } from './gltf';

/** 每招建议的最少作者关键帧数 */
export const MIN_KEYS = 8;
/** 锁地段内允许的脚踝水平漂移（毫米） */
export const SLIDE_MM = 15;
const MAX_LINES = 10;

/** 构建后的观感提示：不阻断构建，每项一行，最多 10 行 */
export function qualityHints(rig: Rig, meta: AnimMeta, moves: MovesFile, frames: FramesFile): string[] {
  const out: string[] = [];
  if (meta.defaults.length) out.push(`${meta.defaults.length} 个公共动作还是默认人偶：${meta.defaults.join('、')}（自制 idle / walk_f / walk_b 观感提升最明显）`);

  const few = Object.entries(meta.actions)
    .filter(([n, a]) => n.startsWith('move_') && a.keys !== undefined && a.keys < MIN_KEYS)
    .map(([n, a]) => `${n.slice('move_'.length)} ${a.keys}`);
  if (few.length) out.push(`关键帧偏少（建议每招 ≥ ${MIN_KEYS}）：${few.join('、')}`);

  for (const [name, a] of Object.entries(meta.actions)) {
    const anim = rig.anims.get(name);
    if (!anim) continue;
    for (const side of ['L', 'R'] as const) {
      const s = a.markers[`lock_${side}_start`];
      const e = a.markers[`lock_${side}_end`];
      if (s === undefined || e === undefined || e <= s) continue;
      const foot = `foot_${side}`;
      const p0 = sampleWorld(rig, anim, frameTime(s, meta.fps)).pos.get(foot);
      if (!p0) continue;
      let worst = 0;
      for (let f = s + 1; f <= e; f++) {
        const p = sampleWorld(rig, anim, frameTime(f, meta.fps)).pos.get(foot)!;
        worst = Math.max(worst, Math.hypot(p[0] - p0[0], p[2] - p0[2]));
      }
      const mm = Math.round(worst * 1000);
      if (mm > SLIDE_MM) out.push(`脚滑：${name} ${side === 'L' ? '左' : '右'}脚锁地段（${s}–${e} 帧）滑了 ${mm} mm`);
    }
  }

  for (const [slot, def] of Object.entries(moves.moves) as [Slot, NonNullable<MovesFile['moves'][Slot]>][]) {
    const b = frames.moves[slot];
    const anim = rig.anims.get(moveAction(slot));
    const parts = 'attackParts' in def ? def.attackParts : [];
    if (!b || !anim || !parts.length || def.block === 'projectile') continue;
    const total = b.startup + b.active + b.recovery;
    let best = -Infinity;
    let bestF = 0;
    for (let f = 1; f <= total; f++) {
      const w = sampleWorld(rig, anim, frameTime(f, meta.fps));
      for (const p of parts) {
        const q = w.pos.get(p.to);
        if (q && q[0] > best) { best = q[0]; bestF = f; }
      }
    }
    const a0 = b.startup + 1;
    const a1 = b.startup + b.active;
    if (bestF < a0 - 1 || bestF > a1 + 1) out.push(`${slot}：攻击部位伸得最远是第 ${bestF} 帧，生效段是 ${a0}–${a1} 帧（看起来打到的时刻和判定对不上）`);
  }

  return out.length > MAX_LINES ? [...out.slice(0, MAX_LINES - 1), `……另有 ${out.length - MAX_LINES + 1} 条`] : out;
}
```

（`frameTime(f, fps)` 与 `moves.ts` 的用法一致：动作第 f 帧。glTF 里 x 仍是面朝方向、地面是 x–z 平面。若 `MovesFile['moves']` 的类型写法不同，按 `packages/spec/src/types.ts` 调整类型标注，逻辑不变。）

`build.ts`：`BuildReport` 加 `hints?: string[];`；成功路径（`return finish({ ok: …, errors, validation, … })`）里加 `hints: qualityHints(rig, meta, parsed.data as MovesFile, frames)`。

Run: `pnpm vitest run packages/bake`
Expected: 全部通过。

- [ ] **Step 5: agent-kit 把提示带给模型**

`packages/agent-kit/src/build.ts`：`BuildSummary` 加 `qualityHints: string[]`，返回对象里加 `qualityHints: r.hints ?? []`。
`tools.ts` 的 `arena_build` 说明末尾加：`；成功时附 qualityHints（不阻断的观感提示：默认动作、关键帧数、锁地脚滑、视觉与判定错位）`。
找到 agent-kit 里 `build()` 的现有测试（假构建器返回 `BuildReport`），加一例：假构建器返回 `hints: ['x']` 时 `qualityHints` 是 `['x']`，不给 `hints` 时是 `[]`。
`motion-guide.md` "## 做完自检"末尾加一条：`3. 看 arena_build 返回的 qualityHints：默认动作、关键帧偏少、锁地脚滑、"最远帧和生效段对不上"，逐条处理或确认是有意为之。`

Run: `pnpm vitest run packages/agent-kit packages/bake`，`pnpm typecheck`，Blender kit 单测，`pnpm test:blender`。
Expected: 全部通过；现有角色构建成功，`frames.json` 与改动前相同（集成测试里的确定性 / 帧表断言照常通过）。

- [ ] **Step 6: 提交**

```bash
git add packages/blender-kit packages/bake packages/agent-kit
git commit -m "feat(build): 构建返回 qualityHints（默认动作、关键帧数、锁地脚滑、视觉与判定错位）"
```

---

### Task 4: B4 连拍预览（3×3 拼图）

**Files:**
- Modify: `packages/agent-kit/src/preview.ts`
- Modify: `packages/agent-kit/src/tools.ts`（`arena_render_preview` 说明）
- Modify: `packages/agent-kit/test/preview.test.ts`
- Modify: `packages/agent-kit/examples/motion-guide.md`（"做完自检"第 1 条）

**Interfaces:**
- Produces: `sheetFrames(b: BakedMove): { frame: number; label: string }[]`；`type SheetMaker = (images: string[], labels: string[], outPath: string) => Promise<string>`；`chromeSheet: SheetMaker`；`renderPreview(ws, id, { move, dist, shooter, sheet })`——给 `move` 时返回 `images: [拼图路径]`。

- [ ] **Step 1: 写失败的测试**（`preview.test.ts`）

```ts
import { planShots, renderPreview, sheetFrames, type SheetMaker, type Shooter } from '../src/preview';

const fakeSheet: SheetMaker = async (imgs, labels, out) => { writeFileSync(out, JSON.stringify({ imgs: imgs.length, labels })); return out; };

it('连拍帧：起手 / 蓄力 / 首生效 / 最远 / 回收 / 收招，帧号递增不重复', () => {
  const b = { startup: 12, active: 3, recovery: 18, hit: [[{ x: 300, y: 1200, r: 80 }], [{ x: 520, y: 1200, r: 80 }], [{ x: 400, y: 1200, r: 80 }]], hurtExt: [], lEff: 600, windup: { angleDeg: 0, travel: 0 } };
  const s = sheetFrames(b as never);
  expect(s.map(x => x.frame)).toEqual([1, 4, 8, 12, 13, 14, 15, 24, 33]);
  expect(s.map(x => x.label)).toEqual(['起手', '蓄力', '蓄力', '前摇末', '首生效', '最远', '末生效', '回收', '收招']);
});

it('极短招式：帧号去重、不越界', () => {
  const b = { startup: 1, active: 1, recovery: 1, hit: [[{ x: 100, y: 1000, r: 50 }]], hurtExt: [], lEff: 200, windup: { angleDeg: 0, travel: 0 } };
  const s = sheetFrames(b as never);
  expect(s.map(x => x.frame)).toEqual([1, 2, 3]);
  expect(new Set(s.map(x => x.frame)).size).toBe(s.length);
});

it('飞行道具招式：最远取生成帧', () => {
  const b = { startup: 10, active: 2, recovery: 20, hit: [[], []], hurtExt: [], lEff: 0, windup: { angleDeg: 0, travel: 0 }, spawn: { frame: 12, x: 0, y: 0 } };
  const s = sheetFrames(b as never);
  expect(s.find(x => x.label === '最远')?.frame).toBe(12);
});

it('给了招式：一张拼图，扣 1 次预览', async () => {
  const { ws } = tmpWs();
  built(ws);
  const r = await renderPreview(ws, 'aa', { move: '5L', dist: dist(), shooter: fake, sheet: fakeSheet });
  expect(r.images.length).toBe(1);
  expect(r.images[0]).toMatch(/5L-sheet\.png$/);
  expect(r.remainingPreviews).toBe(39);
});
```

现有用例"给了招式：该招式的关键帧"改成断言 `planShots('aa', f, '5L')` 的每个 `name` 以 `5L-f` 开头、数量等于 `sheetFrames(f.moves['5L']).length`、每个都带 `label`。

Run: `pnpm vitest run packages/agent-kit/test/preview.test.ts`
Expected: FAIL（`sheetFrames` 未导出）。

- [ ] **Step 2: 实现**（`preview.ts`）

`ShotSpec` 加可选 `label?: string`。删掉 `keyFrames()`，加：

```ts
/** 连拍帧：起手 / 两张蓄力 / 前摇末 / 首生效 / 最远 / 末生效 / 回收 / 收招；去重后按帧号排 */
export function sheetFrames(b: BakedMove): { frame: number; label: string }[] {
  const s = b.startup, a = b.active, total = b.startup + b.active + b.recovery;
  let peak = b.spawn?.frame ?? s + 1;
  let far = -Infinity;
  b.hit.forEach((cs, k) => cs.forEach(c => { if (c.x + c.r > far) { far = c.x + c.r; peak = s + 1 + k; } }));
  const want: [number, string][] = [
    [1, '起手'], [Math.ceil(s / 3), '蓄力'], [Math.ceil((2 * s) / 3), '蓄力'], [s, '前摇末'],
    [s + 1, '首生效'], [peak, '最远'], [s + a, '末生效'], [s + a + Math.ceil(b.recovery / 2), '回收'], [total, '收招'],
  ];
  const seen = new Set<number>();
  const out: { frame: number; label: string }[] = [];
  for (const [f0, label] of want) {
    const f = Math.min(Math.max(f0, 1), total);
    if (seen.has(f)) continue;
    seen.add(f);
    out.push({ frame: f, label });
  }
  return out.sort((x, y) => x.frame - y.frame);
}

export type SheetMaker = (images: string[], labels: string[], outPath: string) => Promise<string>;

/** 用无头 Chrome 把截图排成 3 列拼图，每格左上角写标签 */
export const chromeSheet: SheetMaker = async (images, labels, outPath) => {
  const cells = images.map((p, i) => `<figure><img src="data:image/png;base64,${readFileSync(p).toString('base64')}"><figcaption>${labels[i] ?? ''}</figcaption></figure>`).join('');
  const html = `<html><body style="margin:0;background:#111"><div style="display:grid;grid-template-columns:repeat(3,320px);gap:2px">${cells}</div>
<style>figure{margin:0;position:relative}img{width:320px;height:320px;display:block}figcaption{position:absolute;left:6px;top:4px;font:14px sans-serif;color:#fff;background:#0009;padding:1px 5px}</style></body></html>`;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 964, height: 200 } });
    await page.setContent(html);
    await page.screenshot({ path: outPath, fullPage: true });
    return outPath;
  } finally {
    await browser.close();
  }
};
```

`planShots` 给了 `move` 时：

```ts
    return sheetFrames(b).map(({ frame, label }) => ({
      name: `${move}-f${frame}`,
      label: `${label} f${frame}`,
      query: `mode=preview&p1=${pid}&move=${encodeURIComponent(move)}&frame=${frame}&hitbox=1`,
    }));
```

`renderPreview` 的参数加 `sheet?: SheetMaker`；截图之后：

```ts
    const shot = await (o.shooter ?? chromeShooter)(srv.url, shots, outDir);
    const images = o.move === undefined
      ? shot
      : [await (o.sheet ?? chromeSheet)(shot, shots.map(s => s.label ?? s.name), join(outDir, `${o.move}-sheet.png`))];
    return { images, remainingPreviews: ws.status().remaining.preview };
```

`tools.ts` 里 `arena_render_preview` 的说明把"给 move 时出该招式的关键帧"改成"给 move 时返回一张 3×3 连拍（起手 / 蓄力 / 首生效 / 最远 / 回收…，每格标帧号）"。
`motion-guide.md` "做完自检"第 1 条改成：`每个招式 arena_render_preview(id, move=…) 看一张连拍：判定圆有没有落在肢体该在的位置（红=攻击），"最远"那格是不是在生效段里。`

- [ ] **Step 3: 运行，确认通过**

Run: `pnpm vitest run packages/agent-kit`，`pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 4: 真机冒烟（需要本机 Chrome 与前端产物）**

Run: `pnpm --filter @arena/app build`，然后用 `packages/agent-kit` 现有的 CLI / 测试工作区对一个已构建角色调 `renderPreview(…, { move: '5L' })`（照 `packages/agent-kit/test` 里集成测试或 `src/cli.ts` 的用法）。
Expected: 生成 `previews/NNN/5L-sheet.png`，3 列、每格有标签。用 Read 打开看一眼。若本机环境跑不起来，在报告里写明，由主控在最终检查时补看。

- [ ] **Step 5: 提交**

```bash
git add packages/agent-kit/src/preview.ts packages/agent-kit/src/tools.ts packages/agent-kit/test/preview.test.ts packages/agent-kit/examples/motion-guide.md
git commit -m "feat(agent-kit): arena_render_preview 给招式时返回一张 3×3 连拍（带帧号和标签）"
```

---

### Task 5: B7 平滑着色、对称部件

**Files:**
- Modify: `packages/blender-kit/arena_kit/parts.py`
- Modify: `packages/blender-kit/tests/test_parts.py`

**Interfaces:**
- Produces: `kit.add_part(bone, shape, size, offset=…, rotation=…, material=None, name=None, segments=16, profile=None, depth=0.05, smooth=False, mirror=False)`——`mirror=True` 时返回 `(本体, 镜像)`，计 2 个部件；否则返回单个部件（与现在相同）。`make_part` 同样加 `smooth`（不加 `mirror`）。

- [ ] **Step 1: 写失败的测试**（`test_parts.py` 的 `PartsTest` 里加）

```python
    def test_smooth_flag(self):
        flat = kit.add_part('chest', 'sphere', (.1, .1, .1))
        soft = kit.add_part('chest', 'sphere', (.1, .1, .1), smooth=True)
        self.assertFalse(any(p.use_smooth for p in flat.data.polygons))
        self.assertTrue(all(p.use_smooth for p in soft.data.polygons))

    def _world_verts(self, obj):
        bpy.context.view_layer.update()
        return sorted((round(v.x, 4), round(v.y, 4), round(v.z, 4)) for v in (obj.matrix_world @ w.co for w in obj.data.vertices))

    def test_mirror_makes_reflected_twin_on_other_side(self):
        before = kit.STATE['parts']
        a, b = kit.add_part('upperArm_R', 'extrude', None, profile=[(0, 0), (.06, 0), (.04, .12)], depth=.03,
                            offset=(.02, -.03, -.05), rotation=(10, 20, 30), mirror=True)
        self.assertEqual(kit.STATE['parts'] - before, 2)
        self.assertEqual(b.parent_bone, 'upperArm_L')
        want = sorted((x, round(-y, 4) + 0.0, z) for x, y, z in self._world_verts(a))
        got = [(x, y + 0.0, z) for x, y, z in self._world_verts(b)]
        for p, q in zip(want, got):
            for i in range(3):
                self.assertAlmostEqual(p[i], q[i], places=3)

    def test_mirror_normals_point_outward(self):
        a, b = kit.add_part('thigh_L', 'box', (.1, .1, .2), mirror=True)
        for obj in (a, b):
            bpy.context.view_layer.update()
            c = sum((obj.matrix_world @ v.co for v in obj.data.vertices), Vector()) / len(obj.data.vertices)
            for poly in obj.data.polygons:
                n = obj.matrix_world.to_3x3() @ poly.normal
                ctr = obj.matrix_world @ poly.center
                self.assertGreater(n.dot(ctr - c), 0)

    def test_mirror_needs_sided_bone(self):
        with self.assertRaises(ValueError) as cm:
            kit.add_part('chest', 'box', (.1, .1, .1), mirror=True)
        self.assertIn('mirror', str(cm.exception))
```

（文件头补 `from mathutils import Vector`；`kit.STATE` 在 `arena_kit/__init__.py` 已导出。）

Run: Blender kit 单测。Expected: FAIL（`unexpected keyword argument 'smooth'`）。

- [ ] **Step 2: 实现**（`parts.py`）

```python
_SIDE = re.compile(r'_(L|R)(?=_|$)')


def _twin(bone):
    if not _SIDE.search(bone):
        raise ValueError('kit.add_part：mirror=True 需要分左右的骨骼（名字带 _L / _R），%s 不是' % bone)
    return _SIDE.sub(lambda m: '_' + ('L' if m.group(1) == 'R' else 'R'), bone)


def _place(bone, shape, size, offset, rotation, material, name, segments, profile, depth, smooth, mirrored):
    obj = armature()
    if bone not in obj.data.bones:
        raise ValueError('未知骨骼 %s' % bone)
    bm = _shape(shape, size, segments, profile, depth)
    if mirrored:
        bmesh.ops.scale(bm, vec=(1.0, -1.0, 1.0), verts=bm.verts)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    if smooth:
        for f in bm.faces:
            f.smooth = True
    mesh = bpy.data.meshes.new(name or 'part_%s_%s' % (bone, shape))
    bm.to_mesh(mesh)
    bm.free()
    if material is not None:
        mesh.materials.append(material)
    part = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.scene.collection.objects.link(part)
    head = obj.matrix_world @ obj.data.bones[bone].head_local
    rot = Euler([math.radians(a) for a in rotation], 'XYZ').to_matrix().to_4x4()
    off = Vector(offset)
    if mirrored:
        flip = Matrix.Diagonal((1.0, -1.0, 1.0, 1.0))
        rot = flip @ rot @ flip
        off = Vector((off.x, -off.y, off.z))
    part.parent = obj
    part.parent_type = 'BONE'
    part.parent_bone = bone
    bpy.context.view_layer.update()
    part.matrix_world = Matrix.Translation(head + off) @ rot
    return part


def make_part(bone, shape, size, offset=(0, 0, 0), rotation=(0, 0, 0), material=None, name=None,
              segments=16, profile=None, depth=0.05, smooth=False):
    """创建一个挂在骨骼上的部件（不计入作者部件数）。smooth=True 平滑着色。"""
    return _place(bone, shape, size, offset, rotation, material, name, segments, profile, depth, smooth, False)


def add_part(bone, shape, size, offset=(0, 0, 0), rotation=(0, 0, 0), material=None, name=None,
             segments=16, profile=None, depth=0.05, smooth=False, mirror=False):
    """作者部件：挂在 bone 上，offset 按骨架轴向从骨骼头部量起。smooth=True 平滑着色；
    mirror=True 在另一侧（_L↔_R）同时生成镜像件，返回 (本体, 镜像)，计 2 个部件。"""
    twin = _twin(bone) if mirror else None
    part = _place(bone, shape, size, offset, rotation, material, name, segments, profile, depth, smooth, False)
    STATE['parts'] += 1
    if twin is None:
        return part
    other = _place(twin, shape, size, offset, rotation, material, name and name + '_mirror', segments, profile, depth, smooth, True)
    STATE['parts'] += 1
    return part, other
```

（文件头补 `import re`；`Matrix`、`Vector`、`Euler`、`bmesh` 若未导入则补上。镜像件的头部位置用对侧骨骼的 `head_local`，骨架本身左右对称，所以等于本体头部的镜像。）

- [ ] **Step 3: 运行，确认通过**

Run: Blender kit 单测；`pnpm vitest run packages/agent-kit`（`kitApi` 分节收录了 `add_part` 文档串）；`pnpm test:blender`。
Expected: 全部通过；现有角色构建结果不变。

- [ ] **Step 4: 提交**

```bash
git add packages/blender-kit/arena_kit/parts.py packages/blender-kit/tests/test_parts.py
git commit -m "feat(kit): add_part 支持 smooth 平滑着色、mirror 一次生成左右对称件"
```

---

### Task 6: 大招演出与屏幕色调按模拟帧计时

**Files:**
- Modify: `packages/render/src/arena-renderer.ts`
- Modify: `packages/render/src/fighter-view.ts`
- Modify: `packages/render/test/renderer.test.ts`、`packages/render/test/fighter-view.test.ts`

**Interfaces:**
- Produces: `FighterView.tickGlow(): void`（暖色高亮按模拟帧倒数）；`tickFlash()` 只倒数受击闪白。`ArenaRenderer.onStep` 开头先推进已有的屏幕色调、高亮和镜头推近，再处理本步的新事件；`render` 不再推进它们。

- [ ] **Step 1: 写失败的测试**（`renderer.test.ts`，沿用本文件构造大招开始那一步的现有写法——第一批 Task 4 的测试已经有"大招第 1 帧"的世界构造）

```ts
it('暂停（只 render 不 onStep）时大招暗屏、高亮、镜头推近都保持', async () => {
  const { r, w, side } = await superStart(); // 本文件已有的构造：onStep 了大招第 1 帧，side 是放大招的一方
  for (let i = 0; i < 100; i++) r.render(w, null, 1);
  expect(r.tone.exposure).toBeLessThan(1);
  expect(r.views[side].isGlowing).toBe(true);
});

it('大招演出持续 sf 个模拟帧后结束', async () => {
  const { r, w, sf } = await superStart();
  for (let i = 0; i < sf; i++) { r.onStep(quietWorld(w)); r.render(w, null, 1); }
  expect(r.tone.exposure).toBe(1);
});

it('触发后第一次 render 看到的是满幅（峰值不再被同一帧吃掉）', async () => {
  const { r, w } = await counterHit(); // 本文件已有的反击命中构造
  r.render(w, null, 1);
  expect(r.tone.exposure).toBeCloseTo(1 + IMPACT.counter.screen, 5);
});
```

（`superStart` / `counterHit` / `quietWorld`（同一世界、没有新事件、不在大招第 1 帧）照本文件第一批留下的辅助写；若没有现成辅助，就在本文件顶部新建，用法与第一批 Task 3、4 的测试相同。`isGlowing` 是为测试新加的只读 getter：`get isGlowing(): boolean { return this.glowLeft > 0; }`。）

把第一批里"render N 帧后暗屏 / 闪白 / 镜头推近消失"的旧用例改成用 `onStep` 推进（`reset` 相关用例不改）。

Run: `pnpm vitest run packages/render`
Expected: 新用例 FAIL（暂停时演出照样消失；峰值低于满幅）。

- [ ] **Step 2: 实现**

`fighter-view.ts`：

```ts
  get isGlowing(): boolean { return this.glowLeft > 0; }
  tickFlash(): void {
    if (this.flashLeft > 0) { this.flashLeft--; this.applyFlash(); }
  }
  /** 大招高亮按模拟帧倒数：每次 step 调一次 */
  tickGlow(): void {
    if (this.glowLeft > 0) { this.glowLeft--; this.applyFlash(); }
  }
```

（`flash()` / `highlight()` 的注释把"渲染帧"改成："受击闪白：frames 个渲染帧"、"大招高亮：frames 个模拟帧"。）

`arena-renderer.ts` 的 `onStep` 开头加：

```ts
    // 已有的演出先推进一步，再处理本步的新事件：新触发的效果在下一次 render 时是满幅；暂停（不 step）时保持
    this.tone.tick();
    this.views.forEach(v => v.tickGlow());
    if (this.superCam) { this.superCam.left--; if (this.superCam.left <= 0) this.superCam = null; }
```

`render` 里删掉 `this.tone.tick();`；镜头一段改成：

```ts
    let goal = want;
    if (this.superCam) {
      const sx = pos[this.superCam.side]![0] / 1000;
      goal = { x: want.x + (sx - want.x) * 0.35, dist: want.dist * SUPER_ZOOM };
    }
```

- [ ] **Step 3: 运行，确认通过**

Run: `pnpm vitest run packages/render`，`pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 4: 提交**

```bash
git add packages/render/src/arena-renderer.ts packages/render/src/fighter-view.ts packages/render/test
git commit -m "fix(render): 大招演出与屏幕色调按模拟帧计时，暂停时保持、慢放时同步"
```

---

### Task 7: C1 动作过渡混合

**Files:**
- Modify: `packages/render/src/fighter-view.ts`
- Modify: `packages/render/src/arena-renderer.ts`（`reset` 里取消混合）
- Test: `packages/render/test/fighter-view.test.ts`、`packages/render/test/renderer.test.ts`

**Interfaces:**
- Consumes: Task 6 之后的 `fighter-view.ts`。
- Produces: `export const BLEND_FRAMES = 4`；`export const BLEND_INTO: ReadonlySet<string>`（`idle`、`walk_f`、`walk_b`、`crouch`）；`FighterView.cancelBlend(): void`；`FighterView.blending: boolean`（只读）。

- [ ] **Step 1: 写失败的测试**（`fighter-view.test.ts`）

```ts
import { BLEND_FRAMES, FighterView, loadFighterAsset, METAL_CAP } from '../src/fighter-view';

const armX = (v: FighterView) => v.worldPos('hand_R').x;

it('从招式收招切到 idle：前几步在两者之间，BLEND_FRAMES 步后等于 idle', async () => {
  const { scene, asset } = await setup();
  const v = new FighterView(scene, asset, 'p1_');
  v.show({ group: 'idle', frame: 0 });
  const idleX = armX(v);
  v.show({ group: 'move_5L', frame: 29 });
  const moveX = armX(v);
  v.show({ group: 'idle', frame: 1 });
  const x1 = armX(v);
  expect(Math.abs(x1 - idleX)).toBeGreaterThan(1e-3);
  expect((x1 - idleX) * (moveX - idleX)).toBeGreaterThan(0); // 在两者之间、偏向招式那一侧
  for (let k = 2; k <= BLEND_FRAMES + 1; k++) v.show({ group: 'idle', frame: k % 4 });
  v.show({ group: 'idle', frame: 0 });
  expect(armX(v)).toBeCloseTo(idleX, 4);
  expect(v.blending).toBe(false);
});

it('切进招式不混合（出招要干脆，判定对齐）', async () => {
  const { scene, asset } = await setup();
  const v = new FighterView(scene, asset, 'p1_');
  v.show({ group: 'move_5L', frame: 29 });
  const want = armX(v);
  v.show({ group: 'idle', frame: 0 });
  v.show({ group: 'move_5L', frame: 29 });
  expect(armX(v)).toBeCloseTo(want, 5);
});

it('同一帧重复显示（暂停）混合不推进；cancelBlend 立刻到位', async () => {
  const { scene, asset } = await setup();
  const v = new FighterView(scene, asset, 'p1_');
  v.show({ group: 'idle', frame: 0 });
  const idleX = armX(v);
  v.show({ group: 'move_5L', frame: 29 });
  v.show({ group: 'idle', frame: 1 });
  const x1 = armX(v);
  for (let i = 0; i < 20; i++) v.show({ group: 'idle', frame: 1 });
  expect(armX(v)).toBeCloseTo(x1, 6);
  v.cancelBlend();
  v.show({ group: 'idle', frame: 0 });
  expect(armX(v)).toBeCloseTo(idleX, 4);
});
```

（`setup()` 是本文件现有的辅助；`move_5L` 在 `setup` 里是 `upperArm_R` 从 90° 摆到 20°，第 29 帧与 idle 的手位明显不同。若 `hand_R` 位移在 idle 与 `move_5L` 第 29 帧之间太小，改用 `upperArm_R` 的世界旋转比较。）

`renderer.test.ts` 加一例：`reset()` 之后两边 `views[i].blending` 都是 `false`（先 render 一帧招式、一帧 idle 让它进入混合）。

Run: `pnpm vitest run packages/render`
Expected: FAIL（`BLEND_FRAMES` 未导出 / 切换后立刻等于 idle）。

- [ ] **Step 2: 实现**（`fighter-view.ts`）

```ts
/** 非攻击动作之间的过渡混合步数（按动画帧推进，暂停时不动） */
export const BLEND_FRAMES = 4;
/** 只往这些"平静"动作混合；进招式、受击、倒地仍然直接切 */
export const BLEND_INTO: ReadonlySet<string> = new Set(['idle', 'walk_f', 'walk_b', 'crouch']);

  private blend: { from: { pos: Vector3; rot: Quaternion | null }[]; left: number } | null = null;
  private lastKey = '';

  get blending(): boolean { return this.blend !== null; }
  cancelBlend(): void { this.blend = null; }
```

`show()` 改成：

```ts
  show(pick: AnimPick): void {
    const g = this.groups.get(pick.group);
    if (!g) return;
    const key = `${pick.group}:${pick.frame}`;
    const advanced = key !== this.lastKey;
    this.lastKey = key;
    if (g !== this.current) {
      // 切到平静动作时记下当前姿态，之后几步从它过渡过去
      this.blend = this.current && BLEND_INTO.has(pick.group)
        ? { from: this.rest.map(r => ({ pos: r.node.position.clone(), rot: r.node.rotationQuaternion?.clone() ?? null })), left: BLEND_FRAMES }
        : null;
      this.current?.stop();
      for (const r of this.rest) {
        r.node.position.copyFrom(r.pos);
        if (r.rot) r.node.rotationQuaternion = r.rot.clone();
        r.node.scaling.copyFrom(r.scale);
      }
      g.start(false, 1, g.from, g.to);
      g.pause();
      this.current = g;
    } else if (this.blend && advanced) {
      this.blend.left--;
      if (this.blend.left <= 0) this.blend = null;
    }
    g.goToFrame(g.from + pick.frame);
    if (this.blend) {
      const t = 1 - this.blend.left / (BLEND_FRAMES + 1);
      this.rest.forEach((r, i) => {
        const f = this.blend!.from[i]!;
        r.node.position = Vector3.Lerp(f.pos, r.node.position, t);
        if (f.rot && r.node.rotationQuaternion) r.node.rotationQuaternion = Quaternion.Slerp(f.rot, r.node.rotationQuaternion, t);
      });
    }
  }
```

（文件头的 Babylon 导入补 `Quaternion`、`Vector3`（已有则不重复）。混合系数：切换那一步 t = 1/5，之后每推进一步加 1/5，第 `BLEND_FRAMES` 步后结束、完全等于动画。）

`arena-renderer.ts` 的 `reset()` 里加 `this.views.forEach(v => v.cancelBlend());`。

- [ ] **Step 3: 运行，确认通过**

Run: `pnpm vitest run packages/render`，`pnpm typecheck`
Expected: 全部通过；"逐帧定位的骨骼位置等于烘焙器采样的位置"等现有用例照常通过（它们不经过平静动作切换，或切换后已过混合期——若有用例因混合失败，在该用例里先调 `cancelBlend()`，并在报告里列出）。

- [ ] **Step 4: 提交**

```bash
git add packages/render/src/fighter-view.ts packages/render/src/arena-renderer.ts packages/render/test
git commit -m "feat(render): 待机、走路、蹲之间和收招回待机做 4 步过渡混合；进招式仍直接切"
```

---

### Task 8: A7 刀光升级（两骨段宽幅、提前起画）

**Files:**
- Modify: `packages/spec/src/fx.ts`、`packages/spec/test/p1c.test.ts`
- Modify: `docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md`（§4.6 拖尾一句）
- Create: `packages/render/src/ribbon-trail.ts`
- Modify: `packages/render/src/fx.ts`、`packages/render/src/fx-view.ts`
- Test: `packages/render/test/fx.test.ts`、`packages/render/test/ribbon-trail.test.ts`（新）

**Interfaces:**
- Produces: `FxTrail` 加可选 `to?: string`（第二根骨骼：在 `bone` 与 `to` 之间画宽幅刀光）、`lead?: 0 | 1 | 2`（在生效段前 `lead` 帧提前出现）；`class RibbonTrail { constructor(name, scene, samples: number, color: Color3); push(a: Vector3, b: Vector3): void; readonly count: number; dispose(): void }`。

- [ ] **Step 1: spec 侧先写失败测试**（`p1c.test.ts` 加）

```ts
it('拖尾 to / lead 可选；to 也要是骨骼；lead 只能 0–2', () => {
  const ok = validateFx({ specVersion: '0.3', moves: { '5L': { trail: { bone: 'hand_R_tip', to: 'foreArm_R', lead: 2, color: '#88ccff', width: 80, length: 10 } } } }, moves, bones);
  expect(ok.ok).toBe(true);
  const bad = validateFx({ specVersion: '0.3', moves: { '5L': { trail: { bone: 'hand_R_tip', to: 'claw', color: '#88ccff', width: 80, length: 10 } } } }, moves, bones);
  expect(bad.errors.map(e => e.path)).toEqual(['fx.json#moves.5L.trail.to']);
  expect(validateFx({ specVersion: '0.3', moves: { '5L': { trail: { bone: 'hand_R_tip', lead: 3, color: '#88ccff', width: 80, length: 10 } } } }, moves).ok).toBe(false);
});
```

（`moves`、`bones` 用本文件已有的同名变量；`bones` 需包含 `hand_R_tip`、`foreArm_R`。）

Run: `pnpm vitest run packages/spec/test/p1c.test.ts` —— Expected: FAIL。

- [ ] **Step 2: spec 侧实现**

`fxTrailSchema` 加：

```ts
  /** 第二根骨骼：在 bone 与 to 之间画宽幅刀光（不写 = 沿 bone 的细拖尾） */
  to: z.string().min(1).optional(),
  /** 提前起画：生效段开始前 lead 帧就出现（0–2） */
  lead: int.min(0).max(2).optional(),
```

`validateFx` 里拖尾骨骼检查之后加：

```ts
    if (spec.trail?.to && !bones.has(spec.trail.to)) errors.push({ path: `fx.json#moves.${slot}.trail.to`, actual: spec.trail.to, allowed: '标准骨骼或挂点的名字' });
```

设计文档 §4.6"武器拖尾可以沿某个挂点生成。"改成："武器拖尾可以沿某个挂点生成；写了 `to`（第二根骨骼）就在两根骨骼之间画宽幅刀光；`lead`（0–2）让拖尾在生效段前几帧提前出现。"

Run: `pnpm vitest run packages/spec packages/agent-kit` —— Expected: 通过（`fx` 分节从设计文档抽取，内容随之更新）。

- [ ] **Step 3: 渲染侧先写失败测试**

`fx.test.ts` 加（沿用本文件构造"5H 处于某阶段"的世界的写法）：

```ts
it('lead：生效前 lead 帧就出拖尾，再早不出', () => {
  const FX2 = { ...FX, moves: { ...FX.moves, '5H': { ...FX.moves['5H'], trail: { ...FX.moves['5H']!.trail!, lead: 2 } } } };
  expect(fxCues(atMf('5H', startupOf('5H') - 1), [FX2, null]).trails).toEqual([{ side: 0, slot: '5H' }]);
  expect(fxCues(atMf('5H', startupOf('5H') - 2), [FX2, null]).trails).toEqual([]);
});
```

（`atMf(slot, mf)` 返回"P1 在该招式第 mf 帧"的世界，`startupOf` 取该招式前摇——用本文件已有的构造方式实现这两个小辅助。lead=2 时第 startup−1、startup 帧有拖尾。）

新建 `ribbon-trail.test.ts`：

```ts
import { describe, it, expect, afterEach } from 'vitest';
import { Color3, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { RibbonTrail } from '../src/ribbon-trail';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; });

describe('RibbonTrail', () => {
  it('每次 push 记一对点，最多 samples 对；最新的一对在最前', () => {
    engine = new NullEngine();
    const t = new RibbonTrail('t', new Scene(engine), 3, new Color3(1, 1, 1));
    for (let i = 0; i < 5; i++) t.push(new Vector3(i, 0, 0), new Vector3(i, 1, 0));
    expect(t.count).toBe(3);
    const pos = t.mesh.getVerticesData('position')!;
    expect([pos[0], pos[1], pos[3], pos[4]]).toEqual([4, 0, 4, 1]);
    expect(pos[6]).toBe(3);
  });
  it('dispose 后网格和材质都释放', () => {
    engine = new NullEngine();
    const t = new RibbonTrail('t', new Scene(engine), 4, new Color3(1, 0, 0));
    t.dispose();
    expect(t.mesh.isDisposed()).toBe(true);
  });
});
```

Run: `pnpm vitest run packages/render` —— Expected: FAIL。

- [ ] **Step 4: 渲染侧实现**

`render/src/fx.ts` 的 `fxCues` 里，拖尾那一行改成：

```ts
    const lead = spec.trail?.lead ?? 0;
    const m = moveOf(f);
    const early = ph === 'startup' && lead > 0 && !!m && f.mf > m.startup - lead;
    if ((ph === 'active' || early) && spec.trail) trails.push({ side, slot: f.move });
```

新建 `render/src/ribbon-trail.ts`：

```ts
import { Color3, Mesh, StandardMaterial, VertexData, type Scene, type Vector3 } from '@babylonjs/core';

/** 两点刀光：记最近 samples 对 (a, b) 世界坐标，连成一条带子，越旧越透明 */
export class RibbonTrail {
  readonly mesh: Mesh;
  private readonly pts: [Vector3, Vector3][] = [];

  constructor(name: string, scene: Scene, private readonly samples: number, color: Color3) {
    this.mesh = new Mesh(name, scene);
    const n = Math.max(2, samples);
    const vd = new VertexData();
    vd.positions = new Array(n * 2 * 3).fill(0);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) { const a = 2 * i; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    vd.indices = idx;
    const cols: number[] = [];
    for (let i = 0; i < n; i++) { const al = 0.85 * (1 - i / (n - 1)); cols.push(color.r, color.g, color.b, al, color.r, color.g, color.b, al); }
    vd.colors = cols;
    vd.applyToMesh(this.mesh, true);
    this.mesh.hasVertexAlpha = true;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    const mat = new StandardMaterial(`${name}_mat`, scene);
    mat.disableLighting = true;
    mat.emissiveColor = color;
    mat.backFaceCulling = false;
    this.mesh.material = mat;
  }

  get count(): number { return this.pts.length; }

  push(a: Vector3, b: Vector3): void {
    this.pts.unshift([a.clone(), b.clone()]);
    if (this.pts.length > this.samples) this.pts.pop();
    const pos = this.mesh.getVerticesData('position')!;
    const n = pos.length / 6;
    for (let i = 0; i < n; i++) {
      const [p, q] = this.pts[Math.min(i, this.pts.length - 1)]!;
      pos[6 * i] = p.x; pos[6 * i + 1] = p.y; pos[6 * i + 2] = p.z;
      pos[6 * i + 3] = q.x; pos[6 * i + 4] = q.y; pos[6 * i + 5] = q.z;
    }
    this.mesh.updateVerticesData('position', pos);
  }

  dispose(): void { this.mesh.material?.dispose(); this.mesh.dispose(); }
}
```

`fx-view.ts`：`trails` 的值类型改成 `{ gen: TransformNode | null; mesh: TrailMesh | null; ribbon: RibbonTrail | null; lastFrame: number }`；dispose 处都改成可选释放（`t.mesh?.dispose(); t.gen?.dispose(); t.ribbon?.dispose();`）。创建时：

```ts
      if (spec.to) {
        if (!this.views[t.side].node(spec.to)) continue;
        this.trails.set(key, { gen: null, mesh: null, ribbon: new RibbonTrail(`ribbon_${key}`, this.scene, spec.length, rgb(spec.color)), lastFrame: -1 });
        continue;
      }
```

（原 `TrailMesh` 分支照旧，记 `ribbon: null, lastFrame: -1`。注意 `!this.tex` 的提前返回只对旧 `TrailMesh` 分支生效，刀光不需要贴图。）

`update(w)` 末尾加：按模拟帧推进刀光（暂停时不增长）

```ts
    for (const [key, t] of this.trails) {
      if (!t.ribbon || t.lastFrame === w.frame) continue;
      t.lastFrame = w.frame;
      const side = Number(key.split(':')[0]) as Side;
      const slot = key.slice(key.indexOf(':') + 1) as Slot;
      const spec = this.fx[side]!.moves[slot]!.trail!;
      t.ribbon.push(this.views[side].worldPos(spec.bone), this.views[side].worldPos(spec.to!));
    }
```

（`Side`、`Slot` 的类型导入照本文件已有写法补；`render/src/index.ts` 加 `export * from './ribbon-trail';`。）

`ArenaRenderer.reset()` 里若有 `fxView`，加一行让它清掉所有拖尾：在 `FxView` 里加 `clearTrails(): void`（遍历释放并清空 `this.trails`），`reset` 调 `this.fxView?.clearTrails()`；`renderer.test.ts` 加一例断言 reset 后场景里没有名字以 `ribbon_` 开头的网格。

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm vitest run packages/render packages/spec packages/agent-kit`，`pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 6: 提交**

```bash
git add packages/spec packages/render docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md
git commit -m "feat(fx): 拖尾可写 to 画两骨段宽幅刀光、lead 提前起画（可选字段，旧 fx.json 不变）"
```

---

### Task 9: A6 程序化音效

**Files:**
- Create: `packages/render/src/sound.ts`
- Modify: `packages/render/src/index.ts`、`packages/render/src/arena-renderer.ts`（构造参数 `sound`，`onStep` 调用）
- Test: `packages/render/test/sound.test.ts`（新）、`packages/render/test/renderer.test.ts`
- Create: `apps/arena/src/audio.ts`
- Modify: `apps/arena/src/play.ts`、`apps/arena/src/replay-ui.ts`、`apps/arena/index.html`

**Interfaces:**
- Consumes: `impactTier`、`superStartOf`（`presentation.ts`）、`moveOf`（`@arena/sim`）。
- Produces: `type SoundCue = 'whoosh' | 'hit_light' | 'hit_heavy' | 'hit_counter' | 'hit_super' | 'block' | 'throw' | 'tech' | 'super' | 'ko'`；`soundCues(w: World): SoundCue[]`；`class SoundFx { constructor(play: (cue: SoundCue) => void); muted: boolean; onStep(w: World): void }`；`webAudioPlayer(): (cue: SoundCue) => void`；`ArenaRenderer` 构造参数 `opts.sound?: SoundFx`；app 侧 `sharedSound(): SoundFx`。

- [ ] **Step 1: 写失败的测试** `packages/render/test/sound.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { SoundFx, soundCues, webAudioPlayer, type SoundCue } from '../src/sound';

// 用本包测试里已有的世界构造（renderer.test.ts / presentation.test.ts 里造 hit、block、大招第 1 帧的写法）
import { worldWithEvents, superStartWorld, activeStartWorld } from './helpers';

describe('soundCues', () => {
  it('命中按分档、防御、投、拆投、KO', () => {
    const w = worldWithEvents([
      { type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: false, combo: 1 },
      { type: 'hit', attacker: 0, slot: '5H', damage: 90, counter: false, combo: 1 },
      { type: 'hit', attacker: 1, slot: '5L', damage: 30, counter: true, combo: 1 },
      { type: 'block', attacker: 1, slot: '5L', chip: 0 },
      { type: 'hit', attacker: 0, slot: 'throw', damage: 100, counter: false, combo: 1 },
      { type: 'throw_tech' },
      { type: 'round_end', winner: 0, reason: 'ko' },
      { type: 'round_end', winner: 0, reason: 'time' },
    ]);
    expect(soundCues(w)).toEqual(['hit_light', 'hit_heavy', 'hit_counter', 'block', 'throw', 'tech', 'ko']);
  });
  it('大招第 1 帧出 super；打击技第一个生效帧出 whoosh，飞行道具不出', () => {
    expect(soundCues(superStartWorld())).toContain('super');
    expect(soundCues(activeStartWorld('5L'))).toContain('whoosh');
    expect(soundCues(activeStartWorld('5SP'))).not.toContain('whoosh');
  });
});

describe('SoundFx', () => {
  it('每步按事件出声，静音时不出，单步最多 3 个', () => {
    const heard: SoundCue[] = [];
    const s = new SoundFx(c => heard.push(c));
    const w = worldWithEvents(Array.from({ length: 6 }, () => ({ type: 'block', attacker: 0, slot: '5L', chip: 0 }) as const));
    s.onStep(w);
    expect(heard.length).toBe(3);
    s.muted = true;
    s.onStep(w);
    expect(heard.length).toBe(3);
  });
  it('没有 AudioContext 的环境（Node）webAudioPlayer 不抛错', () => {
    expect(() => webAudioPlayer()('hit_light')).not.toThrow();
  });
});
```

（`./helpers` 里的三个构造函数：若 `packages/render/test` 已有同类辅助就复用并在这里导入；没有就新建 `packages/render/test/helpers.ts`，用 `@arena/spec/testing` 的测试包和 `@arena/sim` 的 `newWorld` / 直接改 `w.events`、`w.fighters[0]` 的 `mode/move/mf` 构造——与 `presentation.test.ts` 里 `superStartOf` 的测试同样写法。`activeStartWorld(slot)` 让 P1 处于该招式 `mf = startup + 1`、`hitstop = 0`。测试包若没有 `5SP` 飞行道具招式，就用测试包里 `block: 'projectile'` 的那个槽位。）

`renderer.test.ts` 加一例：构造 `new ArenaRenderer(scene, assets, { sound })`，`onStep` 一个带 `block` 事件的世界后 `sound` 收到 `block`；`render` 100 次不再收到新声音。

Run: `pnpm vitest run packages/render` —— Expected: FAIL（`Cannot find module '../src/sound'`）。

- [ ] **Step 2: 实现 `packages/render/src/sound.ts`**

```ts
import { moveOf, type World } from '@arena/sim';
import { impactTier, superStartOf } from './presentation';

export type SoundCue = 'whoosh' | 'hit_light' | 'hit_heavy' | 'hit_counter' | 'hit_super' | 'block' | 'throw' | 'tech' | 'super' | 'ko';

/** 本步该出哪些声音（只读模拟状态） */
export function soundCues(w: World): SoundCue[] {
  const out: SoundCue[] = [];
  for (const e of w.events) {
    if (e.type === 'hit') out.push(e.slot === 'throw' ? 'throw' : (`hit_${impactTier(e)}` as SoundCue));
    else if (e.type === 'block') out.push('block');
    else if (e.type === 'throw_tech') out.push('tech');
    else if (e.type === 'round_end' && e.reason === 'ko') out.push('ko');
  }
  for (const side of [0, 1] as const) {
    if (superStartOf(w, side)) out.push('super');
    const f = w.fighters[side];
    const m = f.mode === 'attack' ? moveOf(f) : null;
    if (m && w.hitstop === 0 && f.mf === m.startup + 1 && m.block !== 'projectile' && m.block !== 'teleport') out.push('whoosh');
  }
  return out;
}

/** 每步最多同时出几个声音（快放回放时不至于糊成一片） */
export const MAX_PER_STEP = 3;

export class SoundFx {
  muted = false;
  constructor(private readonly play: (cue: SoundCue) => void) {}
  /** 每次 step 后调用；拖进度（只 reset、不 step）不会出声 */
  onStep(w: World): void {
    if (this.muted) return;
    for (const c of soundCues(w).slice(0, MAX_PER_STEP)) this.play(c);
  }
}

interface Layer { kind: 'noise' | 'sine' | 'square' | 'triangle'; f0: number; f1: number; dur: number; gain: number; filter?: BiquadFilterType; fq?: number }
const RECIPES: Record<SoundCue, Layer[]> = {
  whoosh: [{ kind: 'noise', f0: 700, f1: 2600, dur: 0.13, gain: 0.14, filter: 'bandpass', fq: 1.2 }],
  hit_light: [{ kind: 'noise', f0: 3000, f1: 1500, dur: 0.06, gain: 0.32, filter: 'lowpass' }, { kind: 'sine', f0: 190, f1: 90, dur: 0.07, gain: 0.25 }],
  hit_heavy: [{ kind: 'noise', f0: 1800, f1: 600, dur: 0.13, gain: 0.45, filter: 'lowpass' }, { kind: 'sine', f0: 130, f1: 48, dur: 0.16, gain: 0.45 }],
  hit_counter: [{ kind: 'noise', f0: 1800, f1: 600, dur: 0.13, gain: 0.45, filter: 'lowpass' }, { kind: 'sine', f0: 130, f1: 48, dur: 0.16, gain: 0.4 }, { kind: 'triangle', f0: 900, f1: 1400, dur: 0.09, gain: 0.14 }],
  hit_super: [{ kind: 'noise', f0: 1500, f1: 300, dur: 0.25, gain: 0.5, filter: 'lowpass' }, { kind: 'sine', f0: 70, f1: 32, dur: 0.38, gain: 0.55 }],
  block: [{ kind: 'square', f0: 1250, f1: 900, dur: 0.05, gain: 0.1 }, { kind: 'noise', f0: 3500, f1: 3500, dur: 0.04, gain: 0.14, filter: 'highpass' }],
  throw: [{ kind: 'sine', f0: 210, f1: 75, dur: 0.2, gain: 0.35 }, { kind: 'noise', f0: 900, f1: 400, dur: 0.22, gain: 0.3, filter: 'lowpass' }],
  tech: [{ kind: 'triangle', f0: 1500, f1: 1750, dur: 0.08, gain: 0.15 }],
  super: [{ kind: 'sine', f0: 220, f1: 880, dur: 0.42, gain: 0.18 }, { kind: 'noise', f0: 400, f1: 2400, dur: 0.42, gain: 0.08, filter: 'bandpass', fq: 0.8 }],
  ko: [{ kind: 'sine', f0: 300, f1: 55, dur: 0.75, gain: 0.4 }, { kind: 'noise', f0: 700, f1: 200, dur: 0.5, gain: 0.32, filter: 'lowpass' }],
};

/** Web Audio 实时合成；环境里没有 AudioContext 时返回空操作。第一次出声时才创建上下文（浏览器要求有过用户操作） */
export function webAudioPlayer(): (cue: SoundCue) => void {
  const Ctx = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Ctx) return () => {};
  let ctx: AudioContext | null = null;
  let noise: AudioBuffer | null = null;
  return cue => {
    ctx ??= new Ctx();
    if (ctx.state === 'suspended') void ctx.resume();
    if (!noise) {
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.8), ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime;
    for (const l of RECIPES[cue]) {
      const g = ctx.createGain();
      g.gain.setValueAtTime(l.gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + l.dur);
      let src: AudioScheduledSourceNode;
      if (l.kind === 'noise') {
        const b = ctx.createBufferSource();
        b.buffer = noise;
        const f = ctx.createBiquadFilter();
        f.type = l.filter ?? 'lowpass';
        f.frequency.setValueAtTime(l.f0, t);
        f.frequency.exponentialRampToValueAtTime(l.f1, t + l.dur);
        if (l.fq) f.Q.value = l.fq;
        b.connect(f).connect(g);
        src = b;
      } else {
        const o = ctx.createOscillator();
        o.type = l.kind;
        o.frequency.setValueAtTime(l.f0, t);
        o.frequency.exponentialRampToValueAtTime(l.f1, t + l.dur);
        o.connect(g);
        src = o;
      }
      g.connect(ctx.destination);
      src.start(t);
      src.stop(t + l.dur + 0.02);
    }
  };
}
```

（`Math.random` 只用于生成噪声样本，属于画面 / 声音层，不进模拟、不影响回放。）

`index.ts` 加 `export * from './sound';`。

`arena-renderer.ts`：构造参数类型加 `sound?: SoundFx`，存为 `private readonly sound: SoundFx | null`；`onStep` 末尾（`this.fxView?.onStep(w);` 之后）加 `this.sound?.onStep(w);`。

- [ ] **Step 3: 接到页面**

新建 `apps/arena/src/audio.ts`：

```ts
import { SoundFx, webAudioPlayer } from '@arena/render';

const KEY = 'arena.muted';
let shared: SoundFx | null = null;

/** 整个页面共用一个音效器；F7 切换静音，记在 localStorage */
export function sharedSound(): SoundFx {
  if (shared) return shared;
  const s = new SoundFx(webAudioPlayer());
  s.muted = localStorage.getItem(KEY) === '1';
  window.addEventListener('keydown', e => {
    if (e.code !== 'F7') return;
    e.preventDefault();
    s.muted = !s.muted;
    localStorage.setItem(KEY, s.muted ? '1' : '0');
  });
  shared = s;
  return s;
}
```

`play.ts` 第 66 行与 `replay-ui.ts` 第 70 行构造 `ArenaRenderer` 时加 `sound: sharedSound()`（并 `import { sharedSound } from './audio';`）。预览模式、盲评页不接。
`index.html` 的 `#help` 末尾"Esc 菜单"前加"F7 静音 · "。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run packages/render apps/arena`，`pnpm typecheck`，`pnpm --filter @arena/app build`
Expected: 全部通过，前端能构建。

- [ ] **Step 5: 提交**

```bash
git add packages/render apps/arena
git commit -m "feat(render): Web Audio 合成的打击音效（挥空 / 轻重反击大招 / 防御 / 投 / 拆投 / KO），F7 静音"
```

---

## 收尾（所有任务之后）

- 主控统一做浏览器检查（`pnpm arena:prepare` 后在空闲端口起前端，见第一批的做法）：ember-monk 对纸鹤，看锁地的支撑脚、收招回待机的过渡、刀光（临时给 ember-monk 的 fx.json 加 `to` 试看，不提交）、音效（静音开关）、大招演出在暂停和慢放下的表现；回放校验一致、控制台无错误。
- 整分支终审（最强模型），再按需一轮修复。
- 合并前问用户。
