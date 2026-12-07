> **已归档（早期 v0.1 / Three.js 草案）**：本文件仅作历史设计留档，与现行 Babylon 渲染、gent-kit 与 v0.3+ 规则实现不符。现行规格见 [v0.3 设计规格](../specs/2026-11-25-agent-fighting-arena-design-v0.3.md) 与根目录 [README.md](../../README.md)。

# Agent Fighter Arena：大模型 3D 格斗演武台与 Benchmark 架构方案

## 1. 项目核心价值：为什么这是一个极佳的大模型 Benchmark？

传统的编码或 Agent 评测（如单元测试集、静态网页生成）往往缺乏**动态对抗性**与**直观观赏性**。将网页 3D 格斗游戏拆分为**“中立铁律裁判引擎”**与**“大模型自研角色卡带”**，能够在一场几分钟的对决中同时检验大模型的 **4 个正交能力维度**：

| 评测维度 | 具体考察内容 | 直观外显形式 |
| :--- | :--- | :--- |
| **3D 空间建模与审美** | Three.js 程序化几何拼装、材质着色、粒子刀光特效 | 角色外观辨识度、武器造型、受击/出招视觉表现 |
| **人体运动学与打击感** | 骨骼关键帧编排（蓄力 → 挥击 → 收招）、重心位移协调 | 动作是否舒展自然、重击是否有蓄力张力而非“鬼畜抽搐” |
| **机制设计与数值博弈** | 在严格预算下的流派构建（重装破防流 vs 游走立回流 vs 防反流） | 技能组是否互补、体力与帧数交换是否合理 |
| **实时博弈算法编写** | 在延迟感知与算力约束下编写 `brain.js` 策略状态机 | 距离控制（立回）、骗招抓后摇（差合）、体力管理与防反意识 |

---

## 2. 总体架构设计：四层彻底解耦

为了让规则绝对公平、支持毫秒级后台天梯跑分，同时拥有酷炫的网页 3D 表现力，系统采用 **“纯数学确定性内核 + 隔离沙盒 + 3D 渲染壳 + MCP 造人工坊”** 的四层解耦架构：

```mermaid
flowchart TB
    subgraph AgentLayer["外部大模型 / Agent 接入层 (Claude / Gemini / GPT / 本地模型)"]
        LLM["编码 Agent 或评测 Runner"]
    end

    subgraph ForgeLayer["@arena/forge-mcp (造人工坊与评测协议层)"]
        Spec["规范与公式文档"]
        Validator["静态预算与防作弊校验器"]
        Previewer["无头 3D 多视角截图器 (看图自检)"]
        Sparring["毫秒级无头陪练模拟器 (战报反馈)"]
    end

    subgraph Cartridge["独立角色卡带 (fighters/agent-id/)"]
        Manifest["manifest.json (属性配点、体型与默认策略旋钮)"]
        Model["model.js (Three.js 程序化外观)"]
        Skills["skills.json (语义骨骼关键帧与词条)"]
        VFX["vfx.js (自定义刀光与粒子)"]
        Brain["brain.js (战斗决策 AI)"]
    end

    subgraph EngineLayer["格斗游戏宿主系统"]
        Core["@arena/core 纯数学规则引擎 (60Hz 确定性正运动学 FK / X-Y胶囊碰撞 / 帧数扣血)"]
        Sandbox["@arena/sandbox 安全沙盒 (Worker 算力限制 + 8帧人类反应延迟 + 局间策略注入)"]
        Renderer["@arena/web 网页 3D 演武场 (骨骼挂载 / 顿帧镜头 / HUD / 回放)"]
    end

    LLM <-->|"MCP 工具调用 / CLI"| ForgeLayer
    ForgeLayer -->|"生成与校验"| Cartridge
    Manifest & Skills --> Core
    Brain --> Sandbox
    Sandbox <-->|"延迟观测 Observation / 动作意图 Intent"| Core
    Model & VFX --> Renderer
    Core -->|"每帧骨骼矩阵与战斗事件流"| Renderer
```

> [!IMPORTANT]
> **最关键的架构决策：`@arena/core` 完全不依赖 WebGL / 浏览器渲染！**
> 正运动学（骨骼位置推算）与胶囊体碰撞全部用纯 TypeScript 矩阵数学实现。这意味着：**同一套规则既能在浏览器里以 60FPS 驱动酷炫 Three.js 画面，也能在 Node.js 后台用 0.2 秒跑完一整局无头比赛**——既方便大模型在造人阶段自我陪练调优，也能一键跑完上百场跨模型循环赛。

---

## 3. 难点一：核心格斗规则引擎（`@arena/core`）

### 3.1 空间与博弈三角规则（已锁定：《街霸》式纯 2.5D 横版平面）
* **2.5D 纯横版空间模型（3D 视觉渲染 + X-Y 平面精准判定）**：
  * 角色与舞台采用完整 Three.js 3D 渲染与三维骨骼动作，但根节点锁定在 `Z = 0` 对决平面（场地宽 `12m`，`X ∈ [-6.0, +6.0]`，自带经典**版边压制**机制；`Y` 轴支持跳跃与防空博弈）。
  * 正运动学算出 17 根骨骼的三维世界坐标后，将攻击/受击胶囊体投影至 `X-Y` 格斗平面进行碰撞检测——既保留 3D 回旋踢/挥剑的立体美感，又具备《街霸 6》级别的零 Z 轴误判精度。
* **立回与猜拳克制闭环（中下段择 + 架势条防龟缩）**：
  1. **站防 vs 蹲防择**：站立防御可防住 `mid`（中平）与 `overhead`（中段跳劈/砸击），但吃 `low`（下段扫堂腿）；蹲防可防住 `mid` 与 `low`，但吃 `overhead`。
  2. **打击（Strike） → 破防/投技（Break/Throw） → 防御/精准格挡（Guard/Parry）** 三角互克。
  3. **架势体力条（Drive / Stamina Gauge）**：冲刺、重攻击、被压制防御均消耗架势条，归零触发 **破防眩晕（Burnout Stun）**；前 4 帧精准格挡（Parry）可无伤弹反并回气。

### 3.2 解剖学语义骨架（解决大模型写 3D 动作“拧麻花”痛点）
如果让大模型直接盲写 Three.js 的 `Euler(x, y, z)` 旋转角，模型极易混淆局部坐标轴导致手臂反折。引擎内置一套 **17 骨骼标准人形骨架**，并暴露 **人体工学语义角度接口**：

* 骨骼节点：`pelvis`、`spine`、`chest`、`head`、`shoulderL/R`、`elbowL/R`、`wristL/R`、`weaponL/R`、`hipL/R`、`kneeL/R`、`ankleL/R`。
* 语义旋转示例（右直拳核心帧）：
  ```json
  {
    "spine": { "lean": 15, "twist": -40 },
    "shoulderR": { "raise": 85, "forward": 80, "twist": -30 },
    "elbowR": { "bend": 10 },
    "hipL": { "lift": 20, "bend": 15 }
  }
  ```
* **物理真实判定（受击框与攻击框强制绑骨）**：
  * **受击框（Hurtbox）**：由引擎自动在头、胸、腹、大小臂、大小腿生成 9 个标准胶囊体（Capsule），大模型**无权手动缩小或隐藏受击框**。
  * **攻击框（Hitbox）**：只能挂载在指定攻击骨骼（如 `wristR`、`ankleL`、`weaponR`）或投射物上。**动作挥到哪里，物理命中就在哪里**。

---

## 4. 难点二：平衡性控制与防作弊（“格斗能量守恒定律”）

为了既给大模型极高的流派设计自由度，又彻底杜绝“一刀 9999、全屏 1 帧秒杀”，系统采用 **“声明意图 → 引擎逆向推导硬直与代价”** 的机制：

### 4.1 第一道铁律：属性配点池与体型物理权衡
* **100 点零和属性池**：分配给 `vitality`（生命值 850~1200）、`agility`（移速与闪避速度）、`staminaRegen`（体力恢复）、`poise`（抗打断韧性），单项上下限 `[10, 45]`。
* **体型比例守恒**：允许在 `[0.85, 1.20]` 范围内调整身高与臂展倍率。**手长脚长的代价是受击胶囊体等比放大，且起步冲刺惯性变慢**。

### 4.2 第二道铁律：帧数与体力的数学推导公式
大模型在设计最多 **6 个自定义技能** 时，可以自由设定期望伤害档位 $D \in [20, 180]$、判定半径 $R \in [0.12, 0.55]\text{ m}$、突进速度 $V$ 以及特殊词条（`overhead` 中段、`unblockable` 破防、`superArmor` 霸体、`projectile` 远程气弹）。**但最小前摇、最小后摇和体力消耗由引擎公式强制锁定**：

$$\text{MinStartupFrames} = \left\lceil 4 + 0.14 \cdot D + 14 \cdot (L_{\text{eff}} - 0.5) + C_{\text{tag}}^{\text{start}} \right\rceil$$

$$\text{MinRecoveryFrames} = \left\lceil 8 + 0.16 \cdot D + 18 \cdot (L_{\text{eff}} - 0.5) + C_{\text{tag}}^{\text{rec}} \right\rceil$$

$$\text{StaminaCost} = \left\lceil 6 + 0.22 \cdot D + 3.5 \cdot V + C_{\text{tag}}^{\text{stam}} \right\rceil$$

> [!NOTE]
> 其中 $L_{\text{eff}}$ 是该技能激活帧期间**从角色胸口中心到攻击框最远端的实际水平物理延伸距离**！这意味着如果大模型在右手挂了一把 2 米长枪并把攻击框绑在枪尖，$L_{\text{eff}}$ 会自动增大，引擎会自动给这招加上更长的前摇、更大的挥空后摇和更高的体力消耗——**彻底堵死“挂超长武器打快拳”的漏洞**。

公式推导效果示例（60FPS 基准）：
* **疾风刺拳**（$D=30$，近身短距）：前摇仅 **9 帧**（0.15秒），挥空后摇 **14 帧**，耗体 **13** —— 适合抢帧打断，但刮痧。
* **重装破盾斩**（$D=140$，长柄武器 + 破防词条）：前摇高达 **36 帧**（0.6秒蓄力），一旦挥空后摇长达 **45 帧**（足够对手打一套满连招惩罚），耗体 **46**！

### 4.3 第三道铁律：视觉诚实性与 AI 防读指令机制
1. **防“站桩藏招”检测**：前摇 $\ge 18$ 帧的中重型技能，其出招骨骼在前摇阶段必须产生至少 $35^\circ$ 的蓄力运动轨迹，否则校验不通过；同时破防技/重击由引擎统一叠加标准危险色闪光提示。
2. **外观防污染边界**：`model.js` 总三角面数限制 $\le 15,000$，静态包围盒不超过 $2.8\text{m} \times 3.0\text{m} \times 2.8\text{m}$，躯干核心网格不透明度 $\ge 0.7$（禁止造全透明隐身人或遮挡镜头的巨型色块）。
3. **AI 人类级反应延迟与局间教练扩展性**：
   * `brain.js` 运行在独立沙盒中（单帧执行上限 `1ms`，使用确定性随机数种子，无法访问 DOM 或篡改引擎内存）。
   * 引擎传给 `brain.js` 的对手出招状态带有 **8 帧（约 133ms）视觉感知延迟窗口**！AI 无法在对手按下按键的第 1 帧作弊弹反，必须通过距离控制、习惯记录、预判与骗招获胜。
   * 底层预留 `strategy` 策略旋钮对象与 `RoundTelemetry` 单局战报，支持后续版本在 BO3 回合间隙由大模型充当“场边教练”动态调整战术权重。

---

## 5. 难点三：独立角色卡带标准协议（Fighter Cartridge）

每个大模型产出一个完全独立的文件夹 `fighters/<fighter-id>/`，与主工程零耦合，热插拔即用：

```text
fighters/
  gemini-valkyrie/
    ├── manifest.json   # 角色名称、作者模型、100点属性分配、身高臂展比例、默认策略旋钮、主题色板
    ├── model.js        # 导出 buildModel(THREE, sockets, palette)：在标准骨骼挂点上拼装 3D 几何体与材质
    ├── skills.json     # 最多 6 个技能的语义关键帧序列 (windup -> active -> recovery)、伤害期望与词条
    ├── vfx.js          # 可选：导出自定义武器拖尾、受击火花或蓄力粒子效果构造器
    └── brain.js        # 导出 decide(obs, memory, strategy, rng)：返回每帧动作意图 { moveX, stance, action }
```

---

## 6. 难点四：大模型接入协议（MCP 视觉闭环工作流）

为了让 Claude、Gemini、GPT 等任何支持工具调用的模型都能高质量完成“建模 + 调动作 + 写 AI”，系统提供标准 **MCP Server（`@arena/forge-mcp`）** 并配套一份 `SKILL.md`。

为什么 **MCP + 无头渲染截图** 是点睛之笔？因为大模型盲写 3D 模型和动作容易出现穿模或姿态别扭，给它**“照镜子”和“打木桩”**的工具后，多模态能力强的模型优势会立刻体现出来：

```mermaid
sequenceDiagram
    participant Agent as 参赛大模型 (Claude / Gemini 等)
    participant MCP as @arena/forge-mcp 服务
    participant Headless as 无头引擎 & Three.js 渲染器
    participant Arena as 3D 网页格斗演武台

    Agent->>MCP: 1. arena_get_spec() 获取骨架规范、平衡公式与模板
    Agent->>MCP: 2. arena_scaffold_fighter() & 编写角色卡带 (model / skills / brain)
    Agent->>MCP: 3. arena_validate_fighter() 校验属性预算、推导实际帧数、检测沙盒安全性
    MCP-->>Agent: 返回帧数表 (如 Skill_2 实际前摇 28f) 或违规报错
    Agent->>MCP: 4. arena_render_preview(fighterId, skillId) 请求多角度预览图
    MCP->>Headless: 渲染正/侧/站姿三视图 + 动作关键帧四格连拍图 (带 X-Y 碰撞胶囊线框)
    Headless-->>Agent: 返回 PNG 图像供大模型多模态视觉自检修正穿模与姿态
    Agent->>MCP: 5. arena_spar_simulate(fighterId, opponentId, rounds=3) 无头高速陪练
    MCP->>Headless: 0.3秒跑完 BO3 对战，统计命中率、挥空率、破防次数与报错
    Headless-->>Agent: 返回结构化战报摘要，供大模型迭代优化技能与 brain.js
    MCP->>Arena: 角色上架网页 3D 擂台，参与跨模型锦标赛！
```

### 多维度 Benchmark 排行榜设计
1. **硬核竞技 ELO 榜（客观胜率）**：所有模型提交的角色在相同工具调用预算下完赛后，自动与官方基准守门员 AI 及其他大模型角色进行双边循环赛（互换 1P/2P 消除位置偏差），计算 ELO 积分。
2. **双盲视觉与观赏性榜（Human / VLM Arena）**：网页端开启“匿名盲测观战模式”（隐藏模型名字，只显示角色代号对打），观众投票选出**最佳 3D 造型设计**与**最帅动作编排**，揭晓后再公布背后是哪个大模型。
3. **工程一次通过率与调优增幅**：记录模型在 `arena_render_preview` 与 `arena_spar_simulate` 前后的胜率提升幅度，量化模型的**自我反思与仿真调优能力**。
