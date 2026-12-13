# S6 造角题的参考边界与接入建议

2026-12-12 · 用户已确认材料边界。生成工具已接入，工具默认仍为 v1。**2026-12-13 用户决定 S6 使用 v2 骨架**，骨架版本改由战役配置指定，见 [S6 开赛前准备计划](../superpowers/plans/2026-12-13-s6-launch-prep.md)。**2026-12-13 冻结前验收已完成**（记录见 §4 末“冻结前验收记录”）。付费小样本试生成与赛季冻结待安排。

**现有版本已经给模型的材料和工具全部保留。S6 新增能力提供接口说明，不附现成作品或具体制作方案。** 这条限制只适用于新增内容。保留原来的制作起点，方便比较不同版本的表现，也让模型自己决定如何把新能力用在角色上。

## 1. 以现有生成环境为基线

以本次接入前同类造角题实际可用的内容为准。原来通过哪个入口拿到、能拿到多少，S6 都保持一致。无需把旧示例改写为 v2 教程，也不扩大原有文件权限。

| 现有入口 | 原样保留的内容 |
|---|---|
| [SKILL.md](../../packages/agent-kit/SKILL.md) 与任务说明 | 现有制作流程、阅读顺序、示例引用和提示 |
| `arena_get_spec` | 全部已有分节。包括 `examples` 中 ember-monk 的动作脚本与特效文件、`motion` 的辅助代码、`looks` 的布衣和硬甲、`fx` 的风格范例、机制示例和 AI 接口材料 |
| [角色脚手架](../../packages/agent-kit/template) | 默认人偶、四个普通技及其动作、数值和配套文件。继续支持原有的首次构建流程 |
| 名单、对练与预览 | 已有陪练、示例角色、名单摘要、练习池、自己的预览、战报和反馈，沿用原有可见范围 |
| 制作与报名 | 原有函数、默认值、通用动作回退、校验、构建和报名流程。旧角色继续按原版本加载 |

## 2. 新增能力向模型公开到哪一步

新接口说明应回答用途、签名、参数含义、默认值、单位、返回值、前置条件、限制和报错。保留函数本身的实际能力，包括组合函数和可选参数。**接口默认值照实说明，角色设计参数由模型自行选择。**

| 新增能力 | 向模型说明 | 本轮不新增的参考 |
|---|---|---|
| v2 骨架 | 新骨名、父子关系、坐标、旋转轴、活动上限和兼容条件 | 绯狐的模型、绑定文件、制作脚本、截图和视频 |
| 发力链 | `power_chain`、可用骨链、到达帧、间隔、收招和有效帧约束 | 直拳、回旋踢、突进重击的完整代码、逐帧姿势和调参步骤 |
| 支撑与转身 | `legs` 的抬跟参数、前掌锁定、接触点与漂移的定义 | 样板的支撑时段、转髋角度组合和动作拆解 |
| 跳跃与落地 | 起跳、蹬伸、收腿、缓冲、`jump_keys`、`landing_keys` 的接口，以及播放层的帧数约定 | 现成跳跃片段、空中招式衔接脚本或逐步教程 |
| 站姿与移动 | `stance_profile`、`idle_keys`、`walk_keys`、`block_keys` 的可调项和输入输出 | 三套样板的参数表、命名预设、整套动作生成脚本 |
| 动作诊断 | 作品自身的错误位置、关节、帧号、测量结果与规则阈值 | 从内部样板提取的替换姿势、推荐数值和可直接套用的修复脚本 |

例如，说明 `arrive` 表示链尾到达帧、`lag` 以帧计、`active` 用于检查出招时序。具体角色何时蓄力、哪一帧出拳、各关节转多少度，由模型决定。新增造型、特效等能力也按同一原则处理。

## 3. 接入 S6 的最小改动

1. **复用 MCP。** 保持工具名、调用参数、旧说明入口和脚手架不变。通过现有 `arena_get_spec` 补充新能力，无需增设角色生成、套用预设或读取样板的工具。若需要提高可发现性，只在 S6 任务附加简短的能力索引，沿用现有 SKILL 正文。
2. **补齐接口文档。** [spec-sections.ts](../../packages/agent-kit/src/spec-sections.ts) 的 `kit` 会自动提取 Python 签名和文档字符串，已能列出部分新函数。先核对真实响应，只补缺项，避免重复注入。现有 `skeleton` 保留 v1 说明，S6 在同一入口明确标注当前启用版本并追加 v2 差异。旧版章节继续可查。`skeleton` 分节在 v2 运行中同时读取 `skeleton.json` 和 `skeleton-v2.json` 并按数据生成标题。活动上限要写出具体数值：锁骨 pitch/yaw 各 ±15°、roll 为 0；前脚掌 pitch −10°～40°。这些数值应与 [visual.ts](../../packages/bake/src/visual.ts) 的 `jointError` 同源，最好由分节直接读取，避免文档与校验分叉。
3. **对齐工具运行环境。** 由 S6 运行配置统一选择骨架，确保常驻 Blender、构建、预览和报名重建使用同一版本。`skeleton_data.py` 在模块导入时只读一次 `ARENA_SKELETON`，常驻 Blender 导入 `arena_kit` 后无法切换。因此开关必须在启动进程时注入：容器会话通过 [blender-session.ts](../../packages/agent-kit/src/blender-session.ts) 的 `docker -e`，本机会话与构建通过 `blenderEnv` / [build.ts](../../packages/bake/src/build.ts) 的启动环境。不依赖模型在脚本里自行设置。TS 烘焙侧按是否存在锁骨、前脚掌节点自动识别 v1/v2，不读该变量。旧任务的默认配置保持不变。验证旧脚手架和既有示例能直接使用，不要求作者重写旧脚本。
4. **只隔离新增成品。** Blender 会话把整个 `packages/blender-kit/` 只读挂到 `/kit`，模型在常驻 Blender 里运行的 Python 能读取其中任意文件。bind mount 无法排除单个文件。构建镜像的 `COPY packages ./packages` 同样会带入全部文件，构建时以 `docker/build/Dockerfile.dockerignore` 为准，根目录 `.dockerignore` 仅作兜底。因此：
   - 把 P1-B 新增的 `examples/p1b_motion.py`、`examples/p1b_styles.py` 移出 `blender-kit/`，放入测试夹具目录（如 `packages/bake/test/fixtures/p1b/`）。同步修改 `motion-v2.test.ts` 的引用路径。
   - 新增 `.dockerignore` 兜底，排除测试夹具与 `custom/`。
   - 旧材料 `examples/v09_actions.py` 与 ember-monk 留在原处，保留旧示例目录及既有访问方式，不整目录排除。
   - 绯狐继续留在已被 `.gitignore` 忽略的本地定制角色区（`custom/`、`apps/arena/public/custom/`）。
   - 内部样板只用于回归测试，不出现在新增模型材料里。

## 4. 接入与验收记录

**2026-12-13 起，战役的骨架版本由战役配置的 `skeleton` 字段决定**（如 `eval/campaigns/s6-trial.json` 写 `"skeleton": "arena-humanoid-2"`），`pnpm eval campaign` 开跑前据此设定本进程的 `ARENA_SKELETON`，并记进每次尝试的 `attempt.json`。跑战役时**不要手动设这个环境变量**：配置没写骨架而环境设了 v2、或两者不一致，都会直接报错；续跑时已有尝试的骨架与配置不同也会报错。手动设 `ARENA_SKELETON` 只用于战役之外的单次运行（`custom` 下单、`agent-kit run` 等），这些入口不做骨架检查。切换版本要新开 MCP 和 Blender 会话。不要在角色脚本中切换。该选择不启用新平衡规则。

- 2026-12-12 对照了 14 个工具描述、13 个分节、默认任务、SKILL 和脚手架。默认仅更新 kit，v2 另更新 skeleton。接入前后快照保存在本机 `docs/project-memory/local/s6-generation-1212/`，不随仓库分发，不作为正式赛季冻结包。
- 同一四招模板在两版均通过本机对练和报名。重建 Docker 镜像后，两版分别完成容器构建、8 张预览及干净目录报名重建。断网会话检查了挂载和镜像文件，保留旧示例，排除新增样板。回归见 [agent-flow](../../packages/agent-kit/test/integration/agent-flow.test.ts) 和 [blender-container](../../packages/agent-kit/test/integration/blender-container.test.ts)。
- ember-monk 的脚本和特效两版均可导出，frames.json 仅 glbHash 不同。未在 examples 分节提供的旧 moves.json 按现行 bal-5 校验，两个版本都有相同问题，5SP 前摇 20 帧低于 21 帧，对空上升 1200 超过 1000，总预算 1222 超过 1000。保留原文件，不将其视为现行合规报名包。
- 付费小样本试生成与 rules-0.9 / bal-6 同批冻结尚未执行，须先确定样本、费用和对照条件。

### 冻结前验收记录（2026-12-13，v2）

- **旧内容对照。** 在 `ARENA_SKELETON=arena-humanoid-2` 与未设置两种环境下重新导出 14 个工具描述和 13 个分节，与 12-12 快照对比。工具描述、TASK、SKILL 和其余分节不变。相对 12-12 接入后快照，只有 rules（版本号 rules-0.9 与规则要点）、blocks（一句“取自当前生效的平衡版本”的版本行）、balance（bal-6 改动说明、限值与 K1 体型系数）三处变化，v1、v2 相同。相对接入前快照，v2 另有 skeleton 的 v2 差异表和 kit 的新函数及参数范围说明。
- **新增材料审查。** 逐个读了 kit 分节中 `chain`、`locomotion`、`legs`、`pose` 新增函数的 docstring。只写参数含义、单位、取值范围和报错条件，没有风格名、成组推荐值或角色比喻。修正一处旧说明：`scale_skeleton` 原写“默认使用当前环境选择的 v1 骨架”，在 v2 下不实，改为“默认使用当前环境选择的骨架（未设置时为 v1）”。容器 `/kit` 挂载整个 `packages/blender-kit`，其中 `tests/` 下 12-12 新增的 `test_chain.py`、`test_locomotion.py`、`test_legs.py` 只有单元测试输入，不含风格标签或成品动作，保留。
- **新能力可用。** 在容器构建模式、v2 环境下，从默认脚手架改用 `power_chain` 生成 5L，用 `stance_profile` + `idle_keys` 生成待机，用 `jump_keys` + `landing_keys` 生成跳跃。构建通过（anim.json 为 arena-humanoid-2），预览出图，报名后在干净目录重建，frames.json（去掉 glbHash）与工作区构建及报名构建三者一致。锁骨越界报 `move_5L 第 8 帧：clavicle_R 要求 pitch/yaw 在 ±15° 内，roll 为 0`；前脚掌越界报 `move_2L 第 14 帧：toe_R 要求 pitch 在 -10..40° 内，yaw/roll 为 0`。默认模板的 v1、v2 两条完整流程见 [agent-flow](../../packages/agent-kit/test/integration/agent-flow.test.ts)，本次重跑通过。
- **容器可见文件。** 重建 `arena-build:4.5.10` 后，[blender-container](../../packages/agent-kit/test/integration/blender-container.test.ts) 的 v2 会话检查通过：`/kit` 与 `/arena/packages` 下没有 `p1b_*`、`test/fixtures`、`custom/`。另在断网容器里全盘查找，同样没有这三类文件（只剩各包原有的 `test/fixtures.ts` 辅助模块和第三方依赖自带的夹具）。

## 5. 冻结前验收

- **旧内容对照。** 保存接入前的任务、工具描述、MCP 逐节响应和脚手架快照。对照检查旧分节仍可获取、旧示例内容完整、四招及数值未变、名单和反馈没有缩水。对需要标明当前版本的字段单独核对。
- **新能力可用。** 从同一个原有脚手架分别跑旧流程和启用 v2 的流程。验证新接口可查、可调用，预览、构建与报名重建一致。用内部样板测功能，模型工作区只接收接口说明。构造一次 Python 用 v1、产物含 v2 节点（或反之）的错配，确认报错能指出骨骼名和允许范围。
- **容器可见文件。** 在 S6 配置启动的会话里列出 `/kit` 与构建镜像中的文件，确认不含 `p1b_*`、测试夹具和 `custom/`。
- **新增材料审查。** 只审查相对基线新增的内容，包括自动提取的文档、工具返回值和容器可见文件。检查是否带入成品、成套参数或跨章节可直接拼装的制作步骤。原有范例不列为问题。重点是 `arena_get_spec kit` 的实际返回：它原样输出 `chain.py`、`locomotion.py` 等全部公开函数的 docstring。逐个函数检查是否出现风格名、示例数值组合或“像某角色”的描述。签名默认值照实保留，但 docstring 不再额外给出成组的推荐值。
- **试生成。** 沿用[路线图](2026-12-12-s6-roadmap.md)的小样本计划。固定旧参考、脚手架、预算和陪练，观察构建成功率、动作辨识度与模型间差异。接口误用优先补充定义和错误定位，不删旧参考，不强制调用新函数，不按调用次数加分。若与路线图小样本合并，先确认两边的规则版本、预算和陪练一致；否则生成边界与平衡改动的影响无法区分。
- **冻结时机。** 任务说明、SKILL、MCP 逐节响应快照与 rules-0.9 / bal-6 同批冻结，冻结后改动需重新做旧内容对照。
