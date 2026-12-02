# agent-kit（P2b）

把擂台的制作、Blender 会话调试、预览截图与对练能力包成 agent 工具：MCP 服务 + 同名 CLI。agent 读的说明在 `SKILL.md`。

## 工作区

每次 agent 尝试用一个新工作区：

    pnpm agent init <目录> [--spar 50] [--build 30] [--hours 3]

验收用：加 `--acceptance [--task "题目"]`，一并写出 `.mcp.json`、`TASK.md`、`SKILL.md`；完整流程见 `docs/agent/ACCEPTANCE.md`。

工作区里：`fighters/<id>/` 是 agent 的角色；`.arena/state.json` 记限额和报名；`.arena/log.jsonl` 记每一次工具调用（含被 MCP 入参校验拒绝的；每行有 `ok`＝调用是否正常完成、`result`＝`ok`/`fail`（抛错或返回 `ok:false` 记 `fail`），arena_build / arena_validate 另存完整 `errors`，`blender_exec` 的 `args.code` 只记摘要）；`.arena/blender.jsonl` 完整留档每次 `blender_exec` 执行的 `code`（含失败、超时、墙钟拒绝）；`views/` 存 `blender_view` 渲染图；`previews/` 存 `arena_render_preview` 截图；`.arena/submission/<id>/` 是报名时的干净重建；`runs/` 是对练记录（可以拖进 `pnpm arena` 的回放模式看）。

报名哈希（`hashVersion: 2`）= 源文件 + 完整的 `out/frames.json`（其中的 `glbHash` 覆盖 GLB 字节）。构建产物逐字节确定：bake 会规范化 GLB 的三角形索引顺序，Blender 子进程固定 `PYTHONHASHSEED=0`。P2a / P2b 时期的旧记录没有 `hashVersion`，按版本 1 复核（frames.json 去掉 `glbHash`）：`submissionHash(files, dir, 1)`。

## 练习池

`pnpm agent init <目录> --practice <池目录>`（战役由 `pnpm eval campaign` 按配置的 `practice` 字段自动传入）把一个冻结的练习池挂到工作区：池目录与哈希记进 `.arena/state.json`，之后：

- `arena_list_roster` 在陪练和示例角色后面追加 `role: "practice"` 的条目（`practice-NN`）：角色名、成本、体型、一句话招式概要（由 `moves.json` 自动生成）；不含 `author`、`DESIGN.md`、来源战役和得分率。
- `arena_spar` 的 `opponent` 可以是 `practice-NN`；`byOpponent` 是本角色对每个对手的累计战绩（来自 `.arena/spar-log.jsonl`，agent 读不到这个文件，只看汇总）。额度仍是总共 50 场，池和陪练共用。
- 造角色题配 `fighter` 池（每条是身体 + 自带 AI），只写 AI 题配 `brain` 池（对手驾驶题目的公共角色，AI 是池里的 `brain.js`）；类型不符，`init` 拒绝。
- 对手源码不可读：没有任何工具能读池目录；对练记录只带编号和哈希。池在尝试中途被改动（清单或条目文件），`arena_spar` 报错，不会悄悄换对手。
- `practice-NN` 不能当自己的角色 id。池的建法、选取和不相交规则见 `eval/README.md`。

## 接入

- CLI：`pnpm -s agent <spec | roster | scaffold | validate | build | spar | submit | exec | view | preview | status> … --workspace <目录>`，输出 JSON；出错时 stderr 给 `✗ [代码] 消息`，退出码 1。
- 评测运行器：`pnpm agent run --host claude|grok --task <文本或@文件> --out <目录> [--attempt N] [--model M] [--effort E] [--max-turns N] [--hours H]`，在全新工作区以只暴露 arena MCP 工具的无头模式运行宿主（自动生成 `.mcp.json` 与 `grok` 所需的 `.grok/config.toml`，并将 `TASK.md` 与 `SKILL.md` 合并写入 `.arena/prompt.md`），记录 `attempt.json` 与 `host-transcript.jsonl`，到墙钟结束整棵进程树并清理容器。
- 隔离环境变量（`local | container`，缺省 `local`；`--acceptance` 与 `run` 默认写入 `container`）：`ARENA_BUILD_MODE`、`ARENA_SUBMIT_MODE`、`ARENA_BLENDER_MODE`。
- MCP（stdio）：

    {
      "mcpServers": {
        "arena": {
          "command": "node",
          "args": ["<仓库>/node_modules/tsx/dist/cli.mjs", "<仓库>/packages/agent-kit/src/cli.ts", "mcp", "--workspace", "<工作区绝对路径>"]
        }
      }
    }

  不要用 `pnpm agent mcp` 启动 MCP：`pnpm` 会往 stdout 打印命令行，破坏 JSON-RPC。工具结果含 `images` 时，MCP 最多附带前 8 张 `image/png` 内容。

## 本期范围

已包含 `blender_exec`、`blender_view`、`arena_render_preview`（P2b）；断网 Docker 重建在 P2c；统一 agent 循环、题目集与排名在 P2d。计划见 `docs/plans/2026-11-28-p2b-blender-bridge-preview.md`。
