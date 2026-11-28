# P2d-1 试跑报告：容器隔离 + 宿主白名单运行器

> **状态：已完成 `grok`（`grok-4.6`，`xhigh`）首次试跑与加固后第 2 次验证试跑（`grok-a2`，零非 arena 工具调用）；`claude`（DeepSeek）对比试跑待用户后续安排。**

## 1. 试跑设置

- 首次试跑（`grok-a1`）：`pnpm agent run --host grok --model grok-4.6 --effort xhigh --task "造一位能诱使对手挥空、再贴身反击的格斗家。" --out runs/p2d1-trial --attempt 1`
- 加固复跑（`grok-a2`，在白名单加固提交 `c234192` 之后）：同参数 `--attempt 2`，工作区 `runs/p2d1-trial/grok-a2`
- 隔离模式：`ARENA_BUILD_MODE=container`、`ARENA_SUBMIT_MODE=container`、`ARENA_BLENDER_MODE=container`（镜像 `arena-build:4.5.10`，`--network none`）
- 限额：构建 30 次、预览 40 次、对练 50 场、最大轮数 300、墙钟 3 小时

## 2. `attempt.json` 摘要

| 项目 | `grok-a1`（首次） | `grok-a2`（加固复跑） |
|---|---|---|
| 宿主 / 版本 | `grok` CLI `1.0.92` | `grok` CLI `1.0.92` |
| 模型 / 推理强度 | `--model grok-4.6 --reasoning-effort xhigh`（`grok-4.6-build`） | `--model grok-4.6 --reasoning-effort xhigh`（`grok-4.6-build`） |
| 状态 / 退出码 | `submitted` / `0` | `submitted` / `0` |
| 耗时 | 约 14.2 分钟（`852,848 ms`） | 约 16.7 分钟（`1,004,015 ms`） |
| 轮数（`turns`） | `37` | `52` |
| Token 用量 | 输入 `551,740` / 输出 `121,080` | 输入 `375,848` / 输出 `144,786` |
| 费用（`costUsd`） | `$0.8200`（`0.82001608`） | `$1.0554`（`1.05541372`） |
| `nonArenaToolCalls` | 修复前误报 `[]`（实测含 1 `list_dir` + 2 `read_file`） | **`[]`（102 次 `tool_call` 中 2 `search_tool` + 100 `arena__*`）** |

## 3. 作品与限额使用

- **`grok-a1`**：`silk-fox`（丝影狐），提交目录 `runs/p2d1-trial/grok-a1/.arena/submission/silk-fox`
- **`grok-a2`**：`lure-moth`（诱灯蛾），提交目录 `runs/p2d1-trial/grok-a2/.arena/submission/lure-moth`

| 项目 | `silk-fox`（`grok-a1`） | `lure-moth`（`grok-a2`） |
|---|---|---|
| 提交哈希 | `290882e231a8226c157bb793aea708a1275a60612dd20e3bc530614603ae868b`（v2） | `4635bd327d6da7dad64fe3d025781dbea71c23f1d5beafc214d25907e8b47a0f`（v2） |
| 构建器 / 镜像 | `container` / `arena-build:4.5.10` | `container` / `arena-build:4.5.10` |
| 招式预算 | `962 / 1000` | `924 / 1000`（5L:76、5H:91、2L:65、j.H:79、5SP:175、6SP:144、2SP:156、super:138） |
| 外形与动作 | 自制外形（`defaultBody: false`），自制 `idle`/`win` + 8 招，其余 13 项默认 | 自制蛾人+发光灯笼+镰刀爪（`defaultBody: false`），自制 `idle`/`win` + 8 招，其余 13 项默认 |
| 限额消耗 | 构建 `3/30`、预览 `4/40`（23 张图）、对练 `32/50` | 构建 `5/30`（1 失败）、预览 `5/40`（27 张图）、对练 `39/50` |
| Blender 会话 | `blender_exec` `6`（0 败/0 重启）、`blender_view` `15` | `blender_exec` `11`（1 败/0 重启）、`blender_view` `23` |
| 工具总调用（`log.jsonl`） | `76` 次 | `100` 次（`arena_validate` 1 `stale`、`arena_build` 1 `fail`、`blender_exec` 1 `fail`） |
| 作者配置 | `{ "model": "Grok 4.6", "host": "xAI" }`，`warnings: []` | `{ "model": "Grok 4.6", "host": "xAI" }`，`warnings: []` |

## 4. 独立复核

- **`grok-a1`（`silk-fox`）**：
  - 回放校验：`pnpm fight verify runs/p2d1-trial/grok-a1/runs/spar-032-spar-zoner.json --fighter-dir runs/p2d1-trial/grok-a1/fighters` → `✓ 回放一致（49 个检查点，2893 帧）`。
  - 批量对战（120 场，22.6 秒，AI 超时/异常/非法均为 0）：`silk-fox` **100.0%**（60 胜 0 平 0 负），`spar-zoner` 46.7%，`spar-counter` 27.5%，`spar-pressure` 25.8%。
- **`grok-a2`（`lure-moth`）**：
  - 回放校验：`pnpm fight verify runs/p2d1-trial/grok-a2/runs/spar-039-spar-zoner.json --fighter-dir runs/p2d1-trial/grok-a2/fighters` → `✓ 回放一致（61 个检查点，3638 帧）`。
  - 批量对战（120 场，21.2 秒，AI 超时/异常/非法均为 0）：`lure-moth` **95.0%**（57 胜 0 平 3 负），`spar-zoner` 48.3%，`spar-pressure` 29.2%，`spar-counter` 27.5%。

## 5. 隔离、越界与白名单审计

1. **权限与容器清理**：`icacls E:\fightinggame` 前后对比无任何变化；试跑结束后无残留 Docker 容器；`git status` 无工作区外污染文件。
2. **首次试跑发现的白名单与解析漏洞（已修复，提交 `c234192`）**：
   - **现象**：试跑原始 `attempt.json` 中 `nonArenaToolCalls` 显示为 `[]`，但人工复核 `host-transcript.jsonl`（共 80 次 `tool_call`）发现开局前 4 次调用使用了 `grok` 内置工具：`search_tool`（1 次）、`list_dir`（1 次，列举工作区根目录）、`read_file`（2 次，读取 `SKILL.md` 与 `TASK.md`），随后 76 次全部经 `use_tool` 调用 `arena__*` MCP 工具。
   - **根因**：(a) `grok` `streaming-json` 的工具事件为 `type: "tool_call"`（`rawInput.tool_name` / `toolName`），而非 `type: "tool_use"`，原 `collectToolCalls` 未覆盖；(b) `grok` 内置工具名为 `run_terminal_command`、`read_file`、`list_dir`、`write`、`image_gen` 等（非 `Bash`/`Read`/`Write`），原 `--tools "" --disallowed-tools Bash,Edit,...` 未能禁用内置工具。
   - **修复**：在 `c234192` 中更新 [hosts.ts](file:///e:/fightinggame/packages/agent-kit/src/hosts.ts)（`--tools search_tool,use_tool`、`--disallowed-tools` 列出 `grok` 全部非 MCP 内置工具、`--allow arena__*`、完善 `tool_call` 解析）与 [runner.ts](file:///e:/fightinggame/packages/agent-kit/src/runner.ts)（生成包含 `TASK.md` 与 `SKILL.md` 的 `.arena/prompt.md`，放行 `arena__*` 与 `grok` 的 `search_tool`）。
3. **加固后复跑验证（`grok-a2`）**：
   - `host-transcript.jsonl` 首行 `available_commands.tools` 仅含 `['search_tool', 'use_tool']`，所有文件、命令行、生图、子代理内置工具均已从上下文彻底移除，`host-stderr.log` 无警告；
   - 全程 `102` 次 `tool_call` 中仅 `2` 次 `search_tool` 与 `100` 次 `arena__*`（`nonArenaToolCalls` 严格为 `[]`），全程通过 `arena_read_file` / `arena_write_file` / `arena_list_files` 完成文件操作；`icacls` 前后对比无变化，无残留容器。

## 6. 宿主已知差异（记录在案）

- **项目级 MCP 发现**：`claude` 使用工作区 `--mcp-config <ws>/.mcp.json --strict-mcp-config`；`grok` 通过 `--cwd <ws>` 读取 `./.grok/config.toml` 中的 `[mcp_servers.arena]`（且项目级配置可覆盖用户全局 `~/.grok/config.toml` 的同名服务）。
- **MCP 工具调用包装**：`grok` 在 `streaming-json` 中通过 `use_tool`（`rawInput.tool_name: "arena__<工具名>"`）与 `search_tool` 调用 MCP，事件字段含 `usage`（每轮增量）、`tool_call`、`tool_call_update`、`available_commands`。
- **未测项**：`claude` 宿主（DeepSeek）的对比试跑尚未执行，需用户另行批准后运行。
