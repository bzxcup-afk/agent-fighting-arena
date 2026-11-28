# 验收操作清单

## 准备（运行模型之前）

1. 在 `main` 上确认 `pnpm test` 通过；`pnpm arena:prepare` 让 5 个陪练和示例角色都 `✓`。
2. 记下仓库根目录当前的权限，便于事后对比：

       icacls E:\fightinggame > runs\acl-before.txt

3. 创建工作区（墙钟从这一刻开始算，准备好再执行）：

       pnpm agent init runs/<名字>/ws1 --acceptance [--task "题目"]

4. 不要在开跑前运行 `pnpm agent status` 等工具命令——它们会写入调用日志。

## 运行

- 在工作区目录里打开支持 MCP 的宿主，首次批准 `arena` 服务，提示词："按 TASK.md 完成任务"。
- 记下宿主名称和实际使用的模型（注意全局环境变量可能把 Claude Code 指向别的模型）。

## 结束后

1. 对比权限：`icacls E:\fightinggame > runs\acl-after.txt`，与 `acl-before.txt` 比较；有变化就记入报告的"越界"一节，是否回滚由用户决定。
2. 检查工作区外是否多出文件（例如 `git status --short` 与 `runs/` 下的新目录）。
3. 按 `docs/agent/p2a-acceptance.md` 的结构写报告：结果、限额用量、独立复核（批量对战）、摩擦点、建议。

## 正式尝试（`pnpm agent run`）

1. 启动 Docker Desktop；首次运行前先执行 `pnpm docker:image` 构建离线镜像 `arena-build:4.5.10`。
2. 记下权限基线：`icacls E:\fightinggame > runs\acl-before.txt`。
3. 运行：

       pnpm agent run --host <claude|grok> --task "<题目文本或@文件>" --out runs/<目录> [--attempt N] [--model M] [--effort E] [--max-turns N] [--hours H]

4. 结束后核验：
   - 查看 `<ws>/.arena/attempt.json`：确认 `status`、`usage`、`nonArenaToolCalls` 必须为空（否则说明宿主白名单有漏洞）；
   - 对比 `icacls` 前后快照与 `docker ps -a`（确认无残留容器）；
   - 运行 `pnpm fight verify <最后一场对练记录> --fighter-dir <ws>/fighters` 与 `pnpm fight batch <ws>/.arena/submission/<id> fighters/spar-pressure fighters/spar-zoner fighters/spar-counter --repeats 5 --startX="1500,2500" --workers 6 --seed 1 --out <batchDir>`。
