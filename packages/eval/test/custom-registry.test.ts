import { describe, it, expect } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPack } from '@arena/harness';
import { assertNotCustom, listCustom } from '../src/custom/registry';
import { assertPracticeReady } from '../src/practice-check';
import { collectWorks } from '../src/tournament';
import { fighter, setup, writePoolFor } from './fixtures';

/** 在 root/<id>/ 放一个定制作品（合成角色 + custom.json） */
function custom(root: string, id: string, tag: string) {
  const dir = join(root, id);
  const submissionHash = fighter(dir, tag);
  writeFileSync(join(dir, 'custom.json'), JSON.stringify({ kind: 'custom', id, packHash: loadPack(dir).packHash, submissionHash }));
  return dir;
}

describe('listCustom', () => {
  it('目录不存在返回空；只收有 custom.json 的子目录', () => {
    expect(listCustom(join(tmpdir(), 'no-such-custom-dir'))).toEqual([]);
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    custom(root, 'a', 'x');
    mkdirSync(join(root, 'orders'));
    expect(listCustom(root).map(c => c.id)).toEqual(['a']);
  });
});

describe('assertNotCustom', () => {
  it('目录里有 custom.json 就拒绝', () => {
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    const d = custom(root, 'a', 'x');
    expect(() => assertNotCustom([{ label: '锚点 x', dir: d }], join(tmpdir(), 'no-such-custom-dir'))).toThrow(/定制作品/);
  });
  it('帧表哈希与定制作品相同就拒绝；没有定制作品时放行', () => {
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    const other = mkdtempSync(join(tmpdir(), 'w-'));
    fighter(other, 'y');
    expect(() => assertNotCustom([{ label: 'w', dir: other }], join(root, 'none'))).not.toThrow();
    custom(root, 'a', 'x');
    expect(() => assertNotCustom([{ label: 'w', dir: other }], root)).toThrow(/w.*定制作品 a/);
  });
});

describe('collectWorks 拒收定制作品', () => {
  it('参赛作品或锚点与定制作品同一件时报错', async () => {
    const { cfg, anchors } = setup();
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    custom(root, 'a', 'whatever');
    await expect(collectWorks(cfg as never, { anchorsDir: anchors, customRoot: root })).rejects.toThrow(/定制作品/);
    await expect(collectWorks(cfg as never, { anchorsDir: anchors, customRoot: join(root, 'none') })).resolves.toBeTruthy();
  });
});

describe('练习池拒收定制作品', () => {
  it('练习池含定制作品时 assertPracticeReady 报错；不含时放行', async () => {
    const practiceRoot = mkdtempSync(join(tmpdir(), 'pools-'));
    const pool = writePoolFor(practiceRoot, 'fp1', 'fighter');
    const cfg = { name: 'c', practice: 'fp1', tasks: [{ id: 't', file: 'x' }] };
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    await expect(assertPracticeReady(cfg, [], { practiceRoot, anchors: [], customRoot: root })).resolves.toBeTruthy();
    const d = join(root, 'a');
    cpSync(join(pool.dir, 'practice-01'), d, { recursive: true });
    writeFileSync(join(d, 'custom.json'), JSON.stringify({ kind: 'custom', id: 'a', packHash: loadPack(d).packHash }));
    await expect(assertPracticeReady(cfg, [], { practiceRoot, anchors: [], customRoot: root })).rejects.toThrow(/定制作品/);
  });
});
