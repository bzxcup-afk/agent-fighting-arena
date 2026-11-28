import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import { submissionHash } from '@arena/agent-kit';
import { ensureAnchorsBuilt, loadAnchors } from '../src/anchors';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'anchors-'));
  const d = join(root, 'a1');
  mkdirSync(join(d, 'out'), { recursive: true });
  const { moves, frames } = makeTestPack();
  writeFileSync(join(d, 'moves.json'), JSON.stringify(moves));
  writeFileSync(join(d, 'build.py'), '# a1\n');
  writeFileSync(join(d, 'out', 'frames.json'), JSON.stringify(frames));
  const hash = submissionHash(['build.py', 'moves.json'], d, 2);
  writeFileSync(join(root, 'anchors.json'), JSON.stringify([{ id: 'a1', source: 'test', model: 'm', host: 'h', hash }]));
  return { root, d };
}

describe('锚点对手', () => {
  it('读出锚点清单', () => {
    const { root } = fixture();
    expect(loadAnchors(root).map(a => a.id)).toEqual(['a1']);
  });
  it('已构建且哈希一致：通过', async () => {
    const { root, d } = fixture();
    expect(await ensureAnchorsBuilt(root)).toEqual([{ id: 'a1', dir: d }]);
  });
  it('源文件被改：拒绝', async () => {
    const { root, d } = fixture();
    writeFileSync(join(d, 'build.py'), '# changed\n');
    await expect(ensureAnchorsBuilt(root)).rejects.toThrow(/a1.*不一致/);
  });
  it('仓库里冻结的 5 个锚点哈希全部一致（不需要构建）', async () => {
    const r = await ensureAnchorsBuilt(undefined, async () => { throw new Error('不应构建'); });
    expect(r.map(a => a.id)).toEqual(['utsusemi', 'lure-hook', 'silk-fox', 'lure-moth', 'white-fox']);
  });
  it('没有构建产物时先构建再校验', async () => {
    const { root, d } = fixture();
    const frames = readFileSync(join(d, 'out', 'frames.json'));
    rmSync(join(d, 'out'), { recursive: true });
    const built: string[] = [];
    const builder = async (dir: string) => {
      built.push(dir);
      mkdirSync(join(dir, 'out'), { recursive: true });
      writeFileSync(join(dir, 'out', 'frames.json'), frames);
      return { ok: true } as never;
    };
    expect(await ensureAnchorsBuilt(root, builder)).toEqual([{ id: 'a1', dir: d }]);
    expect(built).toEqual([d]);
  });
});
