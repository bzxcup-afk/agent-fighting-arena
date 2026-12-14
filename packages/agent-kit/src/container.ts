import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { BuildReport } from '@arena/bake';
import type { Builder } from './build';

import { skeletonEnv } from '@arena/bake/blender';

export function skeletonArgs(): string[] {
  return Object.entries(skeletonEnv()).flatMap(([key, value]) => ['-e', key + '=' + value]);
}

export const IMAGE = 'arena-build:4.5.10';

export function parseDockerBin(spec = 'docker'): { cmd: string; prefix: string[] } {
  const i = spec.indexOf('|');
  if (i < 0) return { cmd: spec, prefix: [] };
  return { cmd: spec.slice(0, i), prefix: [spec.slice(i + 1)] };
}

export function ensureDockerImage(docker = 'docker', image = IMAGE): void {
  const { cmd, prefix } = parseDockerBin(docker);
  try {
    execFileSync(cmd, [...prefix, 'version'], { stdio: 'pipe', timeout: 10_000, windowsHide: true });
  } catch {
    throw new Error('Docker 没有运行：启动 Docker Desktop');
  }
  try {
    execFileSync(cmd, [...prefix, 'image', 'inspect', image], { stdio: 'pipe', timeout: 10_000, windowsHide: true });
  } catch {
    throw new Error('没有构建镜像：先运行 pnpm docker:image');
  }
}

/** 镜像的内容 id（`docker image inspect` 的 Id，形如 sha256:…）。标签可以被重新指向，id 不会。取不到返回 null */
export function dockerImageId(docker = 'docker', image = IMAGE): string | null {
  const { cmd, prefix } = parseDockerBin(docker);
  try {
    const out = execFileSync(cmd, [...prefix, 'image', 'inspect', '--format', '{{.Id}}', image], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000, windowsHide: true,
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

export function dockerRunArgs(o: { image: string; src: string; out: string; name: string; balance?: string }): string[] {
  return [
    'run', '--rm', '--name', o.name, '--network', 'none', '--memory', '4g', '--cpus', '2', ...skeletonArgs(),
    '-v', `${o.src}:/work/src:ro`, '-v', `${o.out}:/work/out`,
    o.image, 'node', '--import', 'tsx', 'packages/bake/src/cli.ts', 'build', '/work/src', '--out', '/work/out', '--json',
    ...(o.balance ? ['--balance', o.balance] : []),
  ];
}

export function containerBuilder(o: { docker?: string; image?: string; timeoutMs?: number } = {}): Builder {
  const docker = o.docker ?? 'docker';
  const image = o.image ?? IMAGE;
  const timeoutMs = o.timeoutMs ?? 600_000;
  return async (dir: string, opts?: { outDir?: string; balance?: string }): Promise<BuildReport> => {
    ensureDockerImage(docker, image);
    const { cmd, prefix } = parseDockerBin(docker);
    const src = resolve(dir);
    const outDir = resolve(opts?.outDir ?? join(src, 'out'));
    mkdirSync(outDir, { recursive: true });
    const name = `${process.env.ARENA_RUN_ID ?? 'arena'}-build-${randomUUID().slice(0, 8)}`;
    const args = dockerRunArgs({ image, src, out: outDir, name, ...(opts?.balance ? { balance: opts.balance } : {}) });

    return new Promise<BuildReport>((ok, fail) => {
      const proc = spawn(cmd, [...prefix, ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      proc.stdout.on('data', d => { stdout += d; });
      proc.stderr.on('data', d => { stderr += d; });
      const timer = setTimeout(() => {
        timedOut = true;
        try { execFileSync(cmd, [...prefix, 'rm', '-f', name], { stdio: 'ignore', timeout: 10_000, windowsHide: true }); } catch { /* 忽略清理失败 */ }
        proc.kill();
      }, timeoutMs);
      proc.on('error', e => {
        clearTimeout(timer);
        fail(new Error(`容器构建进程启动失败：${e.message}`));
      });
      proc.on('exit', code => {
        clearTimeout(timer);
        if (timedOut) {
          fail(new Error(`容器构建超时（${Math.round(timeoutMs / 1000)} 秒），已强制清理容器 ${name}`));
          return;
        }
        const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
        const last = lines.at(-1);
        if (last) {
          try {
            const report = JSON.parse(last) as BuildReport;
            if (typeof report === 'object' && report !== null && 'ok' in report) {
              ok({ ...report, outDir });
              return;
            }
          } catch { /* 不是 JSON，按环境错误抛出 */ }
        }
        fail(new Error(`容器构建异常退出（退出码 ${code ?? '—'}）：${(stderr || stdout).slice(-1000)}`));
      });
    });
  };
}
