# P1-B 动作深化与 v2 骨架设计

2026-12-12 · 已确认，首批效果已获用户确认，第二批样板已完成，待比赛镜头盲评，见[工程评审](2026-12-12-p1b-motion-review.md)。承接 [v0.9 战斗演出实施方案](2026-12-12-v09-combat-presentation.md) §4 与 [生成角色的战斗表现力评估](../eval/2026-12-03-fighter-expressiveness.md)。v0.9 的 P0、P1 首版已经接入。本轮表现力方面只做 P1-B（动作），特效深化和专属超杀暂不推进。骨骼坐标单位为米，按 `skeleton.json` 的 Blender 坐标（+Z 向上，+X 向前，+Y 向左）。

## 1. 目标与范围

目标：生成的角色在比赛镜头下，看动作轮廓就能读出发力方向、重心和角色个性。

| 做 | 不做 |
|---|---|
| 补齐 P1-B 剩余三块：发力链时序、跳跃 / 空中 / 落地衔接、角色专属的站姿 / 移动 / 防御 | 特效模板深化、专属超杀演出、残影 |
| v2 骨架：前脚掌、锁骨 | 完整手指骨；手型骨只列为候选（§4.3） |
| 动作检查覆盖新骨骼与新的着地方式 | 原速对照预览（归 P1-D 制作流程） |

已有能力不重复开发：`anticipation`、`weight_shift`、`torso_twist`、`foot_pivot`、`follow_through`、`recover_pose`，`make_action` 的缓动与 `lock` 锁地，`prev()` 局部覆盖，`inspect_action_motion` 检查足底漂移与关节突变，见 [pose.py](../../packages/blender-kit/arena_kit/pose.py) 与 [v09 示范动作](../../packages/blender-kit/examples/v09_actions.py)。

## 2. 发布约束

- **与 S6 一起冻结。** 提示词里的骨架一节由 `skeleton.json` 自动生成（[spec-sections.ts](../../packages/agent-kit/src/spec-sections.ts)），骨架一改，参赛模型看到的文字就变了。新辅助函数只以接口说明（签名、参数含义、单位、限制、报错）进入模型材料，不附样板代码或成组参数，边界见[S6 生成边界](2026-12-12-s6-generation-boundary.md)。按项目约定提示词每赛季只改一次，本文的全部改动和 rules-0.9、bal-6 一起发布。
- **历史资源不重建。** 已发布角色包、天梯 `public/ladder/assets/` 的版本副本和回放核对的哈希都保持原样。v2 只约束新构建。标准角色的产物沿用现有版本，不因升级骨架而重新导出（GLB 多出节点就会改变包哈希）。
- **动作改动会改变判定。** 攻击圆由动作烘焙，`lEff` 按烘焙出的攻击圆计价（[moves.ts](../../packages/bake/src/moves.ts)），所以新骨骼带来的额外距离会自动计入预算。示范动作只做在测试角色上，不改正式参赛角色和陪练。

## 3. P1-B 工具补全

都放在 `arena_kit`，Python 端离线使用，运行时仅接入跳跃、落地和接触修正。每个函数只在给定姿势上叠加变化，输出可以直接作为 `make_action` 的关键帧，作者仍能逐骨修改。

### 3.1 发力链时序

现在作者要在每个关键帧手写整套姿势，才能做出“骨盆先转、胸肩跟上、拳最后到”的先后关系。新增：

```python
kit.power_chain(start, end, chain=('pelvis', 'spine', 'chest', 'clavicle_R', 'upperArm_R', 'foreArm_R'),
                arrive=12, active=12, lag=1, lead_ease='ease_in', tail_ease='snap')
```

- 输入起止两套姿势和一条骨链，返回从 `arrive - lag × (段数 - 1)` 到 `arrive` 逐段错开的关键帧列表。链首最早开始，链尾在 `arrive` 帧到达 `end`。
- `arrive` 通常设为首个有效帧。提供 active 时检查出招链尾（反向收招除外）到达帧不晚于首个有效帧、链首开始帧不早于第 1 帧。前摇太短放不下时，自动把 `lag` 压到可用的最大整数，同帧合并并保留非链骨姿势 并给出警告，不挤占有效帧。
- 提供 `PUNCH_CHAIN_R/L`、`KICK_CHAIN_R/L`（`pelvis → thigh → shin → foot → toe`）两组预设，作者可以换成自定义骨链。
- 收招用 `power_chain(end, recover, start_frame=16, arrive=24, reverse=True)`：链尾先回，躯干后回，配合已有的 `follow_through`。

### 3.2 跳跃、空中与落地

通用动作只有一个 `jump`，没有单独的落地动作。空中攻击是普通招式槽。新增四个姿势函数和两个组合函数：

| 函数 | 作用 |
|---|---|
| `takeoff_crouch(base, depth=0.08)` | 起跳前下蹲，骨盆下沉，双脚锁地，膝盖前移 |
| `toe_push(base, side, heel=25)` | 脚跟抬起、前脚掌着地蹬伸（依赖 v2 的 `toe_*`） |
| `air_tuck(base, amount=0.6)` | 滞空收腿，按比例在伸展和抱膝之间插值 |
| `landing_absorb(base, depth=0.06)` | 生成屈膝吸收姿势，由 landing_keys 串联前掌触地、下沉与回弹 |
| `landing_keys(stance)` | 生成独立 3 帧落地动作，建议左右前掌锁定 1–3 帧 |
| `jump_keys(stance, length, apex)` | 生成 `jump` 动作的完整关键帧：下蹲 → 蹬地 → 滞空 → 落地预备 |

模拟已有 4 帧预跳、3 帧落地。新增可选 3 帧 landing（前掌触地、屈膝、回弹）。带该动作的包按升降相位播放 jump，顶点为零基 length // 2，避免切换混合吞掉落地。空中攻击按招式帧，倒地不触发。旧包维持原映射。

### 3.3 角色专属基础姿态

用一份站姿描述，派生出风格一致的通用动作，让每个角色的轮廓有自己的辨识度：

```python
style = kit.stance_profile(width=0.32, crouch=0.05, lean=6, guard='high', lead='L', bounce=0.015, tempo=1.0)
kit.idle_keys(style)
kit.walk_keys(style, forward=True)  # 已补偿根运动，不再叠加原地 lock
kit.block_keys(style, crouch=False)
```

- 参数覆盖站距、重心高低、前倾、护手高度（高 / 中 / 低）、前手是哪只、待机起伏幅度和节奏。
- 派生的 `idle`、`walk_f`、`walk_b`、`block_stand`、`block_crouch` 共用同一套重心和护手，避免待机和走路像两个不同的角色。
- 保留作者基础姿势。走路按方向和速度反向补偿支撑脚，连续两周期按世界位移检查。先测无阻挡直行，暂不处理墙边动态 IK。
- 三套风格反差较大的样板（低重心拳手、高架腿踢技、松弛摇摆）只用于内部回归和观感对照，不作为预设或示例提供给参赛模型（[S6 生成边界](2026-12-12-s6-generation-boundary.md)）。样板文件移入测试夹具目录，不留在挂载给 Blender 会话的 `blender-kit/` 下。

## 4. v2 骨架

### 4.1 新增骨骼

骨架 ID 改为 `arena-humanoid-2`，新增 4 根参与变形的骨骼。**硬性约束：v1 已有骨骼的静止位置、长度和朝向全部不变**，新骨骼相对绑定姿态的静止增量为单位变换。抬肩绕左右镜像的前向轴，前送绕竖直轴。

| 骨骼 | 父骨骼 | head | tail | 说明 |
|---|---|---|---|---|
| `clavicle_L` | `chest` | (0, 0.03, 1.40) | (0, 0.18, 1.42) | `upperArm_L` 改挂到它下面 |
| `clavicle_R` | `chest` | (0, -0.03, 1.40) | (0, -0.18, 1.42) | `upperArm_R` 改挂到它下面 |
| `toe_L` | `foot_L` | (0.12, 0.1, 0.02) | (0.16, 0.1, 0.02) | `foot_L_tip` 改挂到它下面 |
| `toe_R` | `foot_R` | (0.12, -0.1, 0.02) | (0.16, -0.1, 0.02) | `foot_R_tip` 改挂到它下面 |

锁骨的 tail 正好落在原肩点（`upperArm` 的 head），前脚掌占用原 `foot_tip` 所在的末段，所以静止姿态和 v1 完全一致。坐标是草案，以 TS / Python 黄金样本测试通过的值为准。

### 4.2 活动限制

| 骨骼 | 允许的旋转 | 上限 | 理由 |
|---|---|---|---|
| `clavicle_*` | pitch（耸肩 / 沉肩）、yaw（前送 / 后缩） | 各 ±15°，roll 固定为 0 | 锁骨长约 0.15 m，15° 约合 4 cm 肩点位移。足够表现送肩和耸肩，又不会被当成加攻击距离的主要手段 |
| `toe_*` | pitch | −10°（下压）到 +40°（脚跟抬起时脚趾相对上翘） | 覆盖蹬地、踮脚和落地 |

超出上限时报名检查报错，并给出动作名、骨骼和帧号。限制在 Blender 端的 `pose_from` 与烘焙端都检查，烘焙端为准。

### 4.3 手部：不加手指，手型骨列为候选

近镜头下整只手只有约 20 像素，单独的手指看不清，一只手 15 根骨骼还会占用 2 万面的预算。v2 不加手指。候选方案是每只手加 1 根 `grip_*`（四指作为一个整体在握拳和张开之间弯曲），等 S6 合并试验的盲评里“手部看不出差别”成为明显问题时再单独评审。在那之前，拳、掌、爪的区别由模型造型表达。

### 4.4 需要同步修改的地方

| 位置 | 改动 |
|---|---|
| [skeleton.json](../../packages/blender-kit/skeleton.json)、`skeleton_data.py` | 保留 v1 默认表，新增 skeleton-v2.json，通过 ARENA_SKELETON=arena-humanoid-2 启用 |
| [body-skeleton.ts](../../packages/bake/src/body-skeleton.ts)、`body.py` | 锁骨归入躯干，随上身抬升和身高缩放，不按 `body.arm` 缩放。肩点仍取 `upperArm` 的 head，A-Pose 外展链不变。`toe_*` 归入 `FOOT`。两端用黄金样本 `body-fixture.json` 逐项比对 |
| `pose.py` | A-Pose 补偿旋转改为相对新父骨骼计算。`pose_from` 校验 §4.2 的上限 |
| `legs.py` | `legs()` 增加 `heel` 参数：给定前脚掌着地点和脚跟抬起角度，反推脚踝目标后求解。不给 `heel` 时行为与现在一致（脚掌平贴） |
| `make_action(lock=...)` | 锁地支持 `'L_toe'` 这类只锁前脚掌的写法，和全脚掌锁地区分 |
| [quality.ts](../../packages/bake/src/quality.ts)、`inspect_action_motion` | 足底漂移按实际着地点算：脚跟抬起时看跖球 toe.head，鞋尖用局部偏移计算，旧 foot_tip 原点不迁移，平贴时看 `foot`，免得把踮脚误判成脚滑 |
| [fighter-view.ts](../../packages/render/src/fighter-view.ts) | 姿态层的着地修正取 foot 与 toe 节点原点中更低的点 |
| `visual.ts` 蒙皮检查 | 允许蒙皮绑定新骨骼。锁骨不算躯干，躯干主体判定仍只认 `pelvis`、`spine`、`chest` |
| `check.ts`、骨架说明 | 自动生成的骨架一节变为 30 根标准骨骼 + 8 根可选骨骼，坐标说明补上新骨骼的用途和上限 |

### 4.5 兼容

- 烘焙同时接受 v1 和 v2 的 GLB。四骨全无按 v1、全有按 v2，拒绝残缺、父级混搭和声明冲突，旧作品重新校验时结果不变。
- v1 的 `build.py` 在 v2 工具里运行时会多出 4 根只写静止键的骨骼。必须保证烘焙出的 `frames.json`、攻击圆和受击框与 v1 逐值一致（GLB 的字节会不同，只用于新构建）。
- 冻结的锚点、陪练和公共角色继续使用已有产物，不用 v2 重建。

## 5. 实施顺序与工期

| 步骤 | 内容 | 人日 |
|---|---|---:|
| 1 | v2 骨架：骨架定义、两端缩放、黄金样本、A-Pose 补偿、蒙皮检查、兼容测试 | 1.5 |
| 2 | 前脚掌：`legs(heel=)`、前脚掌锁地、足底检查、渲染着地修正 | 1 |
| 3 | 锁骨：活动上限、两端校验 | 0.5 |
| 4 | §3.1 发力链时序 | 1 |
| 5 | §3.2 跳跃与落地（含可选播放映射） | 1.5 |
| 6 | §3.3 专属基础姿态与三套内部样板 | 1.5 |
| 7 | 示范动作重做（内部）、新接口说明 | 1 |

8+1 人日仅为初估，首批后重估。先导出 v09 三招及默认 jump、walk_f 基线。

- 第一批做兼容和三个样板。直拳对照原版、仅发力链、叠加送肩。跳跃用分段鞋人偶验证大小跳和空中重击后的落地。单套前进检查世界坐标支撑漂移，报告循环接缝的位置和速度突变，接缝只提示。
- 第二批在首批原速对照确认收益后做回旋踢、突进重击、三套站姿、后退和防御。缺乏可见收益的新骨暂缓正式接入。赛季提示词只在 S6 冻结时更新。

## 6. 验收

- **兼容**：6 个标准角色的 `build.py` 按各自原平衡版本、同一 Blender 环境在临时目录双构建，`frames.json`、攻击圆、受击框及有效距离在 v1/v2 间逐值一致，历史包单独核验哈希。v1 GLB 能通过校验。TS 和 Python 的缩放结果与黄金样本一致。
- **限制**：锁骨、前脚掌超出上限的动作被拒收，报错带动作名、骨骼和帧号。用送肩直拳测出的 `lEff` 增量计入预算。
- **示范动作**：在测试角色上用新工具重做直拳（送肩加发力链）、回旋踢（支撑脚前脚掌转身）、突进重击（前脚掌蹬地）、`jump`（下蹲 → 蹬地 → 滞空 → 落地缓冲）、三套站姿的 `idle` / `walk_f` / `block_stand`。足底检查无误报，锁地段漂移 ≤ 0.02 m。
- **观感**：用比赛镜头、原速、固定对手，和基线左右随机做 A/B，至少 5 人观看。各项中至少多数人偏好新版；只看剪影时，三套站姿两两能被区分。
- **AI 可用性**：在 S6 合并试验前，找 1–2 个模型只凭接口说明做一个角色，观察能否正确调用发力链、跳跃和站姿辅助函数，且新骨骼不导致构建失败。不强制调用，不按调用次数评分。结果记入 S6 试验报告。

## 7. 首批样板验证记录

2026-12-12，Windows、Blender 4.5.10。默认构建仍为 v1。[示例](../../packages/bake/test/fixtures/p1b/p1b_motion.py)在独立 Blender 进程中显式选择 v2。测试角色使用分段鞋和关节球。未改赛季规则、提示词或历史角色产物。

- [双构建与样板集成测试](../../packages/bake/test/integration/motion-v2.test.ts)覆盖 6 个标准角色。纸鹤与 spar-zoner 使用 bal-3，其余使用 bal-5。两个版本分别校验，比较时用同一个占位哈希排除 GLB 字节变化，整份模拟帧数据相同。体型测试覆盖 5 组黄金样本，含 2 组 A-Pose。
- 直拳对照动作名为 demo_straight_punch、demo_chain、demo_shoulder。后两者均在第 10 帧到位，第 12 帧仍保持。样板拳端沿前向分别约 753 和 786 mm。两者套用同一 5L 定义，送肩版的有效距离与计价均增加。新版还调整了蓄力时长和手臂方向，原版到新版的差异不能全部归因于发力链。
- 起跳 1–4 帧、落地 1–3 帧按 toe.head 检查接触，标准体型跖球高 0.02 m。直行按 40 mm/帧在导出后连续采样两个周期，含循环边界的支撑段漂移通过 2 cm 门槛。循环速度差只供提示。
- 播放层按是否存在 landing 选择相位映射。自动映射固定使用零基 length // 2 顶点，自定义 apex 只适合自行控制播放的离线动作。旧包继续逐帧播放 jump。用户已确认首批效果并同意进入第二批。比赛镜头盲评与 S6 生成试验另行记录。

复测命令（在仓库根目录，ARENA_BLENDER 指向 Blender 4.5）：

```powershell
pnpm exec vitest run -c vitest.blender.config.ts packages/bake/test/integration/motion-v2.test.ts
& $env:ARENA_BLENDER -b --factory-startup --python-exit-code 1 --python packages/bake/test/fixtures/p1b/p1b_motion.py -- "$env:TEMP/p1b-demo"
```

## 8. 第二批样板验证记录

[第二批示例](../../packages/bake/test/fixtures/p1b/p1b_styles.py)提供 2 个招式和 15 个基础动作，采用与首批相同的测试人偶。以下是可调整参数的示例，作者可以给 stance_profile 传入自定义 base 来保留上身造型。

| 风格 | 站距 | 重心下沉 | 前倾 | 护手 / 前侧 | 节奏倍率 | 动作名前缀 |
|---|---:|---:|---:|---|---:|---|
| 低重心拳手 | 48 cm | 14 cm | 14° | 高 / 左 | 1.25 | 无，使用标准动作名 |
| 高架踢技 | 26 cm | 4 cm | −4° | 中 / 右 | 1.00 | kicker_ |
| 松弛摇摆 | 56 cm | 11 cm | 4° | 低 / 左 | 0.85 | sway_ |

- 每套派生 idle、walk_f、walk_b、block_stand、block_crouch。待机按站距保持双脚位置，移动按体型速度反向补偿，防御在第一帧完成护头并屈膝卸力。额外前缀只用于同一 GLB 内的对照，不要求运行时切换风格。
- 回旋踢 demo_pivot 在第 18–21 帧有效。左侧前掌固定，脚跟抬起并绕跖球转动。攻击点 foot_R_tip 位于 toe_R 的原点，发力链在 foot_R 结束，以保证第 18 帧已经到位。
- 突进重击 demo_drive 在第 14–16 帧有效。后脚抬跟蹬地，重心前送，反向发力链收招。样板只表现身体内的重心移动，不额外施加模拟位移。
- 前掌锁定使用三维反解，foot 的 yaw 表示脚尖在角色空间的朝向，toe 的 pitch 表示抬跟角。足底检查同时计算前后、上下和深度误差。普通踝锁仍为侧视平面。支撑点不可达时须检查漂移并调整动作。
- 导出后逐帧核对两招的支撑点、拳脚首次达到有效距离的帧号和有效段保持情况。三套风格分别检查双脚高度、前后移动跨周期的支撑段及蹲防高度。上述测试通过 2 cm 漂移门槛。两批均只覆盖样板，未修改正式角色、数值规则或赛季提示词。

复用 §7 的集成测试命令，导出第二批使用以下命令。

```powershell
& $env:ARENA_BLENDER -b --factory-startup --python-exit-code 1 --python packages/bake/test/fixtures/p1b/p1b_styles.py -- "$env:TEMP/p1b-styles"
```
