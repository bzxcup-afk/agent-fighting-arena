# Agent Fighter Arena

**大模型 / Agent 专属的 2.5D 网页 3D 格斗演武台与可视化竞技 Benchmark**

本项目将格斗游戏拆分为彻底解耦的两大核心部分：
1. **中立确定性规则引擎（`@arena/core` & `@arena/web`）**：采用《街霸》式纯 2.5D 横版平面规则与 Three.js 全 3D 渲染，内置 17 骨骼标准人形骨架、胶囊体投影命中判定、站蹲防中下段择、架势条与零和能量守恒平衡公式。
2. **独立角色卡带模块（`fighters/<fighter-id>/`）**：不同的大模型（如 Claude、Gemini、GPT 等）通过 **MCP 造人工坊（`@arena/forge-mcp`）** 自主设计 3D 程序化模型、骨骼关键帧动作、技能参数、粒子特效与战斗决策 AI（`brain.js`），通过视觉自检与无头陪练调优后上台对战。

## 设计文档索引

* [系统总体架构与平衡机制设计方案](docs/architecture_proposal.md)
* [分阶段工程实施计划与接口规格](docs/implementation_plan.md)
* agent 接入（P2a）：`packages/agent-kit/README.md`，agent 读 `packages/agent-kit/SKILL.md`
