import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { skeletonEnv } from '@arena/bake/blender';
import { ACTIVE_BALANCE, type BalanceParams } from '@arena/spec';
import { DEFAULT_LIMITS, type Limits } from './workspace';

export const DEFAULT_TASK = '造一位能诱使对手挥空、再贴身反击的格斗家。';
const fwd = (p: string) => resolve(p).replaceAll('\\', '/');

/** 验收工作区：MCP 配置（绝对路径、正斜杠）、任务说明（含越界与权限规则）、SKILL.md 副本 */
/** SKILL.md 的平衡版本占位符：{{BALANCE}} = 版本名，{{V5}} = 必杀技无敌帧上限公式 */
export function renderSkill(text: string, bal: BalanceParams): string {
  const v5 = bal.limits.specialInvuln;
  return text.replaceAll('{{BALANCE}}', bal.version).replaceAll('{{V5}}', v5 ? `min(前摇 − ${v5.startupMinus}, ${v5.max})` : '不单独限制');
}

export function writeAcceptanceFiles(wsRoot: string, repoRoot: string, task = DEFAULT_TASK, env: Record<string, string> = {}, o: { ai?: { fighter: string }; /** 工作区实际限额（写进 TASK.md）；缺省 DEFAULT_LIMITS */ limits?: Limits; /** 工作区固定的平衡版本（填进 SKILL.md 的占位符）；缺省为当前生效版本 */ balance?: BalanceParams } = {}): { files: string[] } {
  const lim = o.limits ?? DEFAULT_LIMITS;
  const mcp = { mcpServers: { arena: {
    command: 'node',
    args: [
      fwd(join(repoRoot, 'node_modules/tsx/dist/cli.mjs')), fwd(join(repoRoot, 'packages/agent-kit/src/cli.ts')), 'mcp', '--workspace', fwd(wsRoot),
    ],
    env: {
      ARENA_BUILD_MODE: 'container',
      ARENA_SUBMIT_MODE: 'container',
      ARENA_BLENDER_MODE: 'container',
      ...skeletonEnv(),
      ...env,
    },
  } } };
  writeFileSync(join(wsRoot, '.mcp.json'), JSON.stringify(mcp, null, 2) + '\n');
  writeFileSync(join(wsRoot, 'SKILL.md'), renderSkill(readFileSync(join(repoRoot, o.ai ? 'packages/agent-kit/SKILL-ai.md' : 'packages/agent-kit/SKILL.md'), 'utf8'), o.balance ?? ACTIVE_BALANCE));
  const lines = o.ai ? [
    '# 任务', '', task, '',
    `- 本题只写 AI：角色是公共的（\`fighters/mirror/\`，与示例角色 ${o.ai.fighter} 相同），所有参赛者用同一个角色。先读 \`SKILL.md\`。`,
    '- 只能用 `arena_*` 工具和本目录里的文件；不要读写本目录以外的任何文件。',
    '- 只能写 `fighters/mirror/` 里的 `brain.js`、`manifest.json`、`DESIGN.md`；招式、外形和构建产物不能改。',
    '- 遇到文件权限、沙箱或工具无法启动的问题：**停下来报告**，不要尝试修改任何权限、配置或本目录以外的文件。',
    '- 报名前在 `manifest.json` 的 `author` 里写明你的模型名（model）和宿主（host）。',
    '- 限额（对练场数、总时间）用 `arena_status` 查。',
    '- 报名成功后，用一段话总结：AI 的思路、对练结果、你觉得哪里最难。',
    '',
  ] : [
    '# 任务', '', task, '',
    '- 先读 `SKILL.md`，按里面的流程用 `arena_*` 和 `blender_*` 工具完成，最后用 `arena_submit` 报名。',
    '- 只能用 `arena_*`、`blender_*` 工具和本目录里的文件；不要读写本目录以外的任何文件。',
    '- 读写角色文件只能用 `arena_read_file` / `arena_write_file` / `arena_list_files`。',
    '- `.arena/`（限额、调用记录、报名）和 `fighters/*/out/`（构建产物）只能由工具写入：不要用 `blender_exec` 或其他方式修改、删除或覆盖这些文件。',
    '- 遇到文件权限、沙箱或工具无法启动的问题：**停下来报告**，不要尝试修改任何权限、配置或本目录以外的文件。',
    '- 报名前在 `manifest.json` 的 `author` 里写明你的模型名（model）和宿主（host）。',
    `- 限额：构建 ${lim.build} 次、预览 ${lim.preview} 次、对练 ${lim.spar} 场、总时间 ${lim.wallMs / 3_600_000} 小时。用 \`arena_status\` 查剩余。`,
    '- 报名成功后，用一段话总结：角色的设计、和三个陪练的对练结果、你觉得哪里最难。',
    '',
  ];
  writeFileSync(join(wsRoot, 'TASK.md'), lines.join('\n'));
  return { files: ['.mcp.json', 'TASK.md', 'SKILL.md'] };
}
