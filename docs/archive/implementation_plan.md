> **已归档（早期 v0.1 / Three.js 草案）**：本文件仅作历史设计留档，与现行 Babylon 渲染、gent-kit 与 v0.3+ 规则实现不符。现行规格见 [v0.3 设计规格](../specs/2026-11-25-agent-fighting-arena-design-v0.3.md) 与根目录 [README.md](../../README.md)。

# Agent Fighter Arena 实施计划（Implementation Plan）

基于已对齐的 **4 项核心设计决策**：
1. **空间规则**：《街霸》式纯 2.5D 横版平面（全 3D 模型与动作渲染，`X-Y` 平面精准胶囊体碰撞，包含站蹲防中下段择、防空、版边压制）。
2. **角色骨架**：统一 17 骨骼标准人形骨架（解剖学语义关节角 + 合法体型比例微调 + 自由挂载 Three.js 几何体/武器/特效）。
3. **局内与局间 AI**：一期实现 60Hz 沙盒策略脚本 `brain.js`，并在第一天就设计好 **`strategy` 动态策略参数契约 + 单局结构化战报 `RoundTelemetry`**，后续分期无缝开启“BO3 中场大模型教练动态改策略”。
4. **大模型接入**：构建标准 **MCP Server（`@arena/forge-mcp`）+ `SKILL.md`**，支持规范查询、平衡校验、无头多视角 3D 截图自检、无头高速陪练仿真。

---

## 1. 工程目录与模块划分（Monorepo）

在 `E:\fightinggame` 下采用轻量级 TypeScript Workspaces 组织，彻底隔离**规则引擎**、**网页渲染**、**MCP 工坊**与**角色卡带**：

```text
E:\fightinggame\
├── docs/
│   ├── architecture_proposal.md  # 系统总体架构与平衡机制设计书
│   └── implementation_plan.md    # 分阶段工程实施计划与接口规格
├── package.json                  # Workspace 根配置 (npm workspaces)
├── tsconfig.base.json
├── packages/
│   ├── core/                     # @arena/core：零渲染依赖的 60Hz 确定性 2.5D 格斗规则引擎
│   │   └── src/
│   │       ├── types.ts          # 角色协议、帧状态、Strategy契约、战报结构
│   │       ├── rig.ts            # 17 骨骼正运动学 (FK) 与语义关节角转矩阵计算
│   │       ├── collision.ts      # 3D 骨骼胶囊体向 X-Y 平面的投影距离与命中判定
│   │       ├── balance.ts        # 100点属性池与技能前摇/后摇/体力逆向推导校验器
│   │       └── match.ts          # 60Hz 对战主循环 (状态机、硬直、架势条、BO3 与战报统计)
│   ├── sandbox/                  # @arena/sandbox：brain.js 安全运行器 + 8 帧人类反应延迟过滤器
│   ├── web/                      # @arena/web：Vite + Three.js 网页 3D 演武台
│   │   └── src/
│   │       ├── stage/            # 2.5D 格斗擂台灯光、地面刻度、版边墙体与街霸式动态运镜
│   │       ├── fighter-view/     # 动态挂载 model.js 与 vfx.js、受击闪白、顿帧震屏、碰撞框调试层
│   │       └── ui/               # 血条/架势条/能量槽 HUD、角色选择器、慢动作倍速与战报面板
│   └── forge-mcp/                # @arena/forge-mcp：MCP Server 接入层
│       └── src/
│           ├── server.ts         # 标准 MCP 工具集暴露 (stdio 传输，Claude/Gemini 即插即用)
│           ├── preview.ts        # 无头浏览器渲染角色三视图与技能关键帧连拍 PNG
│           └── sparring.ts       # Node 端毫秒级无头陪练运行器
├── fighters/                     # 完全独立的热插拔角色卡带目录
│   ├── starter-template/         # 供大模型参考的极简注释模板
│   ├── iron-ronin/               # 官方基准角色 A：中距离重武器立回型（大剑蓄力破防）
│   └── neon-striker/             # 官方基准角色 B：高速近身拳脚型（下段择 + 升龙防空）
└── skills/
    └── fighter-architect/
        └── SKILL.md              # 指导外部 Agent 设计角色、看图修模、陪练调优的技能手册
```

---

## 2. 核心接口与规则规格锁定

### 2.1 预留“局间修改策略”的 `brain.js` 契约设计
为了同时满足**一期高速稳定运行**与**后续中场教练动态改策略**，`brain.js` 从底层就接收外部注入的 `strategy` 参数对象：

```ts
// manifest.json 中定义该角色作者自定义的策略旋钮默认值与范围
export interface StrategyKnobSpec {
  value: number;
  min: number;
  max: number;
  description: string; // 供后续中场大模型教练阅读理解每个旋钮含义
}

// 每帧调用（运行在沙盒内，单帧限时 1ms）
export function decide(
  obs: DelayedObservation,         // 对手动作带 8 帧反应延迟，包含距离、版边距离、双方血量/架势/能量
  memory: Record<string, unknown>, // 跨帧持久记忆（可用于统计对手蹲防习惯）
  strategy: Record<string, number>,// 一期使用 manifest 默认值；后续可在回合间由大模型根据 RoundTelemetry 热更新！
  rng: () => number                // 确定性伪随机数，保证录像 100% 可复现
): ActionIntent;
```

### 2.2 2.5D 核心招式词条与帧数推导规则
每个角色最多配置 **6 个自定义技能**（例如：`light` 轻击、`heavy` 重击、`low` 下段扫腿、`overhead` 中段砸击、`antiAir` 对空技、`ultimate` 必杀技）：

| 字段 / 机制 | 取值范围 / 类型 | 平衡引擎强制规则 |
| :--- | :--- | :--- |
| `hitHeight` | `'mid' \| 'low' \| 'overhead' \| 'unblockable'` | `low` 蹲防可挡；`overhead` 站防可挡（额外 `+6f` 前摇）；`unblockable` 破防投（额外 `+10f` 前摇且近距生效） |
| `baseDamage` | `20 ~ 180` | 直接按线性权重推高最小前摇 `MinStartup`、最小挥空后摇 `MinRecovery` 与架势消耗 |
| `attackBone` + `hitboxRadius` | 骨骼名 + `0.12m ~ 0.55m` | 引擎跑一次正运动学算出激活帧最大水平延伸臂展 $L_{\text{eff}}$，手/武器越长，前摇与挥空惩罚越大 |
| `impulse` | `{ vx, vy }` | 突进或升龙跳跃位移，按速度模长增加架势条消耗；升龙落地强制附加落地硬直 |
| `superCost` | `0 \| 50 \| 100` | 消耗能量槽的 EX 技或超必杀可获得合理帧数/伤害减免奖励（鼓励攒气博弈） |

### 2.3 MCP Server 六大工具定义（`@arena/forge-mcp`）

| MCP 工具名 | 输入参数 | 返回结果与作用 |
| :--- | :--- | :--- |
| `arena_get_spec` | `{ section?: 'all' \| 'rig' \| 'balance' \| 'brain' }` | 返回完整骨架节点表、语义角度示意图说明、帧数计算公式与接口定义 |
| `arena_scaffold_fighter` | `{ fighterId, name, authorModel }` | 在 `fighters/<fighterId>/` 生成带类型提示的初始模板文件包 |
| `arena_validate_fighter` | `{ fighterId }` | 校验配点、动作蓄力幅度、模型面数与包围盒、测量 `brain.js` 耗时，返回**精确推导后的帧数表**（前摇/持续/后摇/被防帧差） |
| `arena_render_preview` | `{ fighterId, skillId?, showHitboxes?: boolean }` | 调用无头 Three.js 渲染 **正面/侧面/战斗站姿三视图** 或 **技能关键帧连拍图（蓄力→出招峰值→碰撞框投影→收招）**，返回图片供大模型视觉自检 |
| `arena_spar_simulate` | `{ fighterId, opponentId, rounds?: number }` | 在 Node 后台 0.3 秒跑完 BO3 模拟对战，返回详细 `RoundTelemetry`（胜负、各技能命中/被防/挥空次数、破防次数、扣血来源） |
| `arena_list_roster` | `{}` | 列出当前已注册通过校验的所有参赛角色及基础面板 |

---

## 3. 分阶段实施路线图（Milestones）

### Phase 1：2.5D 核心规则引擎 + 网页 3D 演武台 MVP
* 初始化 Monorepo（`@arena/core`、`@arena/sandbox`、`@arena/web`）。
* 实现 17 骨骼正运动学、语义关节角插值、`X-Y` 平面胶囊体碰撞、站蹲防/破防/精准格挡/架势条/能量槽完整 60Hz 状态机与 `RoundTelemetry` 战报生成器。
* 实现平衡公式校验器（属性池、有效射程 $L_{\text{eff}}$ 测量、最小前摇后摇推导）。
* 搭建 Three.js 2.5D 擂台（动态运镜、顿帧 Hitstop、受击特效、碰撞胶囊体可视化开关 `Hitbox View`、慢放调试条、对局结算战报面板）。
* 制作 **2 个高质量官方基准角色卡带**（`iron-ronin` 重剑武士 vs `neon-striker` 霓虹拳师），打开网页即可实时观看双 AI 精彩立回博弈！

### Phase 2：MCP Server 造人工坊 + `SKILL.md`（打通大模型接入）
* 开发 `@arena/forge-mcp`，打通 `arena_validate_fighter`、`arena_spar_simulate` 与基于无头浏览器的 `arena_render_preview` 多角度截图工具。
* 编写 `skills/fighter-architect/SKILL.md`，支持 Claude Code / Gemini / Antigravity 直接连接本地 MCP 从零设计新角色并热重载进网页擂台对打。

### Phase 3：BO3 中场教练模式（动态修改策略）
* 在 BO3 回合结算间隙增加“场边指导接口”：将上一局 `RoundTelemetry` 传给 Agent，允许在合法范围内热更新下一局 `strategy` 旋钮权重（可同步展示 AI 教练的中场复盘战术板）。

### Phase 4：多模型锦标赛与双盲投票看板
* 支持多角色自动循环赛生成 ELO 积分榜、录像回放导出（基于确定性种子极小体积存储）与匿名观战投票模式。

---

## 4. 验证标准
* **确定性与性能**：相同随机种子下重跑 `arena_spar_simulate` 100 次结果逐帧一致；Node 端单局模拟耗时 `< 100ms`；网页端 60FPS 稳定渲染。
* **防作弊有效性**：单元测试覆盖超预算配点、超长武器快拳、无蓄力站桩重击、超时死循环 `brain.js` 均被 `arena_validate_fighter` 准确拦截或自动修正帧数。
* **端到端体验**：通过 MCP 工具链能完整跑通“初始化角色 → 校验 → 渲染预览图 → 无头陪练 → 网页 3D 上台对战”全流程。
