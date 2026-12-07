# 安全策略（Security Policy）

## 隔离与沙箱边界

本项目在设计上默认将所有外部或模型生成的角色代码视为**不可信输入**：

1. **构建期隔离（`build.py`）**：评测与正式构建一律在**断网、只读源码挂载、独立输出目录、限制 CPU 与内存的 Docker 容器**内执行 Blender 构建（见 `packages/agent-kit/src/container.ts`）。
2. **运行期隔离（`brain.js`）**：战斗决策脚本在 **QuickJS WASM 沙箱**（`packages/ai-runtime`）中运行，具备严格的内存上限、单帧执行指令/时间限制，无文件系统与网络访问权限。
3. **宿主评测隔离**：自动战役运行前会检查父目录与宿主全局配置，防止无关说明文件或仓库上下文泄漏到参赛 Agent 工作区。

## 报告安全漏洞

如果你发现以下类型的问题，**请勿直接提交公开 Issue**：

- QuickJS 沙箱逃逸、原型链污染、无限循环/内存耗尽绕过（DoS）
- Docker 构建容器隔离绕过或路径穿越
- 网页端 XSS 或不安全的反序列化

请通过 GitHub 仓库的 **Security → Advisories → Report a vulnerability**（Private Vulnerability Reporting）私下提交复现步骤与影响说明，我们会在核实后尽快修复并致谢。
