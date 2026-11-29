import { execFileSync } from 'node:child_process';

/** 引擎代码的版本 */
export interface EngineState { commit: string; dirty: boolean }

/**
 * HEAD 提交，以及 packages/ 下有没有未提交的改动（含未跟踪的新文件）。
 * 只看 packages/：文档、配置的改动不影响对局。不在 git 仓库里返回 null。
 */
export function engineState(cwd: string): EngineState | null {
  const git = (args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
  try {
    return { commit: git(['rev-parse', 'HEAD']), dirty: git(['status', '--porcelain', '--', 'packages']) !== '' };
  } catch {
    return null;
  }
}
