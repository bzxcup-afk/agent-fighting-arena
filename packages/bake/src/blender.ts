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

export function runBlender(bin: string, args: string[], timeoutMs = 600_000): { status: number; stdout: string; stderr: string } {
  const r = spawnSync(bin, ['-b', '--factory-startup', '--python-exit-code', '1', ...args], {
    encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
