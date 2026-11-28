import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateManifest } from '@arena/spec';
import { scaffold } from '../src/scaffold';
import { tmpWs } from './fixtures';

describe('arena_scaffold_fighter', () => {
  it('写出模板四个文件，名字替换进 DESIGN.md、manifest.json 和 build.py', () => {
    const { ws } = tmpWs();
    const r = scaffold(ws, 'mist-fox', '雾狐');
    expect(r.files.sort()).toEqual(['DESIGN.md', 'build.py', 'manifest.json', 'moves.json']);
    expect(readdirSync(r.dir).sort()).toEqual(r.files.sort());
    const m = JSON.parse(readFileSync(join(r.dir, 'manifest.json'), 'utf8'));
    expect(m.name).toBe('雾狐');
    expect(m.author).toEqual({ model: '', host: '' });
    expect(validateManifest(m).ok).toBe(true);
    for (const f of ['DESIGN.md', 'build.py']) expect(readFileSync(join(r.dir, f), 'utf8')).not.toContain('{{NAME}}');
  });
  it('已存在时拒绝，不覆盖', () => {
    const { ws } = tmpWs();
    scaffold(ws, 'mist-fox', '雾狐');
    expect(() => scaffold(ws, 'mist-fox', '别的')).toThrow(/已存在/);
  });
  it('名字为空或超过 32 个字符时拒绝', () => {
    const { ws } = tmpWs();
    expect(() => scaffold(ws, 'aa', '')).toThrow();
    expect(() => scaffold(ws, 'bb', '长'.repeat(33))).toThrow();
  });
});
