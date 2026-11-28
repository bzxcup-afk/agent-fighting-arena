# P2b 验收：模型从零制作角色并报名（含 Blender 桥与预览）

> **状态：等待用户安排验收。**

## 1. 验收设置

- 工作区：`runs/p2b-accept/ws1`（MCP 配置 `.mcp.json`，任务 `TASK.md`，说明 `SKILL.md`）
- 题目：造一位能诱使对手挥空、再贴身反击的格斗家（缺省题目，与 P2a 一致，便于对比）
- 限额：构建 30、预览 40、对练 50、3 小时
- 本期新工具：
  - `blender_exec(code, reset?, load?)`：在常驻 Blender 4.5 会话中执行 `bpy` 代码（全部留档于 `.arena/blender.jsonl`）
  - `blender_view(view?, action?, frame?)`：Workbench 渲染当前会话截图（输出至 `views/`，不计次数）
  - `arena_render_preview(id, move?)`：对战渲染器三视图与招式关键帧截图（含红=攻击、青=受击延伸判定圆，输出至 `previews/`，限额 40 次）

## 2. 模型与宿主

（待验收完成后填写）

## 3. 结果

（待验收完成后填写）

## 4. 摩擦点

（待验收完成后填写）

## 5. 与 P2a 验收的对比

（待验收完成后与 [P2a 验收报告](p2a-acceptance.md) 对比填写）

## 6. 建议

（待验收完成后按 P2b 补丁 / P2c / P2d 分组填写）
