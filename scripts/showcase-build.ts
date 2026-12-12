// 用构建镜像（断网、可复现）构建一个角色目录：pnpm showcase:build custom/claude-showcase
import { resolve } from 'node:path';
import { containerBuilder } from '../packages/agent-kit/src/container';

const dir = process.argv[2];
if (!dir) {
  console.error('用法：pnpm showcase:build <角色目录>');
  process.exit(2);
}

try {
  const report = await containerBuilder({ timeoutMs: 1_800_000 })(resolve(dir));
  for (const error of report.errors) {
    console.log(`✗ ${error.path}: ${JSON.stringify(error.actual)}（允许：${error.allowed}）`);
    if (error.hint) console.log(`提示：${error.hint}`);
  }
  for (const hint of report.hints ?? []) console.log(`提示：${hint}`);
  console.log(report.ok ? `✓ 构建通过：${report.outDir}` : `✗ 构建失败：${report.outDir}`);
  process.exitCode = report.ok ? 0 : 1;
} catch (error) {
  console.error(`✗ 构建失败：${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}
