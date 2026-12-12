# 表现力上限试验：A-Pose、装饰骨架与高精视觉档位设计

> 日期：2026-12-11  
> 状态：已确认（2026-12-11），实施计划见 [2026-12-11-showcase-rig.md](../superpowers/plans/2026-12-11-showcase-rig.md)  
> 相关文档：[生成角色的战斗表现力评估](../eval/2026-12-03-fighter-expressiveness.md) · [定制角色设计](2026-12-06-custom-fighters-design.md) · [外形工具设计](2026-12-05-s3-appearance-tools-design.md)

## 1. 背景与目标

当前竞技场的角色规范（26 根标准骨、垂手 Rest Pose、20,000 三角面、4 张贴图）面向 AI 从零生成的程序化角色，强调公平性、轻量包体与自动验收。

本次升级的目的不是替换现有正式赛规则，而是**探索当前格斗引擎的视觉与动作表现力上限**：
- 引入外部高精二次元角色模型（首个验证样本为 `res/.../Claude.pmx`，以及后续成套 AI 娘角色），在保留其高质量外形与 PBR 质感的前提下，接入本项目的骨骼驱动与动作系统，由项目自身的骨架来算动作并参与实机对战。
- 将原本作为后备计划的**装饰骨架（头发、飘带、裙摆等附属骨）**、**A-Pose 静止姿态**和**高精视觉预算**沉淀为规范的底层能力，保持对历史赛季作品与回放的 100% 兼容。

---

## 2. 现状与瓶颈核查

基于当前代码与首个外部模型样本 `Claude.pmx` 的实测数据，核心约束集中在 `packages/blender-kit` 与 `packages/bake`（`packages/render` 的 Babylon.js 渲染器与 `packages/sim` 模拟器本身不限制面数、装饰骨或 Rest Pose）：

| 维度 | 当前规范 / 代码现状 | 外部高精样本（`Claude.pmx`） | 主要瓶颈 |
| --- | --- | --- | --- |
| 骨架定义 | `arena-humanoid-1`，26 根核心骨 + 可选 `wings`/`tail`（[skeleton.json](../../packages/blender-kit/skeleton.json)） | 标准 MMD 骨架，共 **849 根骨**（含大量裙摆、腰饰、胸饰、头发、手指骨） | `checkSkin` 禁止非标准骨骼，无法保留飘带/头发/裙摆动态 |
| 静止姿态 | 双臂垂直下垂、双腿竖直；`checkVisual` 校验静止骨位误差 `≤ 2 mm` | **A-Pose**（双臂外展约 40°，双腿微外八），身高约 1.67 m | 强行压成垂手会导致肩部/腋下/袖口变形；直接改骨架会影响旧作品和 `pose.py` 旋转轴 |
| 三角面数 | 上限 **20,000**（[export.py](../../packages/blender-kit/arena_kit/export.py) / [visual.ts](../../packages/bake/src/visual.ts)） | **103,317** 三角面（75,474 顶点） | 强减 80% 面数会明显损伤二次元脸部与服饰轮廓，看不到真实上限 |
| 贴图与材质 | 上限 **4 张**、单张 **≤ 2048²** | **8 张底色图**（最高 4096²）+ **24 张 PBR 图**（normal / orm / roughness / metallic） | 强压 4 张图集增加制作成本并损失材质精度 |

---

## 3. 装饰骨架设计（`decor_*` 附属骨体系）

### 3.1 骨架分层与命名约定
将角色骨架划分为两层：
1. **战斗标准骨（Combat Rig）**：现有 26 根核心骨 + 可选 `wings`/`tail`。
   - 负责动作主干、受击框、攻击圆采样和静止骨位校验。
2. **装饰附属骨（Decor Rig）**：所有以 `decor_` 为前缀的自定义骨骼（如 `decor_hair_L1`、`decor_skirt_F1`、`decor_ribbon_1`）。
   - 允许挂在任意战斗标准骨（如 `head`、`chest`、`pelvis`、`thigh_L/R`）下形成任意多条骨链。
   - 不要求固定的静止坐标或骨长，由模型自身外形决定。

### 3.2 校验与公平性边界
- **判定隔离**：[moves.ts](../../packages/bake/src/moves.ts) 继续只允许标准骨作为 `attackParts` 与 `projectile.from`，装饰骨**永不参与攻击判定或飞行道具挂点**。
- **蒙皮放行**：[visual.ts](../../packages/bake/src/visual.ts) 的 `checkSkin` 与 [export.py](../../packages/blender-kit/arena_kit/export.py) 的 `_check_skins` 允许顶点组绑定到 `standardJoints ∪ decorJoints`，仍保持每顶点最多 4 根骨骼影响、权重归一化。
- **包围盒与躯干判定**：`torso`（躯干主体）检测仍只看 `pelvis`/`spine`/`chest` 标准骨；仅加权在 `decor_*`（或 `wings`/`tail`）上的网格不计入身体受击包围盒，避免长飘带/裙摆撑大包围盒导致校验失败。
- **WebGL 骨骼数上限**：单角色 `decor_*` 骨骼上限设为 **64~96 根**（总关节数控制在 WebGL2 硬件蒙皮安全范围内）。导入像 `Claude.pmx` 这样 849 根骨的外部模型时，每条发束/裙摆/飘带抽稀为 **3~4 节**装饰骨，其余细碎末梢骨权重折叠回对应父骨。

### 3.3 装饰骨驱动方案
- **首期推荐：Blender 导出前离线惯性/弹簧烘焙（Secondary Motion Bake）**
  - 在 `arena_kit` 中提供通用后处理函数 `bake_decor_physics(action, ...)`：在 60 fps 下读取每条 `decor_*` 链根部父骨的线速度与角速度，用二阶弹簧 + 阻尼解算各节装饰骨的滞后摆动与回弹，直接写入动作的关键帧曲线。
  - **优点**：100% 确定性（快进、倒放、逐帧步进回放完全一致），渲染端零改动，出拳、冲刺、受击、落地即可自动产生自然的飘动与回弹。
- **后续可选：Babylon.js 渲染端实时 SpringBone**
  - 作为视觉增强选项，但需额外处理回放跳转/倒放时的物理状态复位。

---

## 4. 静止姿态升级为 A-Pose

### 4.1 骨架版本化（保持历史兼容）
不能直接覆写 `arena-humanoid-1`，否则旧工作区重烘焙与黄金样本 `blender-kit/tests/body-fixture.json` 会全部失效。
- 保留 `arena-humanoid-1`（垂手站姿）作为默认版本，历史作品、锚点、练习池不受任何影响。
- 新增 `arena-humanoid-2`（或在 `manifest.json` 的 `body` 中显式声明 `"restPose": "a-pose"`）：
  - **双臂外展 40°**（与 MMD / VRoid / Mixamo 生态高度一致，外部模型导入后肩部与袖口几乎无挤压扭曲）。
  - **双腿保持竖直平行**：[legs.py](../../packages/blender-kit/arena_kit/legs.py) 的锁地反解是纯 2D 侧视平面（X-Z）解算，保持双腿竖直可 100% 复用现有腿部 IK；外部模型微外八的双腿导入时仅需微调 3°~5° 即可对齐。

### 4.2 修复 `pose.py` 的旋转语义
- 现状问题：[pose.py](../../packages/blender-kit/arena_kit/pose.py) 中 `_pitch_axis(bone)` 使用 `d.cross(FORWARD)`。当 `upperArm_L/R` 外展 40° 后，`d.cross(FORWARD)` 会随之倾斜 40°，导致写 `upperArm_L={'pitch': 90}` 时拳头不是水平向前挥出，而是斜向内上方劈出。
- 修复方案：
  - 对 A-Pose 骨架的四肢骨骼，`pitch` 统一绕角色水平侧轴（`-Y`，正值末端向前摆），新增或明确 `abduct` / 外展角绕前后轴（`+X` 抬臂/夹臂），`roll` 绕骨骼自身轴向自转。
  - 为 [defaults.py](../../packages/blender-kit/arena_kit/defaults.py) 的通用默认动作（`idle` / `walk_f` / `crouch` / `block` 等）做 A-Pose 自动补偿（例如手臂默认内收补偿角），确保 A-Pose 角色套用默认动作时姿态同样自然。

---

## 5. 分级视觉档位（Visual Profile）

为兼顾正式赛的轻量与公平，同时放开高精上限试验，在 `blender-kit` 和 `bake` 中引入视觉档位配置（如 `manifest.json` 中的 `"visualProfile": "standard" | "showcase"`）：

| 档位 | 适用范围 | 三角面上限 | 贴图数量上限 | 单图尺寸上限 | 装饰骨上限 |
| --- | --- | --- | --- | --- | --- |
| `standard`（默认） | 正式赛季作品、锚点、练习池 | 20,000 | 4 张 | 2048² | 0（未来视效果决定是否开放） |
| `showcase` | 外部高精模型、表现力上限试验、定制角色 | **120,000** | **24 张** | **4096²**（导入默认建议压到 2048² 兼顾加载速度） | **64~96 根** |

- `packages/bake/test/visual-limits-sync.test.ts` 同步校验 `export.py` 与 `visual.ts` 的两套档位参数一致。
- 正式赛报名、练习池构建、赛季发布校验继续强制要求 `standard` 档位（与定制角色不进正式赛的既有约定保持一致）。

---

## 6. 外部模型接入流水线（以 `Claude.pmx` 为首个验证样本）

规范升级后，新增一个通用的外部 PMX 导入/转换脚本（放在 `packages/blender-kit` 或独立工具脚本中），流程如下：

1. **解析与导入**：读取 `.pmx` 几何、材质、UV、849 根骨骼与顶点权重。
2. **骨骼映射与抽稀**：
   - 将 MMD 26 根标准人形骨映射到 `arena-humanoid-2`（A-Pose）；
   - 将手指骨权重合并回 `hand_L/R`；
   - 从前发、后发、主裙摆、腰饰中按链条长度挑选核心装饰骨，每条链抽稀为 3~4 节并重命名为 `decor_*`（总数控制在 ~40~60 根），其余细碎辅助骨权重向上折叠到最近保留父骨；
   - 限制每顶点最多 4 个权重并重新归一化。
3. **姿态与比例对齐**：按身高缩放（`Claude.pmx` 约 1.67 m → 对齐标准身高），微调手臂角度与腿部外八角并烘焙到 `arena-humanoid-2` 的静止姿态。
4. **PBR 材质与贴图挂载**：自动连接 `textures/` 底色图与 `PBR/` 下的 `normal`、`orm`（或 `metallic` + `roughness`），提供可选分辨率缩放参数（默认将 4096² 压到 2048² 控制单角色 GLB 体积与网页加载时间）。
5. **动作编排与惯性烘焙**：使用 `arena_kit`（含 `legs.py` 锁地 IK）编写格斗动作，再运行 `bake_decor_physics` 自动生成头发/裙摆/飘带的跟随动画。
6. **实机对战验收**：通过 `bake` 输出 `fighter.glb` / `moves.json` / `frames.json`，导入网页竞技场，重点验收：
   - 双人同屏 60 fps 帧率与加载耗时；
   - 出拳、踢腿、跳跃、受击时的肩部/跨部/裙摆变形质量；
   - `decor_*` 飘带/头发惯性回弹的观感；
   - 在竞技场光影与描边（`look.ts` / `applyOutline`）下的整体画面上限。

---

## 7. 涉及改动的代码模块（实施清单）

1. **骨架与姿态（`packages/blender-kit`）**
   - `skeleton.json` / `arena_kit/skeleton.py` / `arena_kit/body.py`：新增 `arena-humanoid-2`（A-Pose）定义与缩放支持。
   - `arena_kit/pose.py` & `arena_kit/defaults.py`：修复 A-Pose 下 `pitch` 旋转轴与默认动作姿态补偿。
   - `arena_kit/export.py`：支持 `visualProfile` 档位检查、`decor_*` 蒙皮放行与数量上限校验。
   - 新增装饰骨离线惯性烘焙模块（如 `arena_kit/decor.py`）与 PMX 导入转换工具脚本。
2. **烘焙与校验（`packages/bake` & `packages/spec`）**
   - `packages/spec`：`manifest.json` schema 增加可选 `visualProfile` 与 `restPose`（缺省为 `standard` + 垂手，向后兼容）。
   - `packages/bake/src/skeleton.ts` / `body-skeleton.ts` / `visual.ts`：同步支持 `arena-humanoid-2`、`showcase` 档位限额、`decor_*` 骨骼放行与包围盒隔离。
   - `packages/bake/test/visual-limits-sync.test.ts` 及相关单测更新。
3. **渲染端（`packages/render`）**
   - 预计无需结构改动；实机验证后按需微调高面数二次元模型的描边粗细与 PBR 金属度/粗糙度表现。

---

## 8. 已确认的设计决策（用户，2026-12-11）

| 问题 | 决定 | 原因 |
|---|---|---|
| A-Pose 腿部 | 双臂外展 40°，双腿保持竖直 | `legs.py` 的侧视平面锁地反解原样复用；外部模型的微外八在导入拟合时对齐 |
| 装饰骨驱动 | 首期在 Blender 导出前离线弹簧烘焙，写进动作关键帧 | 确定性，快进、倒放、逐帧回放一致，渲染端零改动；实时 SpringBone 以后再说 |
| 视觉档位 | `standard`（正式赛不变）+ `showcase`（12 万面 / 24 张贴图 / 4096² / 96 根装饰骨），`showcase` 只给定制角色 | 正式赛的轻量和公平不受影响 |

### 8.1 实施时对 §4.2 的调整

不新增 `abduct` 旋转键，也不给默认动作逐个补外展角。A-Pose 只当蒙皮用的静止姿态：`pose.py` 对 A-Pose 骨架的手臂链先乘一个“收回垂手”的补偿旋转 C，再套原有的 `pitch / yaw / roll` 语义（上臂 `r = r_std · C`，前臂、手、武器 `r = C⁻¹ · r_std · C`）。于是同一组姿势键在垂手骨架和 A-Pose 骨架上得到相同的骨骼世界位置，默认动作、`legs.py`、攻击判定采样都不用改。

### 8.2 字段位置

`restPose` 和 `visualProfile` 放在 `manifest.json` 顶层，不放进 `body`：`body` 会写进 `frames.json`、影响模拟器和角色包哈希，而静止姿态和视觉档位不改变任何判定。`restPose: "a-pose"` 要求 `visualProfile: "showcase"`。

### 8.3 PMX 导入

不依赖 `mmd_tools`，在 `arena_kit` 里自写纯 Python 的 PMX 解析和重绑定：构建镜像断网、要求逐字节可复现，第三方插件的版本和行为不好锁定。模型文件放在定制作品目录里（不进 git），构建时由 `build.py` 调用 `kit.import_pmx` 导入。外部模型的许可证（`Claude.pmx` 是 CC BY-NC-SA 4.0）不允许商用，所以 `showcase` 角色不进 CrazyGames 版，也不随开源发布。
