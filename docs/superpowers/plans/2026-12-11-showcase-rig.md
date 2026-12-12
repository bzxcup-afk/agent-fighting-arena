# Showcase 高精角色（A-Pose、装饰骨、PMX 导入）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让外部高精 MMD 模型（首个样本 `Claude.pmx`）作为定制角色进入竞技场：用项目自己的骨架做动作、参与实机对战，头发和裙摆有确定性的惯性摆动。

**Architecture:** 在 `manifest.json` 加两个可选字段 `visualProfile`（`standard` / `showcase`）和 `restPose`（`arms-down` / `a-pose`）。缺省值让旧作品逐字节不变。A-Pose 只改静止骨位（手臂绕肩外展 40°，整数运算，TS 与 Python 两份实现用同一份黄金样本对齐）。`pose.py` 先把手臂转回垂手再套原有旋转语义，所以同一组姿势键在两种骨架上得到同样的世界位置。`showcase` 档放宽面数、贴图限额，并允许 `decor_*` 装饰骨蒙皮（不参与判定）。PMX 用纯 Python 解析，按骨骼映射表线性重绑定到 arena 骨架，长骨链抽稀成装饰骨。导出前用弹簧模型把装饰骨的摆动离线烘焙进每个动作。

**Tech Stack:** TypeScript + zod + vitest（`packages/spec`、`packages/bake`、`packages/agent-kit`），Blender 4.5.10 Python（`packages/blender-kit/arena_kit`，在 Docker 镜像 `arena-build:4.5.10` 里跑），glTF-Transform。

**Spec:** [docs/specs/2026-12-11-showcase-rig-and-decor-bones-design.md](../../specs/2026-12-11-showcase-rig-and-decor-bones-design.md)（§8 是已确认的决定与实施调整，执行前先读）

## Global Constraints

- 旧作品零影响：`manifest.json` 不写新字段时，骨架、校验、`fighter.glb`、`frames.json` 与改动前逐字节一致；`blender-kit/tests/body-fixture.json` 原有 3 个用例的数据不能变。
- `restPose` 取值 `arms-down`（缺省）/ `a-pose`；`visualProfile` 取值 `standard`（缺省）/ `showcase`；`restPose: "a-pose"` 要求 `visualProfile: "showcase"`。
- A-Pose：手臂链（`upperArm|foreArm|hand|weapon` 的 `_L/_R` 及 `_tip`）绕同侧 `upperArm` 头部、在 Y-Z 平面外展 40°，`sin = 643`、`cos = 766`（千分整数），每个分量单独向零截断（TS 用 `Math.trunc`，Python 用 `tdiv`）；先做 A-Pose 旋转，再走原有的手臂缩放、腿长、身高流程。双腿不动。
- 视觉档位限额：`standard` 为 20,000 面 / 4 张贴图 / 2048² / 0 根装饰骨；`showcase` 为 120,000 面 / 24 张贴图 / 4096² / 96 根装饰骨。`export.py`、`decor.py` 和 `visual.ts` 的数值由 `visual-limits-sync.test.ts` 锁定一致。
- 装饰骨命名 `decor_<链名>_<序号>`，链名匹配 `^[a-z0-9]+(?:_[a-z0-9]+)*$`；第一节必须挂在标准变形骨下；装饰骨永不进入 `attackParts`、`projectile.from`（`moves.ts` 的 `BONES` 只含 `SKELETON` 骨，保持不变）；装饰骨不能有缩放、平移动画。
- `showcase` 只给定制角色：正式报名（`packages/agent-kit/src/submit.ts`）拒收；外部模型许可证不允许商用，`showcase` 角色不进 CrazyGames 版，不随开源发布；`res/` 和 `custom/<id>/` 都不进 git。
- 构建镜像断网、要求逐字节可复现：不引入 `mmd_tools` 等第三方插件；装饰骨烘焙只用确定性的纯 Python 浮点运算。
- 所有面向用户的报错文案用中文，沿用现有 `ValidationError` / `ValueError` 写法。
- 改了 `packages/` 下的代码后，正式构建前必须 `pnpm docker:image` 重建镜像（见 [跑付费战役前的检查](../../project-memory/campaign-runs.md)）。
- 本机没有 Blender。下文的 **`KIT_TEST <模式>`** 指在 Git Bash 里运行（`<模式>` 是 `tests/test_<模式>.py` 的 `<模式>`，省略则跑全部）：

```bash
MSYS_NO_PATHCONV=1 docker run --rm --network none \
  -v "$(pwd -W)/packages/blender-kit:/arena/packages/blender-kit" \
  -v "$(pwd -W)/res/Claude_by_SheepyLord_3f4a3bf51cdb7833822d2c6e73f8fd1e/Claude:/sample:ro" \
  -e ARENA_PMX_SAMPLE=/sample/Claude.pmx \
  arena-build:4.5.10 /opt/blender/blender -b --factory-startup --python-exit-code 1 \
  --python /arena/packages/blender-kit/tests/run.py -- <模式>
```

  `res/` 是未跟踪目录，只在主检出 `E:/fightinggame` 里有。在 worktree 里执行时，第二个 `-v` 改成主检出的绝对路径；挂不上样本时，带 `ARENA_PMX_SAMPLE` 的用例会 skip，但 Task 6、7 的验收要求它们实际运行过一次。

## Review Focus

1. PMX 是 Windows 上做的：贴图路径用 `\`、大小写和磁盘上的文件不一致，在 Linux 容器里要能找到文件（Task 8 测试 `Textures\\SKIN.PNG` 找到 `textures/skin.png`）。
2. PMX 里有退化三角形（三个索引有重复）时，不能让 Blender 报错，也不能让后面面的材质错位（Task 8 测试）。
3. 其他 MMD 骨架缺 `上半身2`、`中指１`、`つま先` 时要回退而不是崩溃，`AI娘` 系列会用到（Task 7 测试）。
4. 装饰骨链里有位置重合的骨头时，不能生成长度为 0 的装饰骨（Task 7 测试合并；Task 5 测试 `add_decor_chain` 拒收）。
5. 循环动作（`idle`、`walk_f`、`walk_b`）烘焙后首尾帧的装饰骨姿态要接得上，否则头发每个循环跳一下（Task 9 测试）。

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `packages/spec/src/manifest.ts` | 新字段、互斥约束、`rigOf()` |
| `packages/agent-kit/src/submit.ts` | 正式报名拒收 `showcase` |
| `packages/bake/src/body-skeleton.ts`、`packages/blender-kit/arena_kit/body.py` | A-Pose 静止骨位（两份实现，黄金样本对齐） |
| `packages/bake/scripts/body-fixture.ts`（新） | 由 TS 生成黄金样本 |
| `packages/blender-kit/arena_kit/skeleton.py`、`state.py`、`run_build.py` | `new_fighter(rest_pose, profile)`、`rig_from_dir` |
| `packages/blender-kit/arena_kit/pose.py` | A-Pose 补偿旋转 |
| `packages/bake/src/visual.ts`、`build.ts` | 档位限额、A-Pose 静止校验、装饰骨蒙皮放行 |
| `packages/blender-kit/arena_kit/decor.py`（新） | 装饰骨链 API、弹簧烘焙 |
| `packages/blender-kit/arena_kit/export.py` | 档位限额、导出前自动烘焙 |
| `packages/blender-kit/arena_kit/pmx.py`（新） | PMX 解析（纯 Python） |
| `packages/blender-kit/arena_kit/pmx_fit.py`（新） | 骨骼映射、装饰链抽稀、重绑定（纯 Python） |
| `packages/blender-kit/arena_kit/pmx_import.py`（新） | 建网格、材质、贴图、顶点组（bpy） |
| `packages/blender-kit/tests/pmx_fixture.py`（新） | 合成人形 PMX 与写出器（测试用） |
| `scripts/showcase-build.ts`（新） | 用容器构建一个角色目录 |
| `custom/claude-showcase/`（新，不进 git） | Claude 角色目录 |

---

### Task 1: manifest 新字段与正式报名拒收

**Files:**
- Modify: `packages/spec/src/manifest.ts`
- Modify: `packages/agent-kit/src/submit.ts:62-69`
- Test: `packages/spec/test/manifest-rig.test.ts`（新）
- Test: `packages/agent-kit/test/submit.test.ts`

**Interfaces:**
- Produces: `VISUAL_PROFILES`、`REST_POSES`、`type VisualProfile = 'standard' | 'showcase'`、`type RestPose = 'arms-down' | 'a-pose'`、`interface RigOptions { visualProfile: VisualProfile; restPose: RestPose }`、`rigOf(m: Manifest | null): RigOptions`，均从 `@arena/spec` 导出（`index.ts` 已 `export * from './manifest'`）。

- [ ] **Step 1: 写失败的测试**

`packages/spec/test/manifest-rig.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { rigOf, validateManifest } from '../src/manifest';

const base = { specVersion: '0.3', name: 'x' };

describe('manifest 的视觉档位与静止姿态', () => {
  it('缺省为 standard + arms-down', () => {
    const r = validateManifest(base);
    expect(r.ok).toBe(true);
    expect(rigOf(r.manifest)).toEqual({ visualProfile: 'standard', restPose: 'arms-down' });
    expect(rigOf(null)).toEqual({ visualProfile: 'standard', restPose: 'arms-down' });
  });
  it('showcase + a-pose 合法', () => {
    const r = validateManifest({ ...base, visualProfile: 'showcase', restPose: 'a-pose' });
    expect(r.ok).toBe(true);
    expect(rigOf(r.manifest)).toEqual({ visualProfile: 'showcase', restPose: 'a-pose' });
  });
  it('a-pose 必须配 showcase', () => {
    const r = validateManifest({ ...base, restPose: 'a-pose' });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('manifest.json#restPose');
  });
  it('未知取值报错', () => {
    expect(validateManifest({ ...base, visualProfile: 'ultra' }).ok).toBe(false);
    expect(validateManifest({ ...base, restPose: 't-pose' }).ok).toBe(false);
  });
});
```

在 `packages/agent-kit/test/submit.test.ts` 的 `describe('arena_submit')` 里追加：

```ts
  it('showcase 视觉档位不能正式报名', async () => {
    const { ws, fightersRoot } = tmpWs();
    const d = writeBuilt(ws.fighterDir('aa'));
    writeFileSync(join(d, 'manifest.json'), JSON.stringify({ specVersion: '0.3', name: '甲', visualProfile: 'showcase' }));
    await expect(submit(ws, 'aa', { fightersRoot, builder: fakeBuilder })).rejects.toThrow(/showcase/);
    expect(ws.state().submitted).toBeUndefined();
  }, 120_000);
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run packages/spec/test/manifest-rig.test.ts packages/agent-kit/test/submit.test.ts`
Expected: FAIL（`rigOf` 未导出；showcase 用例没有抛错）。若 `ws.state().submitted` 在其他失败用例里是 `null` 而不是 `undefined`，按现有“重建失败：build_failed，不标记已报名”用例的断言写法改成一致。

- [ ] **Step 3: 实现**

`packages/spec/src/manifest.ts`，在 `MAX_KNOBS` 下面加常量，`manifestSchema` 加两个字段并加 `superRefine`：

```ts
export const VISUAL_PROFILES = ['standard', 'showcase'] as const;
export const REST_POSES = ['arms-down', 'a-pose'] as const;
export type VisualProfile = (typeof VISUAL_PROFILES)[number];
export type RestPose = (typeof REST_POSES)[number];
```

```ts
export const manifestSchema = z.object({
  body: bodyInputSchema.optional(),
  specVersion: z.literal('0.3'),
  name: z.string().min(1).max(40),
  author: z.object({ model: z.string().max(80), host: z.string().max(80) }).strict().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  strategy: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,31}$/), knobSchema)
    .refine(r => Object.keys(r).length <= MAX_KNOBS, { message: `策略旋钮最多 ${MAX_KNOBS} 个` })
    .optional(),
  /** 视觉档位：showcase 放宽面数、贴图并允许装饰骨，只给定制角色用 */
  visualProfile: z.enum(VISUAL_PROFILES).optional(),
  /** 静止姿态：a-pose = 双臂外展 40°，只改蒙皮静止骨位，不改任何判定 */
  restPose: z.enum(REST_POSES).optional(),
}).strict().superRefine((m, ctx) => {
  if (m.restPose === 'a-pose' && m.visualProfile !== 'showcase') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['restPose'], message: 'restPose 为 a-pose 时 visualProfile 必须是 showcase（A-Pose 只给定制的高精角色用）' });
  }
});
```

文件末尾加：

```ts
export interface RigOptions { visualProfile: VisualProfile; restPose: RestPose }
export const rigOf = (m: Manifest | null): RigOptions => ({
  visualProfile: m?.visualProfile ?? 'standard',
  restPose: m?.restPose ?? 'arms-down',
});
```

`packages/agent-kit/src/submit.ts`：顶部 import 加 `rigOf`（与 `validateManifest` 同一行），在 `doSubmit` 里 `for (const need of ['build.py', 'moves.json'])` 那行之后插入：

```ts
  if (files.includes('manifest.json')) {
    let raw: unknown = null;
    try { raw = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')); } catch { /* 坏 JSON 交给构建报错 */ }
    const m = raw === null ? null : validateManifest(raw);
    if (m?.ok && rigOf(m.manifest).visualProfile !== 'standard') {
      throw new KitError('bad_input', 'showcase 视觉档位只给定制角色用：正式报名要删掉 manifest.json 里的 visualProfile 和 restPose');
    }
  }
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm vitest run packages/spec packages/agent-kit/test/submit.test.ts && pnpm typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/spec/src/manifest.ts packages/spec/test/manifest-rig.test.ts packages/agent-kit/src/submit.ts packages/agent-kit/test/submit.test.ts
git commit -m "feat(spec): manifest 加 visualProfile / restPose，正式报名拒收 showcase"
```

---

### Task 2: A-Pose 静止骨位（TS + Python，黄金样本对齐）

**Files:**
- Modify: `packages/bake/src/body-skeleton.ts`
- Modify: `packages/blender-kit/arena_kit/body.py`
- Modify: `packages/blender-kit/arena_kit/state.py`、`skeleton.py`、`__init__.py`
- Modify: `packages/blender-kit/run_build.py:24`
- Modify: `packages/blender-kit/tests/run.py`
- Create: `packages/bake/scripts/body-fixture.ts`
- Modify: `packages/blender-kit/tests/body-fixture.json`（由脚本生成）
- Test: `packages/bake/test/body-skeleton.test.ts`、`packages/blender-kit/tests/test_body.py`

**Interfaces:**
- Consumes: `RestPose`（Task 1）。
- Produces:
  - TS `scaleSkeleton(body: Body, restPose: RestPose = 'arms-down'): ScaledBone[]`，`A_POSE = { sin: 643, cos: 766 }`。
  - Python `scale_skeleton(body, rest_pose='arms-down')`、`REST_POSES = ('arms-down', 'a-pose')`、`PROFILES = ('standard', 'showcase')`、`rig_from_dir(fighter_dir) -> {'rest_pose': str, 'profile': str}`、`new_fighter(body=None, rest_pose='arms-down', profile='standard')`；`STATE['rest_pose']`、`STATE['profile']`；骨架数据块自定义属性 `arm['arena_rest_pose']`。

- [ ] **Step 1: 写失败的测试**

`packages/bake/test/body-skeleton.test.ts` 的 `describe` 里追加（数值见 Global Constraints 的公式：手 `(0,0,−560)` 外展后 `y=+360, z=−428`）：

```ts
  it('A-Pose：手臂绕肩外展 40°（千分整数、逐分量截断），肩与腿不动', () => {
    const bs = scaleSkeleton(STANDARD_BODY, 'a-pose');
    expect(bone(bs, 'upperArm_L').head).toEqual([0, 180, 1420]);
    expect(bone(bs, 'hand_L').head).toEqual([0, 540, 992]);
    expect(bone(bs, 'hand_R').head).toEqual([0, -540, 992]);
    expect(bone(bs, 'weapon_L_tip').head).toEqual([150, 578, 946]);
    expect(bone(bs, 'thigh_L')).toEqual(bone(scaleSkeleton(STANDARD_BODY), 'thigh_L'));
  });
  it('黄金样本：TS 输出与 body-fixture.json 一致（含 A-Pose 用例）', () => {
    const cases = JSON.parse(readFileSync(FIXTURE, 'utf8')).cases as { body: Parameters<typeof scaleSkeleton>[0]; restPose?: 'arms-down' | 'a-pose'; bones: unknown }[];
    expect(cases.filter(c => c.restPose === 'a-pose')).toHaveLength(2);
    for (const c of cases) expect(scaleSkeleton(c.body, c.restPose ?? 'arms-down')).toEqual(c.bones);
  });
```

`packages/blender-kit/tests/test_body.py`：把 `test_matches_golden_fixture` 改为

```python
    def test_matches_golden_fixture(self):
        with open(os.path.join(HERE, 'body-fixture.json'), encoding='utf-8') as fh:
            cases = json.load(fh)['cases']
        self.assertEqual(len(cases), 5)
        for c in cases:
            self.assertEqual(scale_skeleton(c['body'], c.get('restPose', 'arms-down')), c['bones'])
```

并追加：

```python
    def test_rig_from_dir(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(kit.rig_from_dir(d), {'rest_pose': 'arms-down', 'profile': 'standard'})
            with open(os.path.join(d, 'manifest.json'), 'w', encoding='utf-8', newline='') as fh:
                json.dump({'specVersion': '0.3', 'name': 'x', 'visualProfile': 'showcase', 'restPose': 'a-pose'}, fh)
            self.assertEqual(kit.rig_from_dir(d), {'rest_pose': 'a-pose', 'profile': 'showcase'})

    def test_new_fighter_a_pose(self):
        kit.reset()
        obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
        self.assertEqual(obj.data['arena_rest_pose'], 'a-pose')
        self.assertEqual(kit.STATE['profile'], 'showcase')
        h = obj.data.bones['hand_L'].head_local
        self.assertAlmostEqual(h.y, 0.540, places=5)
        self.assertAlmostEqual(h.z, 0.992, places=5)

    def test_a_pose_needs_showcase(self):
        kit.reset()
        with self.assertRaises(ValueError):
            kit.new_fighter(None, rest_pose='a-pose')
```

`packages/blender-kit/tests/run.py` 支持只跑一个文件：

```python
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
pattern = 'test_%s.py' % argv[0] if argv else 'test_*.py'
suite = unittest.defaultTestLoader.discover(HERE, pattern=pattern)
```

（替换原来的 `suite = ...discover(HERE, pattern='test_*.py')` 一行。）

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run packages/bake/test/body-skeleton.test.ts`
Expected: FAIL（`scaleSkeleton` 不收第二个参数，坐标不对；样本里没有 A-Pose 用例）

- [ ] **Step 3: 实现 TS**

`packages/bake/src/body-skeleton.ts`：

```ts
import type { Body, RestPose } from '@arena/spec';
```

在 `FOOT` 常量下加：

```ts
/** A-Pose：手臂链绕同侧肩点在 Y-Z 平面外展 40°（sin/cos 千分整数）。Python 版 arena_kit/body.py 必须逐项一致 */
export const A_POSE = { sin: 643, cos: 766 } as const;
const A_CHAIN = /^(upperArm|foreArm|hand|weapon)_[LR](_tip)?$/;
```

函数签名改为 `export function scaleSkeleton(body: Body, restPose: RestPose = 'arms-down'): ScaledBone[]`，在 `const side = ...` 之后、`const shoulder = ...` 之前插入：

```ts
  if (restPose === 'a-pose') {
    const abduct = (n: string, p: V3i): V3i => {
      const s = src.get(`upperArm_${side(n)}`)!.head;
      const g = side(n) === 'L' ? 1 : -1;
      const dy = p[1] - s[1], dz = p[2] - s[2];
      return [p[0], s[1] + div(dy * A_POSE.cos - g * dz * A_POSE.sin, 1000), s[2] + div(g * dy * A_POSE.sin + dz * A_POSE.cos, 1000)];
    };
    for (const [n, b] of src) if (A_CHAIN.test(n)) src.set(n, { head: abduct(n, b.head), tail: abduct(n, b.tail) });
  }
```

（肩点 `upperArm_*.head` 是旋转中心，旋转后不变，所以遍历顺序不影响结果。）

`packages/bake/scripts/body-fixture.ts`（新）：

```ts
// 由 TS 版 scaleSkeleton 重新生成黄金样本：pnpm tsx packages/bake/scripts/body-fixture.ts
import { readFileSync, writeFileSync } from 'node:fs';
import type { Body, RestPose } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';

const FILE = new URL('../../blender-kit/tests/body-fixture.json', import.meta.url);
type Case = { body: Body; restPose?: RestPose };
const data = JSON.parse(readFileSync(FILE, 'utf8')) as { cases: Case[] };
const A_POSE_CASES: Case[] = [
  { body: { height: 1000, arm: 1000, leg: 1000, wings: false, tail: false }, restPose: 'a-pose' },
  { body: { height: 1200, arm: 1150, leg: 850, wings: true, tail: true }, restPose: 'a-pose' },
];
const cases = [...data.cases.filter(c => c.restPose === undefined), ...A_POSE_CASES]
  .map(c => ({ ...c, bones: scaleSkeleton(c.body, c.restPose ?? 'arms-down') }));
writeFileSync(FILE, JSON.stringify({ ...data, cases }, null, 1) + '\n');
console.log(`写入 ${cases.length} 个用例`);
```

Run: `pnpm tsx packages/bake/scripts/body-fixture.ts && git diff --stat packages/blender-kit/tests/body-fixture.json`
Expected: 输出“写入 5 个用例”；diff 只有新增行（原 3 个用例不变）。如果原用例出现改动，说明 JSON 缩进或换行与原文件不同，调整 `JSON.stringify` 的缩进参数和末尾换行，直到原用例零改动。

- [ ] **Step 4: 实现 Python**

`packages/blender-kit/arena_kit/state.py`：

```python
"""一次构建内的全局状态。reset() 时清零。"""
STATE = {'parts': 0, 'default_body': False, 'body': None, 'rest_pose': 'arms-down', 'profile': 'standard'}


def reset_state():
    STATE['parts'] = 0
    STATE['default_body'] = False
    STATE['body'] = None
    STATE['rest_pose'] = 'arms-down'
    STATE['profile'] = 'standard'
```

`packages/blender-kit/arena_kit/body.py`：在 `LEG_LEN = 850` 后加

```python
REST_POSES = ('arms-down', 'a-pose')
PROFILES = ('standard', 'showcase')
# A-Pose：手臂链绕同侧肩点在 Y-Z 平面外展 40°。必须与 packages/bake/src/body-skeleton.ts 的 A_POSE 一致
A_POSE_SIN, A_POSE_COS = 643, 766
A_CHAIN = re.compile(r'^(upperArm|foreArm|hand|weapon)_[LR](_tip)?$')
```

`scale_skeleton` 改签名为 `def scale_skeleton(body, rest_pose='arms-down'):`，函数开头加 `if rest_pose not in REST_POSES: raise ValueError('restPose 只能是 %s，收到 %r' % ('、'.join(REST_POSES), rest_pose))`，在 `def side(n)` 定义之后插入：

```python
    if rest_pose == 'a-pose':
        def abduct(n, p):
            s = src['upperArm_' + side(n)][0]
            g = 1 if side(n) == 'L' else -1
            dy, dz = p[1] - s[1], p[2] - s[2]
            return [p[0], s[1] + tdiv(dy * A_POSE_COS - g * dz * A_POSE_SIN, 1000), s[2] + tdiv(g * dy * A_POSE_SIN + dz * A_POSE_COS, 1000)]
        for n in list(src):
            if A_CHAIN.match(n):
                h, t = src[n]
                src[n] = (abduct(n, h), abduct(n, t))
```

文件末尾加：

```python
def rig_from_dir(fighter_dir):
    """manifest.json 的视觉档位与静止姿态（缺省 standard / arms-down），返回 new_fighter 的关键字参数。"""
    path = os.path.join(fighter_dir, 'manifest.json')
    raw = {}
    if os.path.exists(path):
        with open(path, encoding='utf-8') as fh:
            raw = json.load(fh) or {}
    return {'rest_pose': raw.get('restPose', 'arms-down'), 'profile': raw.get('visualProfile', 'standard')}
```

`packages/blender-kit/arena_kit/skeleton.py` 的 `new_fighter`：

```python
def new_fighter(body=None, rest_pose='arms-down', profile='standard'):
    """按体型（千分整数，None = 标准）、静止姿态和视觉档位创建锁定的骨架，返回骨架物体。"""
    from .body import PROFILES, STANDARD, scale_skeleton
    if profile not in PROFILES:
        raise ValueError('visualProfile 只能是 %s，收到 %r' % ('、'.join(PROFILES), profile))
    if rest_pose == 'a-pose' and profile != 'showcase':
        raise ValueError('restPose 为 a-pose 时 visualProfile 必须是 showcase')
    body = dict(body or STANDARD)
    STATE['body'] = body
    STATE['rest_pose'] = rest_pose
    STATE['profile'] = profile
    arm = bpy.data.armatures.new(ARMATURE)
    arm['arena_rest_pose'] = rest_pose
```

后续代码不变，只把 `for b in scale_skeleton(body):` 改成 `for b in scale_skeleton(body, rest_pose):`。

`packages/blender-kit/arena_kit/__init__.py` 最后一行改为 `from .body import body_from_dir, rig_from_dir, scale_skeleton`。

`packages/blender-kit/run_build.py` 把 `kit.new_fighter(kit.body_from_dir(fighter_dir))` 改为 `kit.new_fighter(kit.body_from_dir(fighter_dir), **kit.rig_from_dir(fighter_dir))`。

- [ ] **Step 5: 运行确认通过**

Run: `pnpm vitest run packages/bake/test/body-skeleton.test.ts && pnpm typecheck`
Expected: PASS
Run: `KIT_TEST body`
Expected: `OK`，含 `test_matches_golden_fixture`、`test_new_fighter_a_pose`、`test_a_pose_needs_showcase`

- [ ] **Step 6: Commit**

```bash
git add packages/bake/src/body-skeleton.ts packages/bake/scripts/body-fixture.ts packages/bake/test/body-skeleton.test.ts packages/blender-kit/arena_kit/body.py packages/blender-kit/arena_kit/state.py packages/blender-kit/arena_kit/skeleton.py packages/blender-kit/arena_kit/__init__.py packages/blender-kit/run_build.py packages/blender-kit/tests/run.py packages/blender-kit/tests/test_body.py packages/blender-kit/tests/body-fixture.json
git commit -m "feat(kit): A-Pose 静止骨位（TS / Python 黄金样本对齐），new_fighter 收 rest_pose / profile"
```

---

### Task 3: A-Pose 下的姿势语义补偿

**Files:**
- Modify: `packages/blender-kit/arena_kit/pose.py:13-27`
- Test: `packages/blender-kit/tests/test_apose.py`（新）

**Interfaces:**
- Consumes: `arm['arena_rest_pose']`（Task 2）。
- Produces: `local_rotation(bone, pitch, yaw, roll)` 签名不变；A-Pose 骨架手臂链自动补偿。`legs.py`、`defaults.py` 不改。

- [ ] **Step 1: 写失败的测试**

`packages/blender-kit/tests/test_apose.py`：

```python
import unittest

import bpy
import arena_kit as kit

POSES = [
    {},
    {'upperArm_R': {'pitch': 90}},
    {'upperArm_L': {'pitch': 45, 'yaw': 20, 'roll': 30}, 'foreArm_L': {'pitch': 70}},
    {'chest': {'yaw': 30}, 'upperArm_R': {'pitch': -20, 'yaw': -15}, 'foreArm_R': {'roll': 40}, 'hand_R': {'pitch': -30}},
    {'pelvis': {'loc': (0.1, 0.0, -0.2), 'pitch': 10}, 'upperArm_L': {'pitch': 120, 'roll': -25}, 'hand_L': {'yaw': 35}},
]
PROBES = ('foreArm_L', 'hand_L', 'hand_L_tip', 'weapon_L_tip', 'foreArm_R', 'hand_R', 'hand_R_tip', 'weapon_R_tip')


def world(rest_pose, pose):
    kit.reset()
    obj = kit.new_fighter(None, rest_pose=rest_pose, profile='showcase')
    kit.apply_pose(obj, pose)
    bpy.context.view_layer.update()
    return {n: (obj.pose.bones[n].head.copy(), obj.pose.bones[n].tail.copy()) for n in PROBES}


class APoseTest(unittest.TestCase):
    def test_same_keys_same_world_positions(self):
        # A-Pose 的整数骨位有 ≤1 mm 的截断误差，容差 2 mm
        for p in POSES:
            a, b = world('arms-down', p), world('a-pose', p)
            for n in PROBES:
                for i in (0, 1):
                    self.assertLess((a[n][i] - b[n][i]).length, 0.002, (p, n, i))

    def test_actions_keep_compensation(self):
        kit.reset()
        obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
        kit.make_action('poke', 10, [(1, {}), (10, {'upperArm_R': {'pitch': 90}})])
        obj.animation_data.action = bpy.data.actions['poke']
        bpy.context.scene.frame_set(1)
        self.assertAlmostEqual(obj.pose.bones['hand_R'].head.y, -0.18, places=2)  # 第 1 帧手臂垂下，不是外展
        bpy.context.scene.frame_set(10)
        self.assertGreater(obj.pose.bones['hand_R_tip'].head.x, 0.6)
        obj.animation_data.action = None
```

- [ ] **Step 2: 运行确认失败**

Run: `KIT_TEST apose`
Expected: FAIL（A-Pose 下 `{}` 姿势的手在 `y≈0.54` 处）

- [ ] **Step 3: 实现**

`packages/blender-kit/arena_kit/pose.py`：把 `_pitch_axis` 和 `local_rotation` 替换为

```python
_A_CHAIN = re.compile(r'^(upperArm|foreArm|hand|weapon)_([LR])(_tip)?$')
DOWN = Vector((0.0, 0.0, -1.0))


def _pitch_axis(d):
    """让"正 pitch = 末端向前摆"的转轴；水平骨骼退化时取 -Y（正值末端上抬）。d 是骨骼方向（单位向量）。"""
    axis = d.cross(FORWARD)
    return axis.normalized() if axis.length > 1e-6 else Vector((0.0, -1.0, 0.0))


def _compensation(bone):
    """A-Pose 骨架手臂链的补偿旋转 C：把同侧上臂的静止方向转回竖直向下。其他骨骼、垂手骨架返回 None。"""
    if bone.id_data.get('arena_rest_pose') != 'a-pose':
        return None
    m = _A_CHAIN.match(bone.name)
    if not m:
        return None
    upper = bone.id_data.bones['upperArm_' + m.group(2)]
    return (upper.tail_local - upper.head_local).normalized().rotation_difference(DOWN)


def local_rotation(bone, pitch=0.0, yaw=0.0, roll=0.0):
    """把骨架轴向的语义角度换成 pose bone 的局部四元数（相对父骨骼）。
    A-Pose 骨架的手臂链先乘补偿 C（上臂 r·C，其余 C⁻¹·r·C），角度语义与垂手骨架相同。"""
    d = (bone.tail_local - bone.head_local).normalized()
    c = _compensation(bone)
    if c is not None:
        d = c @ d
    r = (Quaternion(UP, math.radians(yaw))
         @ Quaternion(_pitch_axis(d), math.radians(pitch))
         @ Quaternion(d, math.radians(roll)))
    if c is not None:
        r = r @ c if bone.name.startswith('upperArm_') else c.inverted() @ r @ c
    rest = bone.matrix_local.to_quaternion()
    return rest.inverted() @ r @ rest
```

（`Bone.id_data` 是骨架数据块，`new_fighter` 在上面写了 `arena_rest_pose`。`apply_pose` 对没提到的骨骼也调用 `local_rotation`，所以静止姿势下 A-Pose 手臂同样垂下。）

- [ ] **Step 4: 运行确认通过**

Run: `KIT_TEST apose && KIT_TEST pose && KIT_TEST legs`
Expected: 三组都 `OK`（垂手骨架行为不变）

- [ ] **Step 5: Commit**

```bash
git add packages/blender-kit/arena_kit/pose.py packages/blender-kit/tests/test_apose.py
git commit -m "feat(kit): A-Pose 手臂链补偿旋转，姿势键在两种骨架上语义一致"
```

---

### Task 4: 烘焙校验的视觉档位与装饰骨放行（TS）

**Files:**
- Modify: `packages/bake/src/visual.ts`
- Modify: `packages/bake/src/build.ts:62-68,111`
- Test: `packages/bake/test/visual-showcase.test.ts`（新）

**Interfaces:**
- Consumes: `RestPose`、`VisualProfile`、`rigOf`（Task 1），`scaleSkeleton(body, restPose)`（Task 2）。
- Produces: `interface VisualLimits`（`VISUAL_LIMITS` 的字段 + `maxDecorBones: number`）、`VISUAL_LIMITS`（`maxDecorBones: 0`）、`SHOWCASE_LIMITS`、`limitsFor(p: VisualProfile): VisualLimits`、`DECOR_BONE: RegExp`、`checkVisual(rig, meta, body = STANDARD_BODY, opts: { limits?: VisualLimits; restPose?: RestPose } = {})`。

- [ ] **Step 1: 写失败的测试**

`packages/bake/test/visual-showcase.test.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { STANDARD_BODY } from '@arena/spec';
import { scaleSkeleton } from '../src/body-skeleton';
import { readRig } from '../src/gltf';
import { checkVisual, SHOWCASE_LIMITS, VISUAL_LIMITS } from '../src/visual';
import { commonActions, makeRigGlb, metaFor } from './fixtures';

const A = scaleSkeleton(STANDARD_BODY, 'a-pose');
const hair = (n: number, parent = 'head') => Array.from({ length: n }, (_, i) => ({ name: `decor_hair_${i + 1}`, parent: i ? `decor_hair_${i}` : parent, at: [0, -0.05, -0.05] as [number, number, number] }));
const run = async (o: Parameters<typeof makeRigGlb>[0], opts: Parameters<typeof checkVisual>[3]) => {
  const actions = commonActions();
  return checkVisual(await readRig(await makeRigGlb({ ...o, actions })), metaFor(actions), STANDARD_BODY, opts).map(e => e.path);
};
const showcase = { limits: SHOWCASE_LIMITS, restPose: 'a-pose' as const };

describe('showcase 档位', () => {
  it('A-Pose 骨架 + 装饰骨蒙皮：showcase 通过', async () => {
    const errs = await run({ bones: A, extraNodes: hair(3), skinned: [{ joints: ['head', 'decor_hair_1'], weights: Array(8).fill([0.5, 0.5]) }] }, showcase);
    expect(errs).toEqual([]);
  });
  it('A-Pose 骨架按垂手校验：静止骨位报错', async () => {
    expect(await run({ bones: A }, {})).toContain('fighter.glb#nodes.hand_L');
  });
  it('standard 档：装饰骨节点和装饰骨蒙皮都报错', async () => {
    const errs = await run({ extraNodes: hair(1), skinned: [{ joints: ['head', 'decor_hair_1'] }] }, {});
    expect(errs).toContain('fighter.glb#nodes.decor_*');
    expect(errs).toContain('fighter.glb#skins.skinned0');
  });
  it('装饰骨超过上限', async () => {
    expect(await run({ bones: A, extraNodes: hair(SHOWCASE_LIMITS.maxDecorBones + 1) }, showcase)).toContain('fighter.glb#nodes.decor_*');
  });
  it('装饰骨链要挂在标准骨下', async () => {
    expect(await run({ bones: A, extraNodes: hair(1, 'Armature') }, showcase)).toContain('fighter.glb#nodes.decor_hair_1');
  });
  it('贴图张数按档位', async () => {
    expect(await run({ textures: 5 }, {})).toContain('fighter.glb#textures');
    expect(await run({ bones: A, textures: 5 }, showcase)).not.toContain('fighter.glb#textures');
  });
  it('只绑装饰骨的网格不量身体包围盒', async () => {
    const errs = await run({ bones: A, extraNodes: hair(1), skinned: [{ joints: ['decor_hair_1'], size: [3, 0.2, 0.2] }] }, showcase);
    expect(errs).not.toContain('fighter.glb#bounds.width');
  });
  it('限额常量', () => {
    expect(VISUAL_LIMITS.maxDecorBones).toBe(0);
    expect(SHOWCASE_LIMITS).toMatchObject({ maxTriangles: 120000, maxTextures: 24, maxTextureSize: 4096, maxDecorBones: 96 });
  });
});
```

`extraNodes` 的 `parent: 'Armature'` 走 fixtures 里挂到根节点的分支；`metaFor` 和 `commonActions` 已从 `./fixtures` 导出（`visual.test.ts` 在用）。

同时改 `packages/bake/test/fixtures.ts`：`extraNodes` 循环里新建节点后加 `if (!nodes.has(e.name)) nodes.set(e.name, n);`。否则装饰链的第 2 节找不到父节点，`skinned` 也会按名字另建一个同名孤儿节点（触发“节点名不能重复”）。用 `!nodes.has` 是为了不影响现有用例里故意造同名节点的写法。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run packages/bake/test/visual-showcase.test.ts`
Expected: FAIL（`SHOWCASE_LIMITS` 未导出）

- [ ] **Step 3: 实现**

`packages/bake/src/visual.ts`：

1. import 改为 `import { bodyStats, STANDARD_BODY, type Body, type RestPose, type VisualProfile } from '@arena/spec';`
2. 限额：

```ts
export const VISUAL_LIMITS = {
  maxTriangles: 20000,
  maxTextures: 4,
  maxTextureSize: 2048,
  /** standard 档不开放装饰骨 */
  maxDecorBones: 0,
  /** 包围盒高度 / 站立受击区高度 1700 */
  heightRatio: [0.8, 1.4] as const,
  /** 包围盒宽度（X）/ 受击区宽度 600，只限上限 */
  maxWidthRatio: 1.4,
  minTorsoAlpha: 0.7,
  maxRootOffset: 300,
  restTolerance: 0.002,
};
export type VisualLimits = typeof VISUAL_LIMITS;
/** showcase 档：外部高精模型、定制角色。数值与 arena_kit/export.py、decor.py 同步（visual-limits-sync.test.ts） */
export const SHOWCASE_LIMITS: VisualLimits = { ...VISUAL_LIMITS, maxTriangles: 120000, maxTextures: 24, maxTextureSize: 4096, maxDecorBones: 96 };
export const limitsFor = (p: VisualProfile): VisualLimits => (p === 'showcase' ? SHOWCASE_LIMITS : VISUAL_LIMITS);
/** 装饰骨：不参与判定，只在 showcase 档可蒙皮 */
export const DECOR_BONE = /^decor_[a-z0-9]+(?:_[a-z0-9]+)*$/;
```

3. `checkSkin(node, standardJoints, decorJoints: ReadonlySet<Node>)`：开头改为

```ts
  const bad = joints.filter(joint => !standardJoints.has(joint) && !decorJoints.has(joint));
  if (bad.length) {
    return {
      actual: bad.map(joint => joint.getName()),
      allowed: '蒙皮只能绑本角色场景里的标准骨骼（翅膀、尾巴要在 manifest.json 的 body 里启用；decor_* 装饰骨只在 visualProfile 为 showcase 时可用）',
    };
  }
```

权重循环里 `appendage &&= APPENDAGE.has(name);` 改为 `appendage &&= APPENDAGE.has(name) || DECOR_BONE.test(name);`。

4. `checkVisual` 签名与开头：

```ts
export function checkVisual(rig: Rig, meta: AnimMeta, body: Body = STANDARD_BODY, opts: { limits?: VisualLimits; restPose?: RestPose } = {}): ValidationError[] {
  const limits = opts.limits ?? VISUAL_LIMITS;
```

`const want = new Map(scaleSkeleton(body).map(...))` 改为 `scaleSkeleton(body, opts.restPose ?? 'arms-down')`。

5. 在 “// 2b. 蒙皮权重” 之前插入：

```ts
  // 2a. 装饰骨：数量上限；第一节必须挂在本角色的标准骨下
  const decorNodes = [...rig.nodes.values()].filter(n => DECOR_BONE.test(n.getName()));
  if (decorNodes.length > limits.maxDecorBones) {
    add('fighter.glb#nodes.decor_*', decorNodes.length, limits.maxDecorBones
      ? `装饰骨 ≤ ${limits.maxDecorBones} 根`
      : '装饰骨（decor_*）只在 manifest.json 的 visualProfile 为 showcase 时可用');
  }
  for (const n of decorNodes) {
    let p = n.getParentNode();
    while (p && DECOR_BONE.test(p.getName())) p = p.getParentNode();
    if (!p || !want.has(p.getName())) add(`fighter.glb#nodes.${n.getName()}`, p?.getName() ?? null, '装饰骨链的第一节要挂在标准骨下');
  }
  const decorJoints = new Set<Node>(limits.maxDecorBones > 0 ? decorNodes : []);
```

`checkSkin(n, standardJoints)` 调用处改为 `checkSkin(n, standardJoints, decorJoints)`。

6. 第 6 节的 `restT` 之后加一行，让装饰骨也受“不能平移、不能缩放”约束：

```ts
  for (const n of decorNodes) restT.set(n.getName(), n.getTranslation());
```

（`restT` 声明改成 `const restT = new Map<string, ReturnType<Node['getTranslation']> | undefined>(...)`，以便 `set`。）

`packages/bake/src/build.ts`：import 加 `rigOf, type RigOptions`（来自 `@arena/spec`）和 `limitsFor`（来自 `./visual`）。`let body = STANDARD_BODY;` 下面加 `let rigOpts: RigOptions = rigOf(null);`，`body = toBody(mr.manifest!.body);` 下面加 `rigOpts = rigOf(mr.manifest);`，把 `checkVisual(rig, meta, body)` 改为

```ts
    const visual = checkVisual(rig, meta, body, { limits: limitsFor(rigOpts.visualProfile), restPose: rigOpts.restPose });
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm vitest run packages/bake && pnpm typecheck`
Expected: PASS（含旧的 `visual*.test.ts`、`review-fixes.test.ts`）

- [ ] **Step 5: Commit**

```bash
git add packages/bake/src/visual.ts packages/bake/src/build.ts packages/bake/test/visual-showcase.test.ts packages/bake/test/fixtures.ts
git commit -m "feat(bake): showcase 视觉档位、A-Pose 静止校验、decor_* 装饰骨蒙皮放行"
```

---

### Task 5: 装饰骨 API 与导出档位限额（Python）

**Files:**
- Create: `packages/blender-kit/arena_kit/decor.py`
- Modify: `packages/blender-kit/arena_kit/export.py`
- Modify: `packages/blender-kit/arena_kit/__init__.py`
- Modify: `packages/bake/test/visual-limits-sync.test.ts`
- Test: `packages/blender-kit/tests/test_decor.py`（新）

**Interfaces:**
- Consumes: `STATE['profile']`（Task 2）。
- Produces: `kit.add_decor_chain(name, parent, points, stiffness=120.0, damping=12.0, gravity=0.0) -> list[str]`（`points` 是 n+1 个骨架坐标，米）、`kit.decor_bones(obj=None) -> list[str]`、`decor.MAX_DECOR_BONES = 96`、`decor.LOOPING`；`export.py` 的 `SHOWCASE_MAX_TEXTURES / SHOWCASE_MAX_TEXTURE_SIZE / SHOWCASE_MAX_TRIANGLES`。Task 9 往 `decor.py` 里加 `bake_decor_physics`。

- [ ] **Step 1: 写失败的测试**

`packages/blender-kit/tests/test_decor.py`：

```python
import unittest

import arena_kit as kit

HAIR = [(-0.05, 0.0, 1.70), (-0.12, 0.0, 1.55), (-0.15, 0.0, 1.40), (-0.16, 0.0, 1.25)]


class DecorTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')

    def test_adds_connected_chain_under_standard_bone(self):
        names = kit.add_decor_chain('hair_back', 'head', HAIR)
        self.assertEqual(names, ['decor_hair_back_1', 'decor_hair_back_2', 'decor_hair_back_3'])
        bones = self.obj.data.bones
        self.assertEqual(bones['decor_hair_back_1'].parent.name, 'head')
        self.assertEqual(bones['decor_hair_back_3'].parent.name, 'decor_hair_back_2')
        self.assertAlmostEqual(bones['decor_hair_back_3'].tail_local.z, 1.25, places=5)
        self.assertEqual(kit.decor_bones(), names)
        self.assertEqual(self.obj.pose.bones['decor_hair_back_1']['arena_stiffness'], 120.0)

    def test_rejects_bad_input(self):
        for args in [('Hair', 'head', HAIR), ('hair', 'decor_x', HAIR), ('hair', 'hand_L_tip', HAIR),
                     ('hair', 'head', HAIR[:1]), ('hair', 'head', [HAIR[0], HAIR[0]])]:
            with self.assertRaises(ValueError, msg=args):
                kit.add_decor_chain(*args)

    def test_duplicate_chain_and_budget(self):
        kit.add_decor_chain('a', 'head', HAIR)
        with self.assertRaises(ValueError):
            kit.add_decor_chain('a', 'head', HAIR)
        pts = [(0.0, 0.0, 1.0 - 0.01 * i) for i in range(94)]  # 93 节，已有 3 节 → 96
        kit.add_decor_chain('long', 'pelvis', pts)
        with self.assertRaises(ValueError):
            kit.add_decor_chain('more', 'pelvis', HAIR[:2])

    def test_standard_profile_has_no_decor(self):
        kit.reset()
        kit.new_fighter()
        with self.assertRaises(ValueError):
            kit.add_decor_chain('hair', 'head', HAIR)
```

`packages/bake/test/visual-limits-sync.test.ts` 追加：

```ts
  it('export.py 的 SHOWCASE_MAX_* 与 decor.py 的 MAX_DECOR_BONES 与 SHOWCASE_LIMITS 一致', () => {
    const src = readFileSync(EXPORT_PY, 'utf8');
    const decor = readFileSync(new URL('../../blender-kit/arena_kit/decor.py', import.meta.url), 'utf8');
    const read = (text: string, name: string) => Number(new RegExp(`^${name} = ([0-9]+)`, 'm').exec(text)?.[1]);
    expect(read(src, 'SHOWCASE_MAX_TEXTURES')).toBe(SHOWCASE_LIMITS.maxTextures);
    expect(read(src, 'SHOWCASE_MAX_TEXTURE_SIZE')).toBe(SHOWCASE_LIMITS.maxTextureSize);
    expect(read(src, 'SHOWCASE_MAX_TRIANGLES')).toBe(SHOWCASE_LIMITS.maxTriangles);
    expect(read(decor, 'MAX_DECOR_BONES')).toBe(SHOWCASE_LIMITS.maxDecorBones);
  });
```

（import 行改为 `import { SHOWCASE_LIMITS, VISUAL_LIMITS } from '../src/visual';`）

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run packages/bake/test/visual-limits-sync.test.ts`，`KIT_TEST decor`
Expected: 都 FAIL

- [ ] **Step 3: 实现**

`packages/blender-kit/arena_kit/decor.py`：

```python
"""装饰骨（decor_*）：头发、裙摆、飘带等附属骨链。不参与判定，只在 showcase 档可用；摆动在导出前离线烘焙。"""
import re

import bpy
from mathutils import Vector

from .skeleton import armature
from .skeleton_data import SKELETON
from .state import STATE

DECOR_PREFIX = 'decor_'
# 与 packages/bake/src/visual.ts 的 SHOWCASE_LIMITS.maxDecorBones 一致（visual-limits-sync.test.ts 校验）
MAX_DECOR_BONES = 96
# 网页循环播放的动作（packages/render/src/anim-map.ts 的 loop(...)），烘焙时跑两遍取第二遍
LOOPING = ('idle', 'walk_f', 'walk_b')
_NAME = re.compile(r'^[a-z0-9]+(?:_[a-z0-9]+)*$')
_ANCHORS = {b['name'] for b in SKELETON['bones'] if b['deform']}


def decor_bones(obj=None):
    """骨架里的装饰骨名（按骨架顺序）。"""
    obj = obj or armature()
    return [b.name for b in obj.data.bones if b.name.startswith(DECOR_PREFIX)]


def add_decor_chain(name, parent, points, stiffness=120.0, damping=12.0, gravity=0.0):
    """在标准变形骨 parent 下加一条首尾相连的装饰骨链：points 是 n+1 个骨架坐标（米），生成 decor_<name>_1..n。
    stiffness / damping / gravity 是烘焙摆动用的弹簧刚度（1/s²）、阻尼（1/s）、重力（m/s²）。返回骨骼名列表。"""
    if STATE.get('profile') != 'showcase':
        raise ValueError('装饰骨只在 manifest.json 的 visualProfile 为 showcase 时可用')
    if not isinstance(name, str) or not _NAME.match(name):
        raise ValueError('装饰骨链名只能用小写字母、数字和单个下划线，收到 %r' % (name,))
    obj = armature()
    if parent not in _ANCHORS or parent not in obj.data.bones:
        raise ValueError('装饰骨链要挂在本角色的标准变形骨上（如 head、chest、pelvis、thigh_L），收到 %r' % (parent,))
    pts = [Vector(p) for p in points]
    if len(pts) < 2:
        raise ValueError('装饰骨链 %s 至少要 2 个点（1 节）' % name)
    if any((b - a).length < 1e-3 for a, b in zip(pts, pts[1:])):
        raise ValueError('装饰骨链 %s 有长度小于 1 mm 的节' % name)
    names = ['%s%s_%d' % (DECOR_PREFIX, name, i + 1) for i in range(len(pts) - 1)]
    if any(n in obj.data.bones for n in names):
        raise ValueError('装饰骨链 %s 已存在' % name)
    if len(decor_bones(obj)) + len(names) > MAX_DECOR_BONES:
        raise ValueError('装饰骨合计会有 %d 根，上限 %d 根' % (len(decor_bones(obj)) + len(names), MAX_DECOR_BONES))
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    eb = obj.data.edit_bones
    prev = eb[parent]
    for n, a, b in zip(names, pts, pts[1:]):
        e = eb.new(n)
        e.head, e.tail, e.roll, e.use_deform = a, b, 0.0, True
        e.parent = prev
        e.use_connect = prev.name != parent
        prev = e
    bpy.ops.object.mode_set(mode='OBJECT')
    for n in names:
        pb = obj.pose.bones[n]
        pb.rotation_mode = 'QUATERNION'
        pb['arena_stiffness'], pb['arena_damping'], pb['arena_gravity'] = float(stiffness), float(damping), float(gravity)
    return names
```

`packages/blender-kit/arena_kit/export.py`：常量块改为

```python
# 与 packages/bake/src/visual.ts 的 VISUAL_LIMITS / SHOWCASE_LIMITS 保持一致（packages/bake/test/visual-limits-sync.test.ts 校验）
MAX_TEXTURES = 4
MAX_TEXTURE_SIZE = 2048
MAX_TRIANGLES = 20000
SHOWCASE_MAX_TEXTURES = 24
SHOWCASE_MAX_TEXTURE_SIZE = 4096
SHOWCASE_MAX_TRIANGLES = 120000


def _limits():
    """(贴图张数, 单张边长, 三角面) 上限，按 new_fighter 的视觉档位。"""
    if STATE.get('profile') == 'showcase':
        return SHOWCASE_MAX_TEXTURES, SHOWCASE_MAX_TEXTURE_SIZE, SHOWCASE_MAX_TRIANGLES
    return MAX_TEXTURES, MAX_TEXTURE_SIZE, MAX_TRIANGLES
```

`_check_before_export` 开头加 `max_textures, max_size, max_tris = _limits()`，函数内三处 `MAX_TEXTURES`、`MAX_TEXTURE_SIZE`、`MAX_TRIANGLES` 分别换成这三个局部变量。`_check_skins` 开头加：

```python
    from .decor import decor_bones
    if decor_bones() and STATE.get('profile') != 'showcase':
        raise ValueError('骨架里有装饰骨 %s：decor_* 只在 manifest.json 的 visualProfile 为 showcase 时可用' % ', '.join(decor_bones()))
```

`__init__.py` 加一行 `from .decor import add_decor_chain, decor_bones`。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm vitest run packages/bake/test/visual-limits-sync.test.ts`，`KIT_TEST decor`，`KIT_TEST export`
Expected: 全部 PASS / `OK`

- [ ] **Step 5: Commit**

```bash
git add packages/blender-kit/arena_kit/decor.py packages/blender-kit/arena_kit/export.py packages/blender-kit/arena_kit/__init__.py packages/blender-kit/tests/test_decor.py packages/bake/test/visual-limits-sync.test.ts
git commit -m "feat(kit): 装饰骨链 API，导出按视觉档位限额"
```

---

### Task 6: PMX 解析（纯 Python）

**Files:**
- Create: `packages/blender-kit/arena_kit/pmx.py`
- Create: `packages/blender-kit/tests/pmx_fixture.py`
- Test: `packages/blender-kit/tests/test_pmx.py`（新）

**Interfaces:**
- Produces（`arena_kit.pmx`）：

```python
@dataclass
class PmxVertex:  pos: tuple; normal: tuple; uv: tuple; bones: tuple; weights: tuple; kind: int  # kind: 0 BDEF1 / 1 BDEF2 / 2 BDEF4 / 3 SDEF / 4 QDEF
@dataclass
class PmxMaterial: name: str; diffuse: tuple; texture: int; triangles: int   # texture = -1 表示无贴图
@dataclass
class PmxBone: name: str; parent: int; pos: tuple; tail_bone: int; tail_offset: tuple  # tail_bone = -1 时用 tail_offset
@dataclass
class PmxModel: name: str; vertices: list; faces: list; textures: list; materials: list; bones: list  # faces 是顶点索引平铺列表，每 3 个一面
def read_pmx(path) -> PmxModel
def bone_tail(model, i) -> tuple   # PMX 坐标
```

- `tests/pmx_fixture.py`：`write_pmx(model, path, encoding=0, index_size=4)`、`humanoid_model(arm_angle=35.0, hair=4) -> PmxModel`（Task 7、8 复用）。

- [ ] **Step 1: 写测试工具与失败的测试**

`packages/blender-kit/tests/pmx_fixture.py`：

```python
"""测试用：合成 PMX 2.0 写出器与一个最小的人形模型（MMD 坐标：Y 向上、面朝 -Z、角色左手在 +X，1 单位 ≈ 8 cm）。"""
import math
import struct

from arena_kit.pmx import PmxBone, PmxMaterial, PmxModel, PmxVertex


def write_pmx(model, path, encoding=0, index_size=4):
    enc = 'utf-16-le' if encoding == 0 else 'utf-8'
    out = bytearray()

    def pack(fmt, *v):
        out.extend(struct.pack('<' + fmt, *v))

    def txt(s):
        b = s.encode(enc)
        pack('i', len(b))
        out.extend(b)

    sidx = {1: 'b', 2: 'h', 4: 'i'}[index_size]
    vidx = {1: 'B', 2: 'H', 4: 'i'}[index_size]
    out.extend(b'PMX ')
    pack('f', 2.0)
    pack('B', 8)
    pack('8B', encoding, 0, index_size, index_size, index_size, index_size, index_size, index_size)
    for s in (model.name, '', '', ''):
        txt(s)
    pack('i', len(model.vertices))
    for v in model.vertices:
        pack('3f', *v.pos); pack('3f', *v.normal); pack('2f', *v.uv)
        pack('B', v.kind)
        if v.kind == 0:
            pack(sidx, v.bones[0])
        elif v.kind in (1, 3):
            pack(sidx + sidx + 'f', v.bones[0], v.bones[1], v.weights[0])
            if v.kind == 3:
                pack('9f', *([0.0] * 9))
        else:
            pack(sidx * 4 + '4f', *v.bones, *v.weights)
        pack('f', 1.0)
    pack('i', len(model.faces))
    for i in model.faces:
        pack(vidx, i)
    pack('i', len(model.textures))
    for t in model.textures:
        txt(t)
    pack('i', len(model.materials))
    for m in model.materials:
        txt(m.name); txt('')
        pack('4f', *m.diffuse); pack('3f', 0, 0, 0); pack('f', 5.0); pack('3f', 0.5, 0.5, 0.5)
        pack('B', 0); pack('4f', 0, 0, 0, 1); pack('f', 1.0)
        pack(sidx, m.texture); pack(sidx, -1); pack('B', 0); pack('B', 1); pack('B', 0)
        txt('')
        pack('i', m.triangles * 3)
    pack('i', len(model.bones))
    for b in model.bones:
        txt(b.name); txt('')
        pack('3f', *b.pos); pack(sidx, b.parent); pack('i', 0)
        flags = 0x0002 | 0x0008 | 0x0010 | (0x0001 if b.tail_bone >= 0 else 0)
        pack('H', flags)
        if b.tail_bone >= 0:
            pack(sidx, b.tail_bone)
        else:
            pack('3f', *b.tail_offset)
    for _ in range(4):  # 表情、显示枠、刚体、关节都为 0
        pack('i', 0)
    with open(path, 'wb') as fh:
        fh.write(bytes(out))


def _add(bones, name, parent, pos, tail=(0.0, -1.0, 0.0)):
    bones.append(PmxBone(name, -1 if parent is None else [b.name for b in bones].index(parent), tuple(pos), -1, tail))


def humanoid_model(arm_angle=35.0, hair=4):
    """骨架近似标准体型：首 18 单位（1.44 m）；手臂外展 arm_angle 度；头后一条 hair 节的发束 kami1..。每根骨头头部放一个 BDEF1 顶点。"""
    bones = []
    _add(bones, 'センター', None, (0, 8, 0))
    _add(bones, '下半身', 'センター', (0, 12, 0))
    _add(bones, '上半身', 'センター', (0, 12.5, 0))
    _add(bones, '上半身2', '上半身', (0, 14.5, 0))
    _add(bones, '首', '上半身2', (0, 18, 0))
    _add(bones, '頭', '首', (0, 19.2, 0))
    s, c = math.sin(math.radians(arm_angle)), math.cos(math.radians(arm_angle))
    for jp, g in (('左', 1), ('右', -1)):
        x0, y0 = 2.2 * g, 17.5
        pts = [(x0 + g * s * d, y0 - c * d, 0) for d in (0, 3.75, 7.0, 8.0)]
        _add(bones, jp + '肩', '上半身2', (0.8 * g, 17.6, 0))
        _add(bones, jp + '腕', jp + '肩', pts[0])
        _add(bones, jp + '腕捩', jp + '腕', ((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2, 0))
        _add(bones, jp + 'ひじ', jp + '腕', pts[1])
        _add(bones, jp + '手首', jp + 'ひじ', pts[2])
        _add(bones, jp + '中指１', jp + '手首', pts[3])
        _add(bones, jp + '足', '下半身', (1.25 * g, 11.9, 0))
        _add(bones, jp + 'ひざ', jp + '足', (1.25 * g, 6.5, 0))
        _add(bones, jp + '足首', jp + 'ひざ', (1.25 * g, 1.25, 0))
        _add(bones, jp + 'つま先', jp + '足首', (1.25 * g, 0.25, -1.5))
    prev = '頭'
    for i in range(hair):
        _add(bones, 'kami%d' % (i + 1), prev, (0, 20 - 2 * i, 1.0 + 0.1 * i))
        prev = 'kami%d' % (i + 1)
    verts = [PmxVertex(b.pos, (0.0, 0.0, -1.0), (0.25, 0.75), (i,), (1.0,), 0) for i, b in enumerate(bones)]
    faces = [0, 1, 2, 3, 4, 5]
    return PmxModel('synthetic', verts, faces, ['tex\\skin.png'], [PmxMaterial('身体', (1.0, 1.0, 1.0, 1.0), 0, 2)], bones)
```

`packages/blender-kit/tests/test_pmx.py`：

```python
import os
import tempfile
import unittest

from arena_kit.pmx import PmxVertex, bone_tail, read_pmx
from pmx_fixture import humanoid_model, write_pmx


class PmxTest(unittest.TestCase):
    def roundtrip(self, model, **kw):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'm.pmx')
            write_pmx(model, p, **kw)
            return read_pmx(p)

    def test_roundtrip_all_encodings_and_index_sizes(self):
        src = humanoid_model()
        for enc in (0, 1):
            for size in (1, 2, 4):
                if size == 1 and len(src.vertices) > 127:
                    continue
                m = self.roundtrip(src, encoding=enc, index_size=size)
                self.assertEqual([b.name for b in m.bones], [b.name for b in src.bones])
                self.assertEqual([b.parent for b in m.bones], [b.parent for b in src.bones])
                self.assertEqual(m.faces, src.faces)
                self.assertEqual(m.textures, ['tex\\skin.png'])
                self.assertEqual((m.materials[0].name, m.materials[0].texture, m.materials[0].triangles), ('身体', 0, 2))
                self.assertAlmostEqual(m.vertices[3].pos[1], 14.5, places=5)

    def test_weight_kinds(self):
        src = humanoid_model()
        src.vertices[:4] = [
            PmxVertex((0, 0, 0), (0, 0, -1), (0, 0), (1,), (1.0,), 0),
            PmxVertex((0, 0, 0), (0, 0, -1), (0, 0), (1, 2), (0.25, 0.75), 1),
            PmxVertex((0, 0, 0), (0, 0, -1), (0, 0), (1, 2, 3, 4), (0.1, 0.2, 0.3, 0.4), 2),
            PmxVertex((0, 0, 0), (0, 0, -1), (0, 0), (2, 3), (0.6, 0.4), 3),
        ]
        m = self.roundtrip(src)
        self.assertEqual([v.kind for v in m.vertices[:4]], [0, 1, 2, 3])
        self.assertEqual(m.vertices[1].bones, (1, 2))
        self.assertAlmostEqual(m.vertices[1].weights[1], 0.75, places=6)
        self.assertEqual(m.vertices[2].bones, (1, 2, 3, 4))
        self.assertEqual(m.vertices[3].bones, (2, 3))  # SDEF 当 BDEF2 读

    def test_bone_tail(self):
        m = self.roundtrip(humanoid_model())
        i = [b.name for b in m.bones].index('頭')
        for got, want in zip(bone_tail(m, i), (0.0, 18.2, 0.0)):
            self.assertAlmostEqual(got, want, places=5)  # PMX 存 float32

    def test_rejects_non_pmx(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'x.pmx')
            with open(p, 'wb') as fh:
                fh.write(b'PMD 1234')
            with self.assertRaises(ValueError):
                read_pmx(p)

    @unittest.skipUnless(os.environ.get('ARENA_PMX_SAMPLE'), '没挂载真实样本')
    def test_real_sample(self):
        m = read_pmx(os.environ['ARENA_PMX_SAMPLE'])
        self.assertEqual((len(m.vertices), len(m.faces) // 3, len(m.bones), len(m.materials), len(m.textures)), (75474, 103317, 849, 11, 8))
        self.assertEqual(sum(x.triangles for x in m.materials), 103317)
        arm = m.bones[[b.name for b in m.bones].index('左腕')]
        self.assertGreater(arm.pos[0], 0)  # 角色左手在 +X
```

- [ ] **Step 2: 运行确认失败**

Run: `KIT_TEST pmx`
Expected: FAIL（`ModuleNotFoundError: arena_kit.pmx`）

- [ ] **Step 3: 实现**

`packages/blender-kit/arena_kit/pmx.py`：

```python
"""PMX 2.0 / 2.1 解析（纯 Python，不依赖 bpy）。只读导入要用的部分：顶点、面、贴图、材质、骨骼。
坐标保持 PMX 原样（左手系、Y 向上、MMD 单位），换算在 pmx_fit.py 里做。"""
import struct
from dataclasses import dataclass


@dataclass
class PmxVertex:
    pos: tuple
    normal: tuple
    uv: tuple
    bones: tuple
    weights: tuple
    kind: int


@dataclass
class PmxMaterial:
    name: str
    diffuse: tuple
    texture: int
    triangles: int


@dataclass
class PmxBone:
    name: str
    parent: int
    pos: tuple
    tail_bone: int
    tail_offset: tuple


@dataclass
class PmxModel:
    name: str
    vertices: list
    faces: list
    textures: list
    materials: list
    bones: list


class _Reader:
    def __init__(self, data):
        self.d, self.p = data, 0

    def read(self, fmt):
        v = struct.unpack_from('<' + fmt, self.d, self.p)
        self.p += struct.calcsize('<' + fmt)
        return v

    def one(self, fmt):
        return self.read(fmt)[0]

    def skip(self, n):
        self.p += n


def read_pmx(path):
    with open(path, 'rb') as fh:
        r = _Reader(fh.read())
    if r.d[:4] != b'PMX ':
        raise ValueError('%s 不是 PMX 文件' % path)
    r.skip(4)
    version = r.one('f')
    if version < 2.0 or version > 2.1:
        raise ValueError('只支持 PMX 2.0 / 2.1，收到 %s' % version)
    n = r.one('B')
    g = r.read('%dB' % n)
    enc, addv, vis, tis, mis, bis = g[0], g[1], g[2], g[3], g[4], g[5]
    codec = 'utf-16-le' if enc == 0 else 'utf-8'
    sidx = {1: 'b', 2: 'h', 4: 'i'}
    vfmt = {1: 'B', 2: 'H', 4: 'i'}[vis]
    tfmt, bfmt = sidx[tis], sidx[bis]

    def text():
        size = r.one('i')
        s = r.d[r.p:r.p + size].decode(codec)
        r.skip(size)
        return s

    name = text()
    text(); text(); text()
    vertices = []
    for _ in range(r.one('i')):
        pos, normal, uv = r.read('3f'), r.read('3f'), r.read('2f')
        r.skip(16 * addv)
        kind = r.one('B')
        if kind == 0:
            bones, weights = (r.one(bfmt),), (1.0,)
        elif kind in (1, 3):
            b1, b2, w = r.read(bfmt + bfmt + 'f')
            bones, weights = (b1, b2), (w, 1.0 - w)
            if kind == 3:
                r.skip(36)
        elif kind in (2, 4):
            v = r.read(bfmt * 4 + '4f')
            bones, weights = tuple(v[:4]), tuple(v[4:])
        else:
            raise ValueError('未知的顶点权重类型 %d' % kind)
        r.skip(4)
        vertices.append(PmxVertex(pos, normal, uv, bones, weights, kind))
    count = r.one('i')
    faces = list(r.read('%d%s' % (count, vfmt)))
    textures = [text() for _ in range(r.one('i'))]
    materials = []
    for _ in range(r.one('i')):
        mname = text()
        text()
        diffuse = r.read('4f')
        r.skip(12 + 4 + 12 + 1 + 16 + 4)
        tex = r.one(tfmt)
        r.skip(tis + 1)
        shared = r.one('B')
        r.skip(1 if shared else tis)
        text()
        materials.append(PmxMaterial(mname, diffuse, tex, r.one('i') // 3))
    bones = []
    for _ in range(r.one('i')):
        bname = text()
        text()
        pos = r.read('3f')
        parent = r.one(bfmt)
        r.skip(4)
        flags = r.one('H')
        if flags & 0x0001:
            tail_bone, tail_offset = r.one(bfmt), (0.0, 0.0, 0.0)
        else:
            tail_bone, tail_offset = -1, r.read('3f')
        if flags & 0x0300:
            r.skip(bis + 4)
        if flags & 0x0400:
            r.skip(12)
        if flags & 0x0800:
            r.skip(24)
        if flags & 0x2000:
            r.skip(4)
        if flags & 0x0020:
            r.skip(bis + 8)
            for _ in range(r.one('i')):
                r.skip(bis)
                if r.one('B'):
                    r.skip(24)
        bones.append(PmxBone(bname, parent, pos, tail_bone, tail_offset))
    return PmxModel(name, vertices, faces, textures, materials, bones)


def bone_tail(model, i):
    """骨骼尾端位置（PMX 坐标）：指向另一根骨头的用那根骨头的头部，否则用偏移。"""
    b = model.bones[i]
    if b.tail_bone >= 0:
        return tuple(model.bones[b.tail_bone].pos)
    return tuple(b.pos[k] + b.tail_offset[k] for k in range(3))
```

- [ ] **Step 4: 运行确认通过**

Run: `KIT_TEST pmx`
Expected: `OK`，`test_real_sample` 实际运行（不是 skipped），数值与 Task 前实测的 75474 / 103317 / 849 一致

- [ ] **Step 5: Commit**

```bash
git add packages/blender-kit/arena_kit/pmx.py packages/blender-kit/tests/pmx_fixture.py packages/blender-kit/tests/test_pmx.py
git commit -m "feat(kit): 纯 Python 的 PMX 2.0/2.1 解析"
```

---

### Task 7: 骨骼映射、装饰链抽稀与重绑定（纯 Python）

**Files:**
- Create: `packages/blender-kit/arena_kit/pmx_fit.py`
- Test: `packages/blender-kit/tests/test_pmx_fit.py`（新）

**Interfaces:**
- Consumes: `PmxModel`、`bone_tail`（Task 6），`scale_skeleton`（Task 2，仅测试里用来造目标骨架）。
- Produces（`arena_kit.pmx_fit`）：

```python
MMD_UNIT = 0.08
def to_blender(p) -> tuple                      # (x, y, z)_MMD → (-z, x, y) × MMD_UNIT
@dataclass
class DecorChain: name: str; parent: str; points: list; sources: list   # name 不带 decor_ 前缀；points 为 n+1 个骨架坐标（米）
@dataclass
class FitResult: positions: list; normals: list; weights: list; decor: list; report: dict
def fit(model, target, segments=3, max_decor=64, length_clamp=(0.75, 1.35)) -> FitResult
# target: {骨名: (head, tail)}，骨架坐标（米），来自已建好的骨架；weights[i] 是 [(骨名, 权重)]，≤ 4 项，和为 1
```

- [ ] **Step 1: 写失败的测试**

`packages/blender-kit/tests/test_pmx_fit.py`：

```python
import math
import unittest

from arena_kit.body import STANDARD, scale_skeleton
from arena_kit.pmx import PmxVertex
from arena_kit.pmx_fit import fit, to_blender
from pmx_fixture import humanoid_model


def target(rest_pose='a-pose'):
    return {b['name']: (tuple(v / 1000 for v in b['head']), tuple(v / 1000 for v in b['tail'])) for b in scale_skeleton(STANDARD, rest_pose)}


def vidx(model, bone):
    return [b.name for b in model.bones].index(bone)  # humanoid_model 的第 i 个顶点在第 i 根骨头头部


class FitTest(unittest.TestCase):
    def assertNear(self, a, b, tol=1e-6):
        self.assertLess(math.dist(a, b), tol, (a, b))

    def test_axes(self):
        self.assertEqual(to_blender((1, 2, -3)), (0.24, 0.08, 0.16))  # 面朝 -Z → +X，左 +X → +Y

    def test_joints_land_on_target(self):
        m, t = humanoid_model(), target()
        r = fit(m, t)
        for src, dst in (('左腕', 'upperArm_L'), ('左ひじ', 'foreArm_L'), ('左手首', 'hand_L'), ('右手首', 'hand_R'),
                         ('首', 'neck'), ('頭', 'head'), ('左足', 'thigh_L'), ('右ひざ', 'shin_R'), ('左足首', 'foot_L')):
            self.assertNear(r.positions[vidx(m, src)], t[dst][0])
        self.assertEqual(r.weights[vidx(m, '左手首')], [('hand_L', 1.0)])
        self.assertEqual(r.weights[vidx(m, '左腕捩')], [('upperArm_L', 1.0)])
        self.assertEqual(r.weights[vidx(m, '左肩')], [('chest', 1.0)])

    def test_weights_merge_and_normalize(self):
        m = humanoid_model()
        ids = [vidx(m, n) for n in ('左腕', '左腕捩', '左ひじ', '左中指１')]
        m.vertices[0] = PmxVertex((2, 16, 0), (0, 0, -1), (0, 0), tuple(ids), (0.4, 0.3, 0.2, 0.1), 2)
        w = fit(m, target()).weights[0]
        self.assertEqual([n for n, _ in w], ['upperArm_L', 'foreArm_L', 'hand_L'])
        self.assertAlmostEqual(sum(x for _, x in w), 1.0, places=9)
        self.assertAlmostEqual(dict(w)['upperArm_L'], 0.7, places=6)

    def test_hair_becomes_thinned_decor_chain(self):
        m = humanoid_model(hair=4)
        r = fit(m, target(), segments=3)
        self.assertEqual(len(r.decor), 1)
        c = r.decor[0]
        self.assertEqual((c.name, c.parent, len(c.points)), ('kami1', 'head', 4))
        # 4 节抽成 3 节：保留下标 {k*4//3} = {0, 1, 2}，kami4 并入第 3 节
        self.assertEqual(r.weights[vidx(m, 'kami1')], [('decor_kami1_1', 1.0)])
        self.assertEqual(r.weights[vidx(m, 'kami2')], [('decor_kami1_2', 1.0)])
        self.assertEqual(r.weights[vidx(m, 'kami4')], [('decor_kami1_3', 1.0)])
        self.assertEqual(r.report['chains'][0]['pmx'], ['kami1', 'kami2', 'kami3', 'kami4'])

    def test_decor_budget_zero_folds_to_anchor(self):
        m = humanoid_model(hair=4)
        r = fit(m, target(), max_decor=0)
        self.assertEqual(r.decor, [])
        self.assertEqual(r.weights[vidx(m, 'kami3')], [('head', 1.0)])
        self.assertEqual(r.report['rigid'], ['kami1'])

    def test_coincident_chain_joints_merge(self):
        m = humanoid_model(hair=4)
        m.bones[vidx(m, 'kami3')].pos = m.bones[vidx(m, 'kami2')].pos  # 第 2、3 节重合
        r = fit(m, target(), segments=4)
        pts = r.decor[0].points
        self.assertTrue(all(math.dist(a, b) >= 0.005 for a, b in zip(pts, pts[1:])))

    def test_fallbacks_for_missing_bones(self):
        m = humanoid_model()
        for b in m.bones:
            if b.name in ('上半身2', '左中指１', '右つま先'):
                b.name += '_gone'
        r = fit(m, target())
        self.assertNear(r.positions[vidx(m, '左手首')], target()['hand_L'][0])
        self.assertEqual(r.weights[vidx(m, '上半身2_gone')][0][0], 'spine')

    def test_missing_neck_raises(self):
        m = humanoid_model()
        m.bones[vidx(m, '首')].name = 'neck?'
        with self.assertRaises(ValueError):
            fit(m, target())

    def test_length_clamp_reported(self):
        m = humanoid_model()
        for b in m.bones:  # 左前臂拉长到 2 倍
            if b.name in ('左手首', '左中指１'):
                b.pos = (b.pos[0] * 1.9, b.pos[1] - 3.0, b.pos[2])
        self.assertIn('foreArm_L', fit(m, target()).report['clamped'])
```

- [ ] **Step 2: 运行确认失败**

Run: `KIT_TEST pmx_fit`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

`packages/blender-kit/arena_kit/pmx_fit.py`：

```python
"""把 PMX 模型重绑定到 arena 骨架（纯 Python，不依赖 bpy）。

1. 映射：MMD 标准人形骨 → arena 标准骨（PRIMARY），捩骨、手指、肩、IK 等辅助骨折叠到对应标准骨（FOLD）。
2. 缩放：按「首」的高度与目标 neck 对齐，统一缩放。
3. 变换：四肢骨按方向参照骨把源骨段转到目标骨段（旋转 + 沿骨轴伸缩，伸缩比夹在 length_clamp 内）；躯干和头只平移。
   每个顶点按原权重混合各骨的变换（线性混合蒙皮，从源静止姿态到目标静止姿态）。
4. 装饰链：没映射、带权重的骨链按权重排序，每条抽成 ≤ segments 节，总数 ≤ max_decor；超预算的链刚性跟随锚点骨。
"""
import math
import re
from dataclasses import dataclass, field

from .pmx import bone_tail
from .skeleton_data import SKELETON

MMD_UNIT = 0.08
_SIDES = (('左', 'L'), ('右', 'R'))
_PARENT = {b['name']: b['parent'] for b in SKELETON['bones']}

# (标准骨, 本体骨, 方向参照骨)；方向参照为 None 的只平移
PRIMARY = (
    ('pelvis', '下半身', None), ('spine', '上半身', None), ('chest', '上半身2', None),
    ('neck', '首', None), ('head', '頭', None),
) + tuple(row for jp, s in _SIDES for row in (
    ('upperArm_' + s, jp + '腕', jp + 'ひじ'),
    ('foreArm_' + s, jp + 'ひじ', jp + '手首'),
    ('hand_' + s, jp + '手首', jp + '中指１'),
    ('thigh_' + s, jp + '足', jp + 'ひざ'),
    ('shin_' + s, jp + 'ひざ', jp + '足首'),
    ('foot_' + s, jp + '足首', jp + 'つま先'),
))
# 折叠：正则 → 标准骨（{s} 换成第 1 组的左右）
FOLD = (
    (re.compile(r'^(全ての親|操作中心|センター|グルーブ|腰|腰キャンセル[左右]|[左右]尻)$'), 'pelvis'),
    (re.compile(r'^([左右])(肩P|肩|肩C|胸)$'), 'chest'),
    (re.compile(r'^([左右])腕捩\d*$'), 'upperArm_{s}'),
    (re.compile(r'^([左右])手捩\d*$'), 'foreArm_{s}'),
    (re.compile(r'^([左右])(ダミー|手先|(親|人|中|薬|小)指[0-9０-９]+)$'), 'hand_{s}'),
    (re.compile(r'^([左右])足D$'), 'thigh_{s}'),
    (re.compile(r'^([左右])ひざD$'), 'shin_{s}'),
    (re.compile(r'^([左右])(足首D|足先EX|つま先|つま先ＩＫ|足ＩＫ|足IK親)$'), 'foot_{s}'),
    (re.compile(r'^(両目|[左右]目|舌\d*|歯.*)$'), 'head'),
)
_SIDE_OF = dict(_SIDES)


def to_blender(p):
    """MMD（左手系，Y 上，面朝 -Z，角色左手 +X）→ 骨架坐标（右手系，Z 上，面朝 +X，左 +Y），米。"""
    return (round(-p[2] * MMD_UNIT, 9), round(p[0] * MMD_UNIT, 9), round(p[1] * MMD_UNIT, 9))


def _sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def _add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def _mul(a, k): return (a[0] * k, a[1] * k, a[2] * k)
def _dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def _cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def _len(a): return math.sqrt(_dot(a, a))


def _unit(a):
    n = _len(a)
    return _mul(a, 1.0 / n) if n > 1e-12 else (0.0, 0.0, 0.0)


def _rot_between(a, b):
    """把单位向量 a 转到 b 的 3×3 旋转矩阵（行优先），Rodrigues 公式；反向时绕任一垂直轴转 180°。"""
    v, c = _cross(a, b), _dot(a, b)
    if c < -1 + 1e-9:
        axis = _unit(_cross(a, (1.0, 0.0, 0.0) if abs(a[0]) < 0.9 else (0.0, 1.0, 0.0)))
        x, y, z = axis
        return ((2 * x * x - 1, 2 * x * y, 2 * x * z), (2 * x * y, 2 * y * y - 1, 2 * y * z), (2 * x * z, 2 * y * z, 2 * z * z - 1))
    k = 1.0 / (1.0 + c)
    x, y, z = v
    return ((c + x * x * k, x * y * k - z, x * z * k + y),
            (x * y * k + z, c + y * y * k, y * z * k - x),
            (x * z * k - y, y * z * k + x, c + z * z * k))


def _apply(m, v): return (_dot(m[0], v), _dot(m[1], v), _dot(m[2], v))


_IDENTITY = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))


@dataclass
class _Xf:
    hs: tuple
    ht: tuple
    rot: tuple = _IDENTITY
    axis: tuple = None
    k: float = 1.0

    def point(self, v):
        u = _sub(v, self.hs)
        if self.axis is not None:
            u = _add(u, _mul(self.axis, _dot(u, self.axis) * (self.k - 1.0)))
        return _add(self.ht, _apply(self.rot, u))

    def normal(self, n):
        return _apply(self.rot, n)


@dataclass
class DecorChain:
    name: str
    parent: str
    points: list
    sources: list = field(default_factory=list)


@dataclass
class FitResult:
    positions: list
    normals: list
    weights: list
    decor: list
    report: dict


def _owner_of(name, target):
    for rx, tpl in FOLD:
        m = rx.match(name)
        if m:
            std = tpl.format(s=_SIDE_OF.get(m.group(1), '')) if '{s}' in tpl else tpl
            return std if std in target else None
    return None


def _ascii(name):
    return re.sub(r'[^a-z0-9]+', '_', name.lower()).strip('_')


def fit(model, target, segments=3, max_decor=64, length_clamp=(0.75, 1.35)):
    bones = model.bones
    index = {}
    for i, b in enumerate(bones):
        index.setdefault(b.name, i)
    if '首' not in index:
        raise ValueError('PMX 缺少「首」骨，无法确定缩放')
    scale = target['neck'][0][2] / to_blender(bones[index['首']].pos)[2]
    P = lambda p: _mul(to_blender(p), scale)

    # 1. 映射与每根标准骨的变换
    owner = [None] * len(bones)
    xf, clamped = {}, []
    for std, src, aim in PRIMARY:
        if src not in index or std not in target:
            continue
        i = index[src]
        owner[i] = std
        hs, (ht, tt) = P(bones[i].pos), target[std]
        if aim is None:
            xf[std] = _Xf(hs, ht)
            continue
        a = P(bones[index[aim]].pos) if aim in index else P(bone_tail(model, i))
        ds, dt = _sub(a, hs), _sub(tt, ht)
        if _len(ds) < 1e-6:
            xf[std] = _Xf(hs, ht)
            continue
        k = _len(dt) / _len(ds)
        lo, hi = length_clamp
        if not lo <= k <= hi:
            clamped.append(std)
            k = min(hi, max(lo, k))
        xf[std] = _Xf(hs, ht, _rot_between(_unit(ds), _unit(dt)), _unit(ds), k)
    for i, b in enumerate(bones):
        if owner[i] is None:
            owner[i] = _owner_of(b.name, target)

    def xf_of(std):
        s = std
        while s is not None and s not in xf:
            s = _PARENT.get(s)
        if s is None:
            raise ValueError('PMX 映射不到 %s 及其上级骨骼' % std)
        return xf[s]

    def anchor(i):
        j = bones[i].parent
        while j >= 0 and owner[j] is None:
            j = bones[j].parent
        return owner[j] if j >= 0 else 'pelvis'

    kids = [[] for _ in bones]
    for i, b in enumerate(bones):
        if 0 <= b.parent < len(bones):
            kids[b.parent].append(i)

    def owned_below(i):
        stack = list(kids[i])
        while stack:
            j = stack.pop()
            if owner[j] is not None:
                return True
            stack.extend(kids[j])
        return False

    # 主干上没映射到的骨（下面还挂着映射骨，如缺了「上半身2」时的替代骨）不当装饰链，折叠到锚点
    for i in range(len(bones)):
        if owner[i] is None and owned_below(i):
            owner[i] = anchor(i)

    # 2. 每根骨的权重总量、子树权重（只沿没映射的骨往下累加）
    wsum = [0.0] * len(bones)
    for v in model.vertices:
        for b, w in zip(v.bones, v.weights):
            if 0 <= b < len(bones) and w > 0:
                wsum[b] += w
    sub = {}

    def subtree_val(i):
        if i not in sub:
            order, stack = [], [i]
            while stack:
                j = stack.pop()
                order.append(j)
                stack.extend(k for k in kids[j] if owner[k] is None and k not in sub)
            for j in reversed(order):
                sub[j] = wsum[j] + sum(sub[k] for k in kids[j] if owner[k] is None)
        return sub[i]

    # 3. 装饰链：没映射骨的子树，沿权重最大的孩子走成一条链，其余孩子另起一条
    roots = [i for i, b in enumerate(bones) if owner[i] is None and (b.parent < 0 or owner[b.parent] is not None)]
    chains, queue = [], list(roots)
    while queue:
        root = queue.pop(0)
        if subtree_val(root) <= 0:
            continue
        path, cur = [], root
        while cur is not None:
            path.append(cur)
            nxt = sorted((k for k in kids[cur] if owner[k] is None and subtree_val(k) > 0), key=lambda k: (-subtree_val(k), k))
            queue.extend(nxt[1:])
            cur = nxt[0] if nxt else None
        weighted = [b for b in path if wsum[b] > 0]
        if weighted:
            chains.append({'root': root, 'path': path, 'weighted': weighted, 'weight': sum(wsum[b] for b in path), 'anchor': anchor(root)})
    chains.sort(key=lambda c: (-c['weight'], c['root']))

    target_of = [owner[i] for i in range(len(bones))]
    xf_for_name = {}
    decor, report_chains, rigid, used, names = [], [], [], 0, set()
    for c in sorted(chains, key=lambda c: (-c['weight'], c['root'])):
        want = min(segments, len(c['weighted']), max_decor - used)
        if want <= 0:
            rigid.append(bones[c['root']].name)
            for b in c['path']:
                target_of[b] = c['anchor']
            continue
        m = len(c['weighted'])
        keep = sorted({k * m // want for k in range(want)})
        ax = xf_of(c['anchor'])
        heads = [ax.point(P(bones[c['weighted'][j]].pos)) for j in keep]
        tip = ax.point(P(bone_tail(model, c['weighted'][-1])))
        pts, kept = [heads[0]], [keep[0]]
        for j, h in zip(keep[1:], heads[1:]):
            if _len(_sub(h, pts[-1])) >= 0.005:
                pts.append(h)
                kept.append(j)
        if _len(_sub(tip, pts[-1])) < 0.005:
            if len(pts) > 1:
                pts.pop()
                kept.pop()
            tip = _add(pts[-1], _mul(_unit(_sub(tip, pts[-1])) if _len(_sub(tip, pts[-1])) > 1e-9 else (0.0, 0.0, -1.0), 0.02))
        pts.append(tip)
        base = _ascii(bones[c['root']].name) or 'c%d' % c['root']
        name, n = base, 2
        while name in names:
            name, n = '%s_%d' % (base, n), n + 1
        names.add(name)
        bone_names = ['decor_%s_%d' % (name, k + 1) for k in range(len(kept))]
        pos_in = {b: j for j, b in enumerate(c['weighted'])}
        for b in c['path']:
            j = pos_in.get(b, 0)
            seg = max(k for k, start in enumerate(kept) if start <= j) if j >= kept[0] else 0
            target_of[b] = bone_names[seg]
        for bn in bone_names:
            xf_for_name[bn] = ax
        decor.append(DecorChain(name, c['anchor'], pts, [bones[b].name for b in c['path']]))
        report_chains.append({'name': name, 'parent': c['anchor'], 'pmx': [bones[b].name for b in c['path']], 'kept': len(kept), 'weight': round(c['weight'], 3)})
        used += len(kept)
    for i in range(len(bones)):
        if target_of[i] is None:
            target_of[i] = anchor(i)

    def xf_by_name(n):
        return xf_for_name.get(n) or xf_of(n)

    # 4. 顶点
    positions, normals, weights = [], [], []
    for v in model.vertices:
        p, nrm = P(v.pos), to_blender(v.normal)
        acc, out_p, out_n = {}, (0.0, 0.0, 0.0), (0.0, 0.0, 0.0)
        for b, w in zip(v.bones, v.weights):
            if not (0 <= b < len(bones)) or w <= 0:
                continue
            t = target_of[b]
            x = xf_by_name(t)
            out_p = _add(out_p, _mul(x.point(p), w))
            out_n = _add(out_n, _mul(x.normal(nrm), w))
            acc[t] = acc.get(t, 0.0) + w
        total = sum(acc.values())
        if total <= 0:
            out_p, out_n, acc, total = xf_of('pelvis').point(p), xf_of('pelvis').normal(nrm), {'pelvis': 1.0}, 1.0
        else:
            out_p = _mul(out_p, 1.0 / total)
        top = sorted(acc.items(), key=lambda kv: (-kv[1], kv[0]))[:4]
        s = sum(w for _, w in top)
        positions.append(out_p)
        normals.append(_unit(out_n) if _len(out_n) > 1e-12 else (0.0, 0.0, 1.0))
        weights.append([(n, w / s) for n, w in top])
    report = {'scale': round(scale, 6), 'clamped': clamped, 'chains': report_chains, 'rigid': rigid, 'decorBones': used}
    return FitResult(positions, normals, weights, decor, report)
```

- [ ] **Step 4: 运行确认通过**

Run: `KIT_TEST pmx_fit`
Expected: `OK`

- [ ] **Step 5: 用真实样本看一次报告**

在 `test_pmx_fit.py` 末尾追加一个只打印、不断言细节的样本用例：

```python
    @unittest.skipUnless(__import__('os').environ.get('ARENA_PMX_SAMPLE'), '没挂载真实样本')
    def test_real_sample_report(self):
        import json, os
        from arena_kit.pmx import read_pmx
        r = fit(read_pmx(os.environ['ARENA_PMX_SAMPLE']), target())
        print('ARENA_PMX_REPORT ' + json.dumps(r.report, ensure_ascii=False))
        self.assertLessEqual(r.report['decorBones'], 64)
        self.assertTrue(0.9 < r.report['scale'] < 1.2)
        self.assertTrue(all(len(w) <= 4 for w in r.weights))
```

Run: `KIT_TEST pmx_fit`
Expected: `OK`；把输出里的 `ARENA_PMX_REPORT` 一行贴进本任务的提交说明（链名、保留节数、被刚性化的链、`clamped`），供 Task 10 调参参考。

- [ ] **Step 6: Commit**

```bash
git add packages/blender-kit/arena_kit/pmx_fit.py packages/blender-kit/tests/test_pmx_fit.py
git commit -m "feat(kit): PMX 骨骼映射、装饰链抽稀与线性重绑定"
```

---

### Task 8: `kit.import_pmx`：建网格、材质、贴图、装饰骨

**Files:**
- Create: `packages/blender-kit/arena_kit/pmx_import.py`
- Modify: `packages/blender-kit/arena_kit/__init__.py`
- Test: `packages/blender-kit/tests/test_pmx_import.py`（新）

**Interfaces:**
- Consumes: `read_pmx`（Task 6），`fit`（Task 7），`add_decor_chain`（Task 5），`STATE['profile']`（Task 2）。
- Produces: `kit.import_pmx(path, max_texture=2048, pbr=('normal', 'orm', 'emissive'), segments=3, max_decor=64, stiffness=120.0, damping=12.0) -> dict`（返回 `fit` 的 report，并打印一行 `ARENA_PMX_REPORT <json>`）。网格物体名 `pmx_body`；材质名 `pmx_<两位序号>_<PMX 材质名>`；PBR 图按 `<PMX 目录>/PBR/<底色图文件名去扩展名>_<map>.png` 查找，缺了就跳过。

- [ ] **Step 1: 写失败的测试**

`packages/blender-kit/tests/test_pmx_import.py`：

```python
import os
import tempfile
import unittest

import bpy
import arena_kit as kit
from pmx_fixture import humanoid_model, write_pmx


def make_png(path, size=8, alpha=1.0):
    img = bpy.data.images.new('tmp', size, size, alpha=True)
    img.pixels = [0.8, 0.6, 0.5, alpha] * (size * size)
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


class ImportPmxTest(unittest.TestCase):
    def setUp(self):
        kit.reset()
        self.obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
        self.dir = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.dir, 'textures'))
        make_png(os.path.join(self.dir, 'textures', 'skin.png'))
        self.model = humanoid_model(hair=4)
        self.model.textures = ['Textures\\SKIN.PNG']  # Windows 路径与大小写
        self.path = os.path.join(self.dir, 'm.pmx')

    def test_builds_bound_mesh(self):
        write_pmx(self.model, self.path)
        report = kit.import_pmx(self.path)
        ob = bpy.data.objects['pmx_body']
        self.assertEqual(ob.parent, self.obj)
        self.assertEqual([m.type for m in ob.modifiers], ['ARMATURE'])
        bones = set(self.obj.data.bones.keys())
        self.assertTrue({g.name for g in ob.vertex_groups} <= bones)
        self.assertIn('decor_kami1_1', bones)
        self.assertEqual(report['decorBones'], 3)
        i = [b.name for b in self.model.bones].index('左手首')
        h = self.obj.data.bones['hand_L'].head_local
        self.assertLess((ob.data.vertices[i].co - h).length, 1e-5)
        mat = ob.data.materials[0]
        self.assertEqual(mat.name, 'pmx_00_身体')
        tex = [n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE']
        self.assertEqual(len(tex), 1)
        self.assertTrue(tex[0].image.filepath.lower().endswith('skin.png'))

    def test_degenerate_faces_skipped_and_materials_aligned(self):
        self.model.faces = [0, 0, 1, 2, 3, 4, 5, 6, 7]  # 第 1 面退化
        self.model.materials[0].triangles = 1
        from arena_kit.pmx import PmxMaterial
        self.model.materials.append(PmxMaterial('衣', (1, 1, 1, 1), 0, 2))
        write_pmx(self.model, self.path)
        kit.import_pmx(self.path)
        me = bpy.data.objects['pmx_body'].data
        self.assertEqual(len(me.polygons), 2)
        self.assertEqual([p.material_index for p in me.polygons], [1, 1])

    def test_exports_in_showcase(self):
        write_pmx(self.model, self.path)
        kit.import_pmx(self.path)
        out = tempfile.mkdtemp()
        meta = kit.export(out)
        self.assertTrue(os.path.exists(os.path.join(out, 'fighter.glb')))
        self.assertIn('idle', meta['actions'])

    def test_needs_showcase(self):
        kit.reset()
        kit.new_fighter()
        write_pmx(self.model, self.path)
        with self.assertRaises(ValueError):
            kit.import_pmx(self.path)
```

- [ ] **Step 2: 运行确认失败**

Run: `KIT_TEST pmx_import`
Expected: FAIL（`kit.import_pmx` 不存在）

- [ ] **Step 3: 实现**

`packages/blender-kit/arena_kit/pmx_import.py`：

```python
"""kit.import_pmx：把外部 PMX 模型导入为绑定到 arena 骨架的蒙皮网格（showcase 档）。"""
import json
import os

import bpy
import numpy as np

from .decor import add_decor_chain
from .pmx import read_pmx
from .pmx_fit import fit
from .skeleton import armature
from .state import STATE

PBR_MAPS = ('normal', 'orm', 'emissive')


def _find(base_dir, rel):
    """按 PMX 里的相对路径找文件：分隔符统一成 /，每一级目录、文件名大小写不敏感。找不到返回 None。"""
    cur = base_dir
    for part in rel.replace('\\', '/').split('/'):
        if part in ('', '.'):
            continue
        if not os.path.isdir(cur):
            return None
        hit = [n for n in sorted(os.listdir(cur)) if n.lower() == part.lower()]
        if not hit:
            return None
        cur = os.path.join(cur, hit[0])
    return cur if os.path.isfile(cur) else None


def _image(path, max_size, non_color, cache):
    key = (path, non_color)
    if key in cache:
        return cache[key]
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = 'Non-Color' if non_color else 'sRGB'
    w, h = img.size
    if max(w, h) > max_size:
        k = max_size / max(w, h)
        img.scale(max(1, int(w * k)), max(1, int(h * k)))
        img.pack()
    cache[key] = img
    return img


def _has_alpha(img):
    if img.channels < 4:
        return False
    buf = np.empty(len(img.pixels), dtype=np.float32)
    img.pixels.foreach_get(buf)
    return bool((buf[3::4] < 0.999).any())


def _material(index, pm, base_path, pbr_paths, max_size, cache):
    mat = bpy.data.materials.new('pmx_%02d_%s' % (index, pm.name))
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = 0.6
    if base_path:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = _image(base_path, max_size, False, cache)
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if _has_alpha(tex.image):
            # 用 Round 节点做 alpha 裁剪：glTF 导出成 MASK，免得半透明排序问题
            rnd = nt.nodes.new('ShaderNodeMath')
            rnd.operation = 'ROUND'
            nt.links.new(tex.outputs['Alpha'], rnd.inputs[0])
            nt.links.new(rnd.outputs[0], bsdf.inputs['Alpha'])
    else:
        bsdf.inputs['Base Color'].default_value = tuple(pm.diffuse[:3]) + (1.0,)
    if 'normal' in pbr_paths:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = _image(pbr_paths['normal'], max_size, True, cache)
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(t.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if 'orm' in pbr_paths:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = _image(pbr_paths['orm'], max_size, True, cache)
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(t.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    if 'emissive' in pbr_paths:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = _image(pbr_paths['emissive'], max_size, False, cache)
        nt.links.new(t.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = 0.6
    return mat


def import_pmx(path, max_texture=2048, pbr=PBR_MAPS, segments=3, max_decor=64, stiffness=120.0, damping=12.0):
    """导入 PMX：重绑定到当前骨架、生成装饰骨链、建材质（底色 + 可选 PBR），返回拟合报告。
    只能在 manifest.json 的 visualProfile 为 showcase 的角色里用。"""
    if STATE.get('profile') != 'showcase':
        raise ValueError('kit.import_pmx 只能在 manifest.json 的 visualProfile 为 showcase 的角色里用')
    arm = armature()
    model = read_pmx(path)
    target = {b.name: (tuple(b.head_local), tuple(b.tail_local)) for b in arm.data.bones}
    res = fit(model, target, segments=segments, max_decor=max_decor)
    for c in res.decor:
        add_decor_chain(c.name, c.parent, c.points, stiffness, damping)

    # 面：跳过退化三角形，材质号逐面对齐
    tris, mat_idx, start = [], [], 0
    for k, pm in enumerate(model.materials):
        for t in range(start, start + pm.triangles):
            f = model.faces[3 * t:3 * t + 3]
            if len(f) == 3 and len(set(f)) == 3:
                tris.append(tuple(f))
                mat_idx.append(k)
        start += pm.triangles
    mesh = bpy.data.meshes.new('pmx_body')
    mesh.from_pydata(res.positions, [], tris)
    mesh.polygons.foreach_set('material_index', mat_idx)
    uv = mesh.uv_layers.new(name='UVMap')
    loop_vi = [0] * len(mesh.loops)
    mesh.loops.foreach_get('vertex_index', loop_vi)
    flat = []
    for vi in loop_vi:
        u, v = model.vertices[vi].uv
        flat.extend((u, 1.0 - v))
    uv.data.foreach_set('uv', flat)
    mesh.normals_split_custom_set_from_vertices(res.normals)
    mesh.update()

    base_dir = os.path.dirname(os.path.abspath(path))
    cache = {}
    for k, pm in enumerate(model.materials):
        rel = model.textures[pm.texture] if 0 <= pm.texture < len(model.textures) else None
        base = _find(base_dir, rel) if rel else None
        stem = os.path.splitext(os.path.basename(rel.replace('\\', '/')))[0] if rel else None
        pbr_paths = {}
        for m in pbr:
            hit = _find(base_dir, 'PBR/%s_%s.png' % (stem, m)) if stem else None
            if hit:
                pbr_paths[m] = hit
        mesh.materials.append(_material(k, pm, base, pbr_paths, max_texture, cache))

    ob = bpy.data.objects.new('pmx_body', mesh)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = arm
    mod = ob.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    groups = {}
    for i, ws in enumerate(res.weights):
        for name, w in ws:
            g = groups.get(name) or ob.vertex_groups.new(name=name)
            groups[name] = g
            g.add([i], w, 'REPLACE')
    print('ARENA_PMX_REPORT ' + json.dumps(res.report, ensure_ascii=False, sort_keys=True))
    return res.report
```

`__init__.py` 加一行 `from .pmx_import import import_pmx`。

- [ ] **Step 4: 运行确认通过**

Run: `KIT_TEST pmx_import`
Expected: `OK`。如果 `test_exports_in_showcase` 因“修改器”或“顶点无权重”失败，看报错定位：`_check_skins` 要求每个顶点权重和 > 0（`fit` 已保证），`_check_before_export` 只允许 `ARMATURE` 修改器。

- [ ] **Step 5: Commit**

```bash
git add packages/blender-kit/arena_kit/pmx_import.py packages/blender-kit/arena_kit/__init__.py packages/blender-kit/tests/test_pmx_import.py
git commit -m "feat(kit): kit.import_pmx 导入外部 PMX 为 showcase 蒙皮网格"
```

---

### Task 9: 装饰骨弹簧摆动离线烘焙

**Files:**
- Modify: `packages/blender-kit/arena_kit/decor.py`
- Modify: `packages/blender-kit/arena_kit/export.py`（`export()` 里 `finalize()` 之后调用）
- Modify: `packages/blender-kit/arena_kit/__init__.py`
- Test: `packages/blender-kit/tests/test_decor_bake.py`（新）

**Interfaces:**
- Consumes: `add_decor_chain`、`LOOPING`（Task 5），`pose._fcurves`（已有）。
- Produces: `kit.bake_decor_physics(dt=1/60) -> int`（烘焙了几个动作）；`export()` 在有装饰骨时自动调用，作者不用手动调。

- [ ] **Step 1: 写失败的测试**

`packages/blender-kit/tests/test_decor_bake.py`：

```python
import unittest

import bpy
from mathutils import Quaternion
import arena_kit as kit

HAIR = [(-0.05, 0.0, 1.70), (-0.12, 0.0, 1.55), (-0.15, 0.0, 1.40), (-0.16, 0.0, 1.25)]
STILL = [(1, {}), (40, {})]
MOVE = [(1, {}), (10, {'pelvis': {'loc': (0.25, 0.0, 0.0)}}, 'linear'), (40, {'pelvis': {'loc': (0.25, 0.0, 0.0)}})]


def setup(actions):
    kit.reset()
    obj = kit.new_fighter(None, rest_pose='a-pose', profile='showcase')
    kit.add_decor_chain('hair', 'head', HAIR)
    for name, length, keys in actions:
        kit.make_action(name, length, keys)
    return obj


def sample(obj, act, frame, bone='decor_hair_3'):
    obj.animation_data.action = bpy.data.actions[act]
    bpy.context.scene.frame_set(frame)
    pb = obj.pose.bones[bone]
    q, tail = pb.rotation_quaternion.copy(), pb.tail.copy()
    obj.animation_data.action = None
    return q, tail


class DecorBakeTest(unittest.TestCase):
    def test_still_action_stays_at_rest(self):
        obj = setup([('still', 40, STILL)])
        self.assertEqual(kit.bake_decor_physics(), 1)
        for f in (1, 20, 40):
            q, _ = sample(obj, 'still', f)
            self.assertLess(q.rotation_difference(Quaternion()).angle, 1e-4)

    def test_tip_lags_behind_motion(self):
        obj = setup([('move', 40, MOVE)])
        kit.bake_decor_physics()
        _, tip = sample(obj, 'move', 8)
        obj.animation_data.action = bpy.data.actions['move']
        bpy.context.scene.frame_set(8)
        shift = obj.pose.bones['pelvis'].head.x - obj.data.bones['pelvis'].head_local.x
        obj.animation_data.action = None
        self.assertLess(tip.x, HAIR[-1][0] + shift - 0.005)  # 向前移动时发梢落在后面

    def test_deterministic(self):
        obj = setup([('move', 40, MOVE)])
        kit.bake_decor_physics()
        a = [tuple(sample(obj, 'move', f)[0]) for f in range(1, 41)]
        obj = setup([('move', 40, MOVE)])
        kit.bake_decor_physics()
        b = [tuple(sample(obj, 'move', f)[0]) for f in range(1, 41)]
        self.assertEqual(a, b)

    def test_loop_seam(self):
        sway = [(1, {'chest': {'yaw': -20}}), (16, {'chest': {'yaw': 20}}), (31, {'chest': {'yaw': -20}})]
        obj = setup([('idle', 31, sway)])
        kit.bake_decor_physics()
        q1, _ = sample(obj, 'idle', 1)
        q2, _ = sample(obj, 'idle', 31)
        self.assertLess(q1.rotation_difference(q2).angle, 0.05)  # 循环动作首尾接得上（约 3°）

    def test_export_bakes_automatically(self):
        setup([('move', 40, MOVE)])
        import tempfile
        kit.export(tempfile.mkdtemp())
        fcs = [fc.data_path for fc in kit.pose._fcurves(bpy.data.actions['move'])]
        self.assertTrue(any('decor_hair_3' in p and 'rotation_quaternion' in p for p in fcs))
```

- [ ] **Step 2: 运行确认失败**

Run: `KIT_TEST decor_bake`
Expected: FAIL（`kit.bake_decor_physics` 不存在）

- [ ] **Step 3: 实现**

`packages/blender-kit/arena_kit/decor.py` 追加：

```python
def _chains(obj):
    """每条装饰链的骨骼列表（从挂在标准骨下的第一节开始），按名字排序。"""
    out = []
    for b in obj.data.bones:
        if b.name.startswith(DECOR_PREFIX) and not b.parent.name.startswith(DECOR_PREFIX):
            chain = [b]
            while True:
                kids = sorted((c for c in chain[-1].children if c.name.startswith(DECOR_PREFIX)), key=lambda c: c.name)
                if not kids:
                    break
                chain.append(kids[0])
            out.append(chain)
    return sorted(out, key=lambda c: c[0].name)


class _Spring:
    """一条链的质点弹簧：每个关节被拉向“刚性跟随”时的位置，再按骨长约束。半隐式欧拉，纯浮点，可复现。"""

    def __init__(self, obj, bones):
        self.bones = bones
        self.rest = [bones[0].head_local.copy()] + [b.tail_local.copy() for b in bones]
        self.length = [b.length for b in bones]
        pb = obj.pose.bones[bones[0].name]
        self.k, self.c, self.g = pb['arena_stiffness'], pb['arena_damping'], pb['arena_gravity']

    def reset(self, T):
        self.x = [T @ p for p in self.rest]
        self.v = [Vector() for _ in self.rest]

    def step(self, T, dt):
        target = [T @ p for p in self.rest]
        self.x[0] = target[0]
        for i in range(1, len(self.x)):
            a = (target[i] - self.x[i]) * self.k - self.v[i] * self.c + Vector((0.0, 0.0, -self.g))
            self.v[i] = self.v[i] + a * dt
            old = self.x[i].copy()
            d = self.x[i] + self.v[i] * dt - self.x[i - 1]
            self.x[i] = self.x[i - 1] + d.normalized() * self.length[i - 1] if d.length > 1e-9 else target[i]
            self.v[i] = (self.x[i] - old) / dt

    def local_rotations(self, T):
        """各节的 pose 局部四元数，约定同 pose.local_rotation：posed = 父骨增量 · r · rest。"""
        out, delta = {}, T.to_quaternion()
        for i, b in enumerate(self.bones):
            cur = delta @ (b.tail_local - b.head_local).normalized()
            s = cur.rotation_difference((self.x[i + 1] - self.x[i]).normalized())
            r = delta.inverted() @ s @ delta
            rest = b.matrix_local.to_quaternion()
            out[b.name] = rest.inverted() @ r @ rest
            delta = s @ delta
        return out


def _remove_decor_curves(act):
    """删掉动作里装饰骨的曲线（兼容旧 API 与 Blender 4.4+ 的分层动作，与 pose._fcurves 对称）。"""
    try:
        curves = act.fcurves
    except AttributeError:
        if not act.slots:
            return
        from bpy_extras import anim_utils
        curves = anim_utils.action_get_channelbag_for_slot(act, act.slots[0]).fcurves
    for fc in [fc for fc in curves if fc.data_path.startswith('pose.bones["%s' % DECOR_PREFIX)]:
        curves.remove(fc)


def bake_decor_physics(dt=1.0 / 60.0):
    """把每条装饰链的弹簧摆动烘焙进每个动作的关键帧（覆盖装饰骨原有曲线）。循环动作跑两遍取第二遍。返回烘焙的动作数。"""
    obj = armature()
    chains = _chains(obj)
    if not chains:
        return 0
    scene = bpy.context.scene
    ad = obj.animation_data or obj.animation_data_create()
    ad.use_nla = False
    count = 0
    for act in sorted(bpy.data.actions, key=lambda a: a.name):
        _remove_decor_curves(act)
        ad.action = act
        frames = list(range(int(act.frame_range[0]), int(act.frame_range[1]) + 1))
        anchors = {}
        for f in frames:
            scene.frame_set(f)
            anchors[f] = {c[0].parent.name: obj.pose.bones[c[0].parent.name].matrix @ c[0].parent.matrix_local.inverted() for c in chains}
        seq = frames * (2 if act.name in LOOPING else 1)
        keep_from = len(seq) - len(frames)
        result = {f: {} for f in frames}
        for chain in chains:
            anchor = chain[0].parent.name
            sim = _Spring(obj, chain)
            sim.reset(anchors[frames[0]][anchor])
            for i, f in enumerate(seq):
                sim.step(anchors[f][anchor], dt)
                if i >= keep_from:
                    result[f].update(sim.local_rotations(anchors[f][anchor]))
        last = {}
        for f in frames:
            for name in sorted(result[f]):
                q = result[f][name]
                if name in last and last[name].dot(q) < 0:
                    q = -q  # 保持四元数符号连续，免得插值绕远路
                last[name] = q
                pb = obj.pose.bones[name]
                pb.rotation_quaternion = q
                pb.keyframe_insert('rotation_quaternion', frame=f, group=name)
        count += 1
    ad.action = None
    return count
```

`export.py` 的 `export()` 里，`used = finalize()` 之后插入：

```python
    from .decor import bake_decor_physics
    bake_decor_physics()
```

`__init__.py` 的 decor 导入行改为 `from .decor import add_decor_chain, bake_decor_physics, decor_bones`。

- [ ] **Step 4: 运行确认通过**

Run: `KIT_TEST decor_bake && KIT_TEST decor && KIT_TEST export && KIT_TEST pmx_import`
Expected: 全部 `OK`。若 `test_loop_seam` 的角度超限，先检查 `LOOPING` 是否包含 `idle`、两遍是否真的取了第二遍；不要放宽阈值。

- [ ] **Step 5: 全量回归**

Run: `KIT_TEST`（全部 kit 测试）和 `pnpm test`
Expected: 全部通过

- [ ] **Step 6: Commit**

```bash
git add packages/blender-kit/arena_kit/decor.py packages/blender-kit/arena_kit/export.py packages/blender-kit/arena_kit/__init__.py packages/blender-kit/tests/test_decor_bake.py
git commit -m "feat(kit): 装饰骨弹簧摆动离线烘焙，导出时自动执行"
```

---

### Task 10: Claude showcase 角色与实机验收

**Files:**
- Create: `scripts/showcase-build.ts`
- Modify: `package.json`（加 `showcase:build` 脚本）
- Modify: `.gitignore`（加 `res/`）
- Create（不进 git）: `custom/claude-showcase/{asset/, build.py, manifest.json, moves.json, brain.js, DESIGN.md, custom.json}`
- Create: `docs/eval/2026-12-11-showcase-claude.md`（验收记录）
- Modify: `docs/project-memory/README.md`

**Interfaces:**
- Consumes: 前 9 个任务的全部能力；`containerBuilder`（`packages/agent-kit/src/container.ts`）、`packHashOf`（`@arena/harness`）、`prepareCustom`（`apps/arena/scripts/custom-prepare.ts`，只认有 `custom.json` 的目录）。

- [ ] **Step 1: 仓库卫生与容器构建脚本**

`.gitignore` 末尾加一行 `res/`。

`scripts/showcase-build.ts`：

```ts
// 用构建镜像（断网、可复现）构建一个角色目录：pnpm showcase:build custom/claude-showcase
import { resolve } from 'node:path';
import { containerBuilder } from '../packages/agent-kit/src/container';

const dir = process.argv[2];
if (!dir) { console.error('用法：pnpm showcase:build <角色目录>'); process.exit(2); }
const r = await containerBuilder({ timeoutMs: 1_800_000 })(resolve(dir));
for (const e of r.errors) console.log(`✗ ${e.path}: ${JSON.stringify(e.actual)}（允许：${e.allowed}）`);
for (const h of r.hints ?? []) console.log(`提示：${h}`);
console.log(r.ok ? `✓ 构建通过：${r.outDir}` : `✗ 构建失败：${r.outDir}`);
process.exit(r.ok ? 0 : 1);
```

`package.json` 的 `scripts` 加 `"showcase:build": "tsx scripts/showcase-build.ts",`。

Run: `git status --short res/`
Expected: 无输出（`res/` 已忽略）

- [ ] **Step 2: 重建构建镜像**

Run: `pnpm docker:image`
Expected: 镜像 `arena-build:4.5.10` 重建成功（包含 Task 1–9 的 `packages/` 改动）

- [ ] **Step 3: 建角色目录**

```bash
mkdir -p custom/claude-showcase/asset
cp -r res/Claude_by_SheepyLord_3f4a3bf51cdb7833822d2c6e73f8fd1e/Claude/{Claude.pmx,textures,PBR,readme.txt,claude.md} custom/claude-showcase/asset/
cp custom/thunder-fang/moves.json custom/thunder-fang/brain.js custom/claude-showcase/
```

`custom/claude-showcase/manifest.json`：

```json
{ "specVersion": "0.3", "name": "Claude", "visualProfile": "showcase", "restPose": "a-pose" }
```

`custom/claude-showcase/build.py`：从 `custom/thunder-fang/build.py` 复制，然后：
1. 删掉所有建外形的代码（`kit.add_part`、`kit.make_part`、`kit.texture`、`kit.material`、`kit.add_sleeve`、`kit.add_skirt` 等调用及只为它们服务的辅助函数），**保留**名字以 `projectile_` 开头的飞行道具原型部件，以及全部 `kit.make_action` / `kit.legs` / 姿势函数。
2. 在文件开头（注释之后）加：

```python
# Claude（showcase 定制角色）：外部 PMX 模型 + 自制动作。模型许可证 CC BY-NC-SA 4.0（asset/readme.txt），不可商用。
import os

kit.import_pmx(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'asset', 'Claude.pmx'))
```

不复制 thunder-fang 的 `fx.json`（它引用的材质名在这里不存在）。

`custom/claude-showcase/DESIGN.md`：写明模型来源与许可证、骨骼映射报告摘要（从 Step 4 构建日志的 `ARENA_PMX_REPORT` 摘取）、动作沿用 thunder-fang 的第一版。

- [ ] **Step 4: 构建**

Run: `pnpm showcase:build custom/claude-showcase`
Expected: `✓ 构建通过`。常见失败与处理：
- `fighter.glb#textures` 张数超 24：把 `kit.import_pmx(..., pbr=('normal', 'orm'))` 去掉 `emissive` 重试，并在验收记录里写明。
- `fighter.glb#bounds.width`：说明有网格只挂躯干却伸得很宽（如大裙摆没被识别成装饰链），看报告的 `rigid` 列表，适当调大 `max_decor` 或 `segments`。
- 容器超时或内存不足（`--memory 4g`）：记录耗时与峰值，先用 `max_texture=1024` 跑通，再在验收记录里写下 2048 的实测结果。

- [ ] **Step 5: 登记为定制作品**

`custom/claude-showcase/custom.json`（`packHash` 用命令算）：

Run: `pnpm --filter @arena/eval exec tsx -e "import { packHashOf } from '@arena/harness'; console.log(packHashOf(process.argv[1]))" "$(pwd -W)/custom/claude-showcase"`

```json
{
  "kind": "custom", "id": "claude-showcase", "name": "Claude", "fighterId": "claude-showcase",
  "host": "manual", "model": "manual", "orderHash": "", "packHash": "<上一条命令的输出>", "submissionHash": "",
  "engine": null, "imageId": null, "manual": true, "usage": null, "wallMs": 0, "finishedAt": "2026-12-11T00:00:00.000Z"
}
```

Run: `pnpm arena:prepare`
Expected: 输出里 `定制角色 N 个：…、claude-showcase`

- [ ] **Step 6: 实机验收（浏览器）**

启动 `pnpm arena`（用 `preview_start`，不要用 Bash 起服务），在对战台选 Claude 对 thunder-fang 观战一场，逐项记录到 `docs/eval/2026-12-11-showcase-claude.md`：
1. GLB 体积、页面加载耗时（`read_network_requests` 看 `fighter.glb`）。
2. 双人同屏帧率：`javascript_tool` 里用 `requestAnimationFrame` 采 5 秒平均。
3. 截图：站姿、出拳（5H）、踢腿、跳跃、受击、倒地；看肩部、腋下、裆部、裙摆的变形与穿模。
4. 头发、裙摆的惯性摆动观感；`idle` 循环接缝是否跳动。
5. 描边（`applyOutline`）和 PBR（金属件、丝绸）在竞技场光照下的效果；眼睛高光是否发光过度。
6. 贴图 alpha：睫毛、发梢是否有锯齿或排序错误（Task 8 选的是 MASK）。

每项写“现象 / 判断 / 下一步”；跑不通的项写明原因，不要跳过。

- [ ] **Step 7: 项目记忆**

`docs/project-memory/README.md` 里“做外部高精模型角色”那一条（规划时已写入）末尾追加：

```markdown
容器构建用 `pnpm showcase:build <目录>`，改了 `packages/` 先 `pnpm docker:image`。首个样本的验收结论见 [showcase-claude 验收](../eval/2026-12-11-showcase-claude.md)。
```

再把验收中确认的排错经验（现象、根因、修复、验证方式）按项目记忆规则补进同一条或新条目。

- [ ] **Step 8: Commit**

```bash
git add .gitignore package.json scripts/showcase-build.ts docs/eval/2026-12-11-showcase-claude.md docs/project-memory/README.md
git commit -m "feat: showcase 容器构建脚本，Claude 外部模型角色验收记录"
```

（`custom/claude-showcase/` 与 `res/` 不提交。）
