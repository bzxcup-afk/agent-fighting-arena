import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { FINGERPRINT_LABEL, imageFingerprint } from '../packages/agent-kit/src/image-fingerprint.ts';

const ROOT = resolve(import.meta.dirname, '..');
const CACHE = join(ROOT, 'docker', 'cache');
const BASE_URL = 'https://download.blender.org/release/Blender4.5';
const TARBALL = 'blender-4.5.10-linux-x64.tar.xz';
const SHA_FILE = 'blender-4.5.10.sha256';
const IMAGE = 'arena-build:4.5.10';

async function download(url, dst) {
  console.log(`下载 ${url} → ${dst}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`下载失败 ${url}：HTTP ${res.status}`);
  const tmp = dst + '.part';
  mkdirSync(dirname(dst), { recursive: true });
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  renameSync(tmp, dst);
}

async function sha256File(file) {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest('hex').toLowerCase();
}

async function main() {
  mkdirSync(CACHE, { recursive: true });
  const shaPath = join(CACHE, SHA_FILE);
  if (!existsSync(shaPath)) await download(`${BASE_URL}/${SHA_FILE}`, shaPath);

  const shaText = readFileSync(shaPath, 'utf8');
  const line = shaText.split(/\r?\n/).find(l => l.includes(TARBALL));
  const expected = line?.trim().split(/\s+/)[0]?.toLowerCase();
  if (!expected || !/^[0-9a-f]{64}$/.test(expected)) {
    throw new Error(`在 ${shaPath} 中找不到 ${TARBALL} 的 SHA-256 校验和`);
  }

  const tarPath = join(CACHE, TARBALL);
  if (!existsSync(tarPath)) {
    await download(`${BASE_URL}/${TARBALL}`, tarPath);
  } else {
    console.log(`复用缓存 ${tarPath}`);
  }

  console.log(`校验 SHA-256（预期 ${expected}）…`);
  const actual = await sha256File(tarPath);
  if (actual !== expected) {
    rmSync(tarPath, { force: true });
    throw new Error(`SHA-256 校验失败：预期 ${expected}，实际 ${actual}（已删除损坏文件）`);
  }
  console.log(`✓ SHA-256 校验通过`);

  // 镜像拷进去的代码的指纹写成标签：战役开跑前用它核对镜像是不是当前工具（见 packages/agent-kit/src/image-fingerprint.ts）
  const fingerprint = imageFingerprint(ROOT);
  console.log(`构建 Docker 镜像 ${IMAGE}（packages 指纹 ${fingerprint.slice(0, 12)}）…`);
  const proxy = process.env.ARENA_BUILD_PROXY;
  const proxyArgs = proxy ? ['--build-arg', 'HTTP_PROXY', '--build-arg', 'HTTPS_PROXY'] : [];
  execFileSync('docker', ['build', ...proxyArgs, '-t', IMAGE, '--label', `${FINGERPRINT_LABEL}=${fingerprint}`, '-f', 'docker/build/Dockerfile', '.'], {
    env: proxy ? { ...process.env, HTTP_PROXY: proxy, HTTPS_PROXY: proxy } : process.env,
    cwd: ROOT,
    stdio: 'inherit',
  });
  console.log(`✓ 镜像构建完成：${IMAGE}`);
}

main().catch(e => {
  console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
