import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineState } from '../src/provenance';

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim();

function repo() {
  const d = mkdtempSync(join(tmpdir(), 'eng-'));
  git(d, 'init', '-q');
  mkdirSync(join(d, 'packages'));
  writeFileSync(join(d, 'packages', 'a.ts'), 'a\n');
  writeFileSync(join(d, 'README.md'), 'r\n');
  git(d, 'add', '.');
  git(d, 'commit', '-q', '-m', 'init');
  return d;
}

describe('engineState', () => {
  it('记录 HEAD 提交；packages/ 干净时 dirty 为 false', () => {
    const d = repo();
    expect(engineState(d)).toEqual({ commit: git(d, 'rev-parse', 'HEAD'), dirty: false });
  });
  it('packages/ 下有改动或新文件：dirty 为 true', () => {
    const d = repo();
    writeFileSync(join(d, 'packages', 'a.ts'), 'changed\n');
    expect(engineState(d)?.dirty).toBe(true);
    const e = repo();
    writeFileSync(join(e, 'packages', 'new.ts'), 'n\n');
    expect(engineState(e)?.dirty).toBe(true);
  });
  it('只改 packages/ 以外的文件（文档等）：dirty 仍为 false', () => {
    const d = repo();
    writeFileSync(join(d, 'README.md'), 'changed\n');
    expect(engineState(d)?.dirty).toBe(false);
  });
  it('不是 git 仓库：返回 null', () => {
    expect(engineState(mkdtempSync(join(tmpdir(), 'nogit-')))).toBeNull();
  });
});
