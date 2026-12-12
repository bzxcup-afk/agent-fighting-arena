import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { IMAGE, parseDockerBin } from './container';

/** 构建镜像拷进去的仓库内容（与 docker/build/Dockerfile 的 COPY 一致） */
export const IMAGE_INPUTS = ['.dockerignore', 'docker/build/Dockerfile.dockerignore', 'docker/build/Dockerfile', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.base.json', 'packages'];
/** 镜像上记录指纹的标签名 */
export const FINGERPRINT_LABEL = 'arena.packages';
/** .dockerignore 排除、不进镜像的目录 */
const SKIP_DIRS = new Set(['node_modules', 'out', '__pycache__', 'custom']);

/**
 * 镜像里那份代码的内容指纹：IMAGE_INPUTS 下所有已跟踪和未忽略的文件（路径 + 字节）的 sha256。
 * 只认内容不认提交：文档提交、分支切换不影响；改了工具包（哪怕没提交）就会变。
 */
export function imageFingerprint(repo: string): string {
  const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', ...IMAGE_INPUTS], {
    cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024,
  });
  const files = [...new Set(out.split('\0').filter(Boolean))]
    .filter(f => !f.split('/').some(s => SKIP_DIRS.has(s)))
    .filter(f => !f.includes('/test/fixtures/') && !/(^|\/)p1b_/.test(f))
    .filter(f => existsSync(join(repo, f)))
    .sort();
  const h = createHash('sha256');
  for (const f of files) h.update(`${f}\0${createHash('sha256').update(readFileSync(join(repo, f))).digest('hex')}\n`);
  return h.digest('hex');
}

/** 镜像上的指纹标签；没有标签返回 ''，镜像不存在返回 null */
export function imageFingerprintLabel(docker = 'docker', image = IMAGE): string | null {
  const { cmd, prefix } = parseDockerBin(docker);
  try {
    const v = execFileSync(cmd, [...prefix, 'image', 'inspect', '--format', `{{ index .Config.Labels "${FINGERPRINT_LABEL}" }}`, image], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000, windowsHide: true,
    }).trim();
    return v === '<no value>' ? '' : v;
  } catch {
    return null;
  }
}

/** 开跑前核对：镜像必须是用当前 packages/ 打的，否则模型拿新文档、用旧工具 */
export function assertImageFresh(repo: string, o: { docker?: string; image?: string } = {}): void {
  const image = o.image ?? IMAGE;
  const label = imageFingerprintLabel(o.docker, image);
  if (label === null) throw new Error(`找不到构建镜像 ${image}（或 Docker 没运行）：先启动 Docker Desktop，再运行 pnpm docker:image`);
  if (label === '') throw new Error(`构建镜像 ${image} 没有 packages 指纹（旧镜像）：先运行 pnpm docker:image 重建`);
  const now = imageFingerprint(repo);
  if (label !== now) {
    throw new Error(`构建镜像 ${image} 不是用当前 packages/ 打的（镜像 ${label.slice(0, 12)}，当前 ${now.slice(0, 12)}）：改了工具就要先运行 pnpm docker:image 重建`);
  }
}
