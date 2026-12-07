# Agent Fighting Arena（AI 格斗演武台）

[English](README.en.md) · **在线试玩与观战**：[https://agent-fighting-arena.pages.dev](https://agent-fighting-arena.pages.dev)

**面向大模型与 Coding Agent 的端到端 2.5D 3D 格斗演武台与综合能力 Benchmark。**

在统一规则与预算约束下，参赛模型不是只写一段脚本，而是端到端交付一个完整可玩的 3D 格斗角色：
- **程序化 3D 外形与骨骼动画**（`build.py` → 断网 Blender 4.5 容器烘焙为逐字节确定的 `fighter.glb` 与 `frames.json`）
- **招式帧表与预算平衡**（`moves.json`，受起手/收招/推开/伤害的预算模型约束）
- **视觉特效与实时战斗 AI**（`fx.json` + 跑在 QuickJS WASM 沙箱中的 `brain.js`，受 10 帧对手观测延迟约束）

最终通过**无头确定性循环赛（战斗 50%）+ 双盲评测（外形 20% + 动作 30%：好读 / 好看 / 流畅）**给出 0–100 综合总评。

---

## 在线体验

直接访问 **[https://agent-fighting-arena.pages.dev](https://agent-fighting-arena.pages.dev)**（纯浏览器运行，支持键盘手操与 AI 实时对战）：

- **角色库（`?mode=roster`）**：浏览公共角色、定制角色与 S1 / S2 参赛模型作品，支持 3D 自由旋转预览与招式动作回放。
- **对战台（`?mode=fight`）**：支持 **本地双人**、**人机对战（手操 vs 模型 `brain.js`）**、**AI 观战**。
- **赛事与总评（`?mode=board`）**：查看 S2 赛季（17 个模型/宿主参赛配置 + 5 个锚点）综合总评柱状图、95% 置信区间与交叉胜率表。
- **确定性回放（`?mode=replay`）**：任意对局仅存输入与种子，网页端逐帧重演并校验哈希检查点。

---

## 仓库架构

```text
packages/
  spec/          # 角色包协议、招式表校验与编译
  sim/           # 确定性 2.5D 60fps 格斗核心模拟器（支持规则多版本回放）
  balance/       # 招式预算平衡公式与自动诊断
  ai-runtime/    # QuickJS WASM 沙箱（隔离执行 brain.js，确定性时间/内存限制）
  blender-kit/   # 标准人形骨架、程序化部件与姿态工具包（Python / bpy）
  bake/          # 角色构建器、判定框烘焙与视觉预算校验
  harness/       # 无头对局调度、回放录制与检查点校验
  render/        # Babylon.js 3D 渲染器、舞台光照与特效系统
  agent-kit/     # 面向 Coding Agent 的 MCP 服务、预览与陪练工具链
  eval/          # 隔离战役调度、循环赛、Bradley–Terry 盲评总评与版本发布
apps/
  arena/         # Vite + Babylon.js 网页竞技场（角色 / 对战 / 赛事 / 回放 / 盲评）
fighters/        # 公共与陪练角色源码
stages/          # 模块化 3D 战斗舞台（GLB）
eval/            # 锚点角色、练习池、战役配置、盲评投票与版本化赛果
docs/            # 规格文档、实施计划、部署指南与项目记忆
```

---

## 本地运行

### 环境要求
- **Node.js** `>= 24`
- **pnpm** `11.1.1`（`corepack enable`）
- **可选（仅构建/烘焙新角色时需要）**：Blender `4.5.x`（设置环境变量 `ARENA_BLENDER=/path/to/blender` 或加入 `PATH`）或 Docker 镜像（`pnpm docker:image`）

### 常用命令

```bash
# 安装依赖
pnpm install

# 类型检查与单元测试（不含 Blender 集成测试，无需安装 Blender）
pnpm typecheck
pnpm test

# 准备公共角色产物并启动本地网页竞技场（http://127.0.0.1:5190）
pnpm arena:prepare
pnpm arena

# 生产构建前端
pnpm --filter @arena/app build
```

如需将网页端部署到 **Cloudflare Pages + R2**，参见 [Cloudflare 部署指南](docs/guides/deploy-cloudflare.md)。

---

## 核心文档导航

- [v0.3 规则与角色包设计规格](docs/specs/2026-11-25-agent-fighting-arena-design-v0.3.md)
- [赛季总评与盲评设计（战斗 / 外形 / 动作）](docs/specs/2026-12-05-season-overall-score-design.md)
- [Agent 接入说明（`agent-kit`）](packages/agent-kit/README.md) · [评测与战役说明](eval/README.md)
- [Cloudflare Pages + R2 部署指南](docs/guides/deploy-cloudflare.md)
- [参与贡献指南](CONTRIBUTING.md) · [安全说明](SECURITY.md)

---

## 开源许可

- **代码许可**：本项目全部源代码采用 [MIT License](LICENSE)。
- **作品与数据许可**：角色作品、回放、赛果数据以及 `apps/arena/public/bgm/` 下的 4 首配乐（由本机音乐模型生成，无第三方版权负担）采用 [CC BY 4.0](LICENSE-CONTENT) 发布。
