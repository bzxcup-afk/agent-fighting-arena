import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { containerBuilder, dockerImageId, dockerRunArgs } from '../src/container';

const docker = `${process.execPath}|${resolve(import.meta.dirname, 'fake-docker.mjs')}`;
afterEach(() => { for (const k of ['FAKE_DOCKER_DOWN', 'FAKE_DOCKER_NOIMAGE', 'FAKE_DOCKER_HANG', 'FAKE_DOCKER_LOG']) delete process.env[k]; });

describe('containerBuilder', () => {
  it('docker run 参数：断网、源码只读、输出单独挂载、--rm、限内存与 CPU', () => {
    const a = dockerRunArgs({ image: 'img', src: 'S', out: 'O', name: 'n' });
    expect(a.slice(0, 2)).toEqual(['run', '--rm']);
    expect(a.join(' ')).toContain('--network none');
    expect(a).toContain('S:/work/src:ro');
    expect(a).toContain('O:/work/out');
    expect(a.join(' ')).toMatch(/--memory 4g --cpus 2/);
  });
  it('Docker 没运行 / 镜像不存在：可读错误', async () => {
    process.env.FAKE_DOCKER_DOWN = '1';
    await expect(containerBuilder({ docker })('x')).rejects.toThrow(/Docker Desktop/);
    delete process.env.FAKE_DOCKER_DOWN;
    process.env.FAKE_DOCKER_NOIMAGE = '1';
    await expect(containerBuilder({ docker })('x')).rejects.toThrow(/docker:image/);
  });
  it('超时：清理容器并抛错', async () => {
    const log = join(mkdtempSync(join(tmpdir(), 'fd-')), 'log');
    process.env.FAKE_DOCKER_LOG = log;
    process.env.FAKE_DOCKER_HANG = '1';
    await expect(containerBuilder({ docker, timeoutMs: 300 })(mkdtempSync(join(tmpdir(), 'src-')))).rejects.toThrow(/超时/);
    expect(readFileSync(log, 'utf8')).toMatch(/rm -f/);
  });
  it('成功：返回宿主路径的 outDir', async () => {
    const src = mkdtempSync(join(tmpdir(), 'src-'));
    const r = await containerBuilder({ docker })(src);
    expect(r.ok).toBe(true);
    expect(r.outDir).toBe(join(src, 'out'));
  });
});

describe('dockerImageId', () => {
  it('返回 docker image inspect 的 Id', () => {
    expect(dockerImageId(docker, 'img')).toBe('sha256:fake');
  });
  it('镜像不存在或 Docker 不可用：返回 null，不抛错', () => {
    process.env.FAKE_DOCKER_NOIMAGE = '1';
    expect(dockerImageId(docker, 'img')).toBeNull();
    expect(dockerImageId('definitely-not-a-docker-binary', 'img')).toBeNull();
  });
});
