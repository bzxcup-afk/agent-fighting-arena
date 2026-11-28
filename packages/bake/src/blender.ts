import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const KIT_DIR = fileURLToPath(new URL('../../blender-kit/', import.meta.url));
export const KIT_TESTS = fileURLToPath(new URL('../../blender-kit/tests/run.py', import.meta.url));
export const BLENDER_CANDIDATES = [
  'E:/webgame/tools/blender-4.5.10-windows-x64/blender.exe',
  'D:/Programs/Blender/blender-4.5.9-windows-x64/blender.exe',
];

/** 设置了 ARENA_BLENDER 就只认它（不存在则返回 null）；否则依次尝试已知路径 */
export function findBlender(): string | null {
  const env = process.env.ARENA_BLENDER;
  if (env) return existsSync(env) ? env : null;
  return BLENDER_CANDIDATES.find(p => existsSync(p)) ?? null;
}

export interface BlenderRun { status: number; stdout: string; stderr: string; error?: string; signal?: string }

/**
 * Blender 子进程的环境：固定 Python 的字符串哈希种子。
 * 不固定时每次启动的 set / dict 遍历顺序不同，部件网格的三角形索引顺序跟着变，fighter.glb 就不是逐字节确定的。
 */
export const blenderEnv = (): NodeJS.ProcessEnv => ({ ...process.env, PYTHONHASHSEED: '0' });

export function runBlender(bin: string, args: string[], timeoutMs = 600_000): BlenderRun {
  const r = spawnSync(bin, ['-b', '--factory-startup', '--python-exit-code', '1', ...args], {
    encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, env: blenderEnv(),
  });
  const out: BlenderRun = { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  if (r.error) out.error = r.error.message;
  if (r.signal) out.signal = r.signal;
  return out;
}

/** 退出码的可读形式：Windows 的 NTSTATUS（如 0xC0000022）用十六进制显示 */
export const formatExit = (status: number): string => (status > 255 || status < -1 ? `0x${(status >>> 0).toString(16).toUpperCase()}` : String(status));
