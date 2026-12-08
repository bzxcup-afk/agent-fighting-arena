# AI 格斗项目记忆

这里按主题保存跨会话需要复用的项目知识。新增主题文档后，在本页添加链接，并说明什么时候需要阅读。

## 项目入口

- 修改网页语言选择、界面翻译或新增可见文案时，查阅[竞技场网页中英双语](../specs/2026-12-07-arena-bilingual-ui.md)。

- 制作 AI 格斗系列短视频、调用 Google Flow（`Omni 1.2 Flash`）或用本机 Breeze TTS 2 统一配音时，查阅[视频制作与角色音色长期约定](local/video-production.md)与机读配置 [voice-profiles.json](../../videos/voice-profiles.json)。两者都是本机文件，不进仓库：`docs/project-memory/local/` 已加入 `.gitignore`，用来放含本机路径、硬件配置的记忆。

- 新增战斗背景、替换擂台或设计场景题时，先跑 `pnpm --filter @arena/app check-stages`，环境粒子写入 `stages/<id>/ambient.json`。场景离线导出 GLB，由宿主统一控制相机与角色光照。[模块化战斗场景设计](../specs/2026-12-03-modular-stages.md)

- 规划角色生成工具、动作预览或骨架扩展时，查阅[生成角色的战斗表现力评估](../eval/2026-12-03-fighter-expressiveness.md)，其中记录了现有限制和下一批对照试验建议。

- 跑付费战役（尤其 grok）之前，查阅[跑付费战役前的检查](campaign-runs.md)：改了 `packages/` 必须重建构建镜像，以及省额度的做法。
- 准备开源、上线网站或设计让外部玩家报名参赛时，查阅[开源与公开报名](open-source.md)。
- 规划或开工 S3 的任何一项（rules-0.6、bal-3、外形工具、渲染补强、提示词改动）前，查阅 [S3 赛季计划](../specs/2026-12-07-s3-season-plan.md)：P0/P1/P2 范围与实施顺序（2026-12-07 用户确认）。规则、平衡、提示词改动打包成一次发布，提示词只变一次。翅膀、尾巴在代码里一直不收费，S2 没人用是因为题面劝阻；S3 只放宽措辞，不加扣点。R2 bal-3 飞行道具按 `hits × damage` 计价、半径计费，最小帧数仍按单段伤害（2026-12-08 用户决定：多段高伤是可以花点数买的合法打法，不平摊取消），见 [bal-3 设计](../specs/2026-12-08-s3-bal3-projectile-cost-design.md)。S3 战斗目标是让策略和变化变多（控制距离、中距离拳脚、挥空反击、跳跃可用），不是单纯压低飞行道具占比；规则效果要用按新规则重新生成的 AI 来验证，旧 AI 回测只查误触和回归（2026-12-08 用户重申）。跳跃、对空和挥空反击的方案见[跳跃与控制距离设计](../specs/2026-12-08-s3-jump-spacing-design.md)。高飞行道具跳不过但蹲下能躲，是用户认可的取舍，不靠规则限制高度，而是把躲法算好交给 AI（只禁止站着都打不到的无效高度）。光效积木（电光、火光、动态光源，S3 P1）见[光效设计](../specs/2026-12-08-s3-light-fx-design.md)与[计划](../superpowers/plans/2026-12-08-s3-light-fx.md)；它的 `fx` 文案和跳跃、bal-3 一样留到提示词冻结时一起改。
- 修改 rules-0.6、复跑 S2 或标定 S3 距离时，先查[距离与防守回测](../balance/2026-12-05-s3-backtest.md)。缺省仍走 rules-0.5，历史 S2 v10 的 1,632 场全部通过回放校验。回测固定使用 v10 的 12 件作品与 5 个锚点，后续追加到 S2 的作品会改变配对顺序和种子。沿用旧 AI 时，0.6 的平均距离下降、飞行道具伤害占比上升，Astra 和 Sol 的得分率上升。下一轮先验证主动防守，再调整参数。推防的按法是防御硬直中 L+H 同按（2026-12-07 由 G 改来）：G 在防御硬直里缓冲的是硬直结束后的反投，用 G 会吃掉它，旧 AI 因此误触。滚动同理改为倒地结束时方向 + L（2026-12-08）：只按方向时旧 AI 按住后想起身防御，被读成后滚（第二轮回测 2,528 次）。以后新防守动作都不要只靠方向或单键触发，避免和既有习惯冲突。第三轮回测误触基本消失，距离仍比 0.5 近 73 u，说明误触不是主因。被防推开保底提到 400 u 平均距离只多 6.5 u，维持 300 u。 第五轮测得前摇松开上方向会误触中跳 1,975 次，最高 5.63 次/分。改为起跳时上方向 + 新按 L 后，1,632 场旧 AI 对局误触归零。丝影狐探针做出 132 次中跳和 2 次越弹，得分率从 31.7% 降到 20.0%。[跳跃与控制距离设计](../specs/2026-12-08-s3-jump-spacing-design.md) 审查后（2026-12-08）中跳改为可缓冲（按 L 时按着上、起跳时仍按着上），收招 counter 只算挥空（用户决定：被防、打中后的确反不加成），r06g 重跑旧 AI 中跳误触仍为 0。第 4 步（2026-12-08）：AI 观测加了起身、滚动、连防、推防字段和推防事件。内置 generic 在 rules-0.6 下会用起身选择、推防、中跳、蹲躲，rules-0.5 输出逐帧不变。锚点和练习池保持冻结（用户决定），新打法用 `eval/probes/` 探针对照，见[回测第六轮](../balance/2026-12-05-s3-backtest.md#第六轮ai-学会新防守选项2026-12-08)。新 generic 对旧版得分率持平。后滚几乎打不到：延迟 10 帧后只剩 14 帧，追不上 1,200 u，是否调整等新 AI 验证。
- 修改格斗规则、角色包格式或平衡约束前，查阅 [v0.3 设计规格](../specs/2026-11-25-agent-fighting-arena-design-v0.3.md)。
- 追溯 P0a 核心模拟器与角色包校验的实现范围、测试目标时，查阅 [P0a 实施计划](../plans/2026-11-25-p0a-core-sim-spec.md)。
- 设计或排查 S3 蒙皮衣物时，查阅[衣物积木实现](../../packages/blender-kit/arena_kit/cloth.py)、[实施计划](../superpowers/plans/2026-12-07-s3-cloth-tools.md)和[验收记录](../specs/2026-12-05-s3-appearance-tools-design.md#第一批验收记录)。只有实际加权到骨盆、脊柱或胸骨的蒙皮网格才算躯干，整套关节列表本身不能证明包含躯干。躯干主体优先在刚性部件里挑，没有刚性躯干件时才看蒙皮网格：裙摆带骨盆权重、体积又大，否则会顶替胸部去接受 alpha 检查。蒙皮网格挂在骨架节点下，是否算翅膀、尾巴（不计身体包围盒）按实际加权的骨骼判断，全部落在翼尾骨上才算（`checkSkin`，`packages/bake/src/visual.ts`）。程序化贴图只由参数和种子生成，法线和粗糙度图必须用 Non-Color，导出前必须对几何修改器调用 `kit.apply_modifiers`。正式构建以 Docker 为准。[贴图和修改器验收](../specs/2026-12-05-s3-appearance-tools-design.md#程序化贴图与修改器2026-12-08)
- 审查 Blender 导出、动作采样或角色构建失败时，查阅 [P0b 烘焙验证记录](P0B_BAKE.md)。
- 导入已有报名包做网页回放时，把角色放进 `fighters/`。[`arena:prepare` 会清空并重建网页角色目录](../../apps/arena/scripts/prepare.ts)。校验旧回放时使用与记录哈希相符的 `moves.json` 和 `frames.json`，回放入口见[竞技场说明](../../apps/arena/README.md)。
- 修改竞技场网页样式、新增页面或面板时，查阅[竞技场网页视觉风格](arena-ui-style.md)：统一的设计变量、双色语义和回放页底部布局。
- 改赛季总评、盲评题目或评分权重前，查阅[赛季总评设计](../specs/2026-12-05-season-overall-score-design.md)：战斗 50 / 外形 20 / 动作 30，动作内部好读 40 / 好看 35 / 流畅 25，统一换算到 0–100（对上平均水平对手的胜出把握）。计算在 `packages/eval/src/overall.ts`，由 `pnpm eval art` 写进 `art.json` 的 `overall`；盲评只收正式参赛作品，锚点只有战斗分。2026-12-07 升级为**AI 外形初评 + 动作默认 50 分 + 人工增量盲评修正**：`eval/art/<campaign>.json` 与 `eval/art/<campaign>/*.json` 自动合并进加权 Bradley–Terry（默认人工票权重 `1.0`、AI 票权重 `0.25`，动作未人评项默认 `50` 分，人评后自动覆盖）；可用 `pnpm eval blind-shots <cfg> --url http://127.0.0.1:5191` 批量截双盲 3/4 英雄视角外形图；盲评页 `smartNextPair` 优先出人工票数最少且同梯队的对子。
- Windows 上 `pnpm eval blind` 报 `EPERM: operation not permitted, rename ... .tmp-blind-...`：根因是开着的 Vite 开发服务器监视 `public/`，占住了刚写好的临时目录。`moveDir`（`packages/eval/src/blind.ts`）遇到 EPERM / EBUSY / EACCES 时退回复制，开着开发服务器也能生成；以后在 `public/` 里“先写临时目录再改名”的地方都用它。`pnpm eval publish` 同样中过招（2026-12-06 发布 s2-champion v11，开发服务器占着 5191），已改用 `moveDir`。
- 设计或实现「定制角色」（按需求单指定宿主和模型造角色，`pnpm custom order`）时，查阅[定制角色设计](../specs/2026-12-06-custom-fighters-design.md)。用户 2026-12-06 确认：定制角色**不参加正式赛**（锚点、练习池、发布都拒收）；平衡规则照常约束；要求只写进任务说明，不做自动核对；`custom/orders/` 进 git，作品目录 `custom/<id>/` 不进 git。用法见 [eval/README.md](../../eval/README.md)「定制角色」一节。
- 飞行道具在比赛里看不见（角色页静止预览却有）：先查它的原型是不是多材质。glTF 会把多材质网格拆成 `projectile_<槽位>_primitive<N>` 子网格，旧的原型匹配正则把这些子网格也当成原型隐藏了，克隆出来就只剩空节点（2026-12-06，定制角色云隼的光锥、燎羽）。已改为 `projectileSlotOf`（`packages/render/src/fighter-view.ts`），只认合法槽位名；验证方式：回放里跳到道具飞行的帧，检查 `__arena.renderer.projectiles.custom[i]` 的子网格 `isEnabled()`。当时已发布的 243 个模型里没有多材质飞行道具，只有云隼受影响。
