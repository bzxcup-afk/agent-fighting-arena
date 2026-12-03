import { describe, it, expect, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { assertImageFresh, imageFingerprint } from '../src/image-fingerprint';
import { runAttempt } from '../src/runner';

const docker = `${process.execPath}|${resolve(import.meta.dirname, 'fake-docker.mjs')}`;
afterEach(() => { delete process.env.FAKE_DOCKER_LABEL; delete process.env.FAKE_DOCKER_NOIMAGE; });

function repo(): string {
  const d = mkdtempSync(join(tmpdir(), 'fp-'));
  execFileSync('git', ['init', '-q'], { cwd: d });
  writeFileSync(join(d, '.gitignore'), 'node_modules\nout\n');
  writeFileSync(join(d, 'package.json'), '{}');
  writeFileSync(join(d, 'README.md'), 'readme');
  mkdirSync(join(d, 'packages/kit/src'), { recursive: true });
  writeFileSync(join(d, 'packages/kit/src/a.py'), 'a = 1\n');
  execFileSync('git', ['add', '.'], { cwd: d });
  return d;
}

describe('imageFingerprint：镜像拷进去的文件的内容指纹', () => {
  it('内容不变则指纹不变；改 packages 里的文件、新增未跟踪文件、改根 package.json 都会变', () => {
    const d = repo();
    const a = imageFingerprint(d);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(imageFingerprint(d)).toBe(a);
    writeFileSync(join(d, 'packages/kit/src/a.py'), 'a = 2\n');
    const b = imageFingerprint(d);
    expect(b).not.toBe(a);
    writeFileSync(join(d, 'packages/kit/src/legs.py'), 'def legs(): pass\n');
    const c = imageFingerprint(d);
    expect(c).not.toBe(b);
    writeFileSync(join(d, 'package.json'), '{"x":1}');
    expect(imageFingerprint(d)).not.toBe(c);
  });
  it('镜像不拷的东西不影响指纹：node_modules、out、仓库里 packages 之外的文档', () => {
    const d = repo();
    const a = imageFingerprint(d);
    mkdirSync(join(d, 'packages/kit/node_modules'), { recursive: true });
    writeFileSync(join(d, 'packages/kit/node_modules/x.js'), 'x');
    mkdirSync(join(d, 'packages/kit/out'), { recursive: true });
    writeFileSync(join(d, 'packages/kit/out/y.json'), 'y');
    writeFileSync(join(d, 'README.md'), 'changed');
    expect(imageFingerprint(d)).toBe(a);
  });
});

describe('assertImageFresh', () => {
  it('镜像标签与当前指纹一致：通过', () => {
    const d = repo();
    process.env.FAKE_DOCKER_LABEL = imageFingerprint(d);
    expect(() => assertImageFresh(d, { docker })).not.toThrow();
  });
  it('不一致：报错并提示重建', () => {
    const d = repo();
    process.env.FAKE_DOCKER_LABEL = '0'.repeat(64);
    expect(() => assertImageFresh(d, { docker })).toThrow(/不是用当前 packages\/ 打的[\s\S]*pnpm docker:image/);
  });
  it('旧镜像没有指纹标签：报错并提示重建', () => {
    const d = repo();
    expect(() => assertImageFresh(d, { docker })).toThrow(/没有 packages 指纹[\s\S]*pnpm docker:image/);
  });
  it('镜像不存在：提示构建', () => {
    const d = repo();
    process.env.FAKE_DOCKER_NOIMAGE = '1';
    expect(() => assertImageFresh(d, { docker })).toThrow(/pnpm docker:image/);
  });
});

describe('runAttempt 开跑前核对镜像', () => {
  it('镜像过期：不建工作区、不启动宿主就报错', async () => {
    const outRoot = mkdtempSync(join(tmpdir(), 'ra-'));
    let spawned = false;
    await expect(runAttempt({
      host: 'grok', task: 't', outRoot, attempt: 1,
      checkImage: () => { throw new Error('构建镜像不是用当前 packages/ 打的'); },
      spawn: () => { spawned = true; throw new Error('不该启动'); },
    })).rejects.toThrow(/packages/);
    expect(spawned).toBe(false);
    expect(existsSync(join(outRoot, 'grok-a1'))).toBe(false);
  });
});
