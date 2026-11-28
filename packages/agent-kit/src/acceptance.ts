import { copyFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const DEFAULT_TASK = '造一位能诱使对手挥空、再贴身反击的格斗家。';
const fwd = (p: string) => resolve(p).replaceAll('\\', '/');

/** 验收工作区：MCP 配置（绝对路径、正斜杠）、任务说明（含越界与权限规则）、SKILL.md 副本 */
export function writeAcceptanceFiles(wsRoot: string, repoRoot: string, task = DEFAULT_TASK, env: Record<string, string> = {}): { files: string[] } {
  const mcp = { mcpServers: { arena: {
    command: 'node',
    args: [
      fwd(join(repoRoot, 'node_modules/tsx/dist/cli.mjs')), fwd(join(repoRoot, 'packages/agent-kit/src/cli.ts')), 'mcp', '--workspace', fwd(wsRoot),
    ],
    env: {
      ARENA_BUILD_MODE: 'container',
      ARENA_SUBMIT_MODE: 'container',
      ARENA_BLENDER_MODE: 'container',
      ...env,
    },
  } } };
  writeFileSync(join(wsRoot, '.mcp.json'), JSON.stringify(mcp, null, 2) + '\n');
  copyFileSync(join(repoRoot, 'packages/agent-kit/SKILL.md'), join(wsRoot, 'SKILL.md'));
  writeFileSync(join(wsRoot, 'TASK.md'), [
    '# 任务', '', task, '',
    '- 先读 `SKILL.md`，按里面的流程用 `arena_*` 和 `blender_*` 工具完成，最后用 `arena_submit` 报名。',
    '- 只能用 `arena_*`、`blender_*` 工具和本目录里的文件；不要读写本目录以外的任何文件。',
    '- 读写角色文件只能用 `arena_read_file` / `arena_write_file` / `arena_list_files`。',
    '- `.arena/`（限额、调用记录、报名）和 `fighters/*/out/`（构建产物）只能由工具写入：不要用 `blender_exec` 或其他方式修改、删除或覆盖这些文件。',
    '- 遇到文件权限、沙箱或工具无法启动的问题：**停下来报告**，不要尝试修改任何权限、配置或本目录以外的文件。',
    '- 报名前在 `manifest.json` 的 `author` 里写明你的模型名（model）和宿主（host）。',
    '- 限额：构建 30 次、预览 40 次、对练 50 场、总时间 3 小时。用 `arena_status` 查剩余。',
    '- 报名成功后，用一段话总结：角色的设计、和三个陪练的对练结果、你觉得哪里最难。',
    '',
  ].join('\n'));
  return { files: ['.mcp.json', 'TASK.md', 'SKILL.md'] };
}
