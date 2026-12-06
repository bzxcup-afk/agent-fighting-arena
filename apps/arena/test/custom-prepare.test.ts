import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareCustom } from '../scripts/custom-prepare';

function work(root: string, id: string) {
  const d = join(root, id);
  mkdirSync(join(d, 'out'), { recursive: true });
  for (const f of ['moves.json', 'manifest.json', 'brain.js', 'DESIGN.md', 'build.py', 'order.md']) writeFileSync(join(d, f), f);
  for (const f of ['frames.json', 'fighter.glb', 'anim.json']) writeFileSync(join(d, 'out', f), f);
  writeFileSync(join(d, 'custom.json'), JSON.stringify({ kind: 'custom', id, name: '雷霆武僧', host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' }));
}

describe('prepareCustom', () => {
  it('custom/ 不存在：返回空，并写出空的 index.json', () => {
    const pub = join(mkdtempSync(join(tmpdir(), 'pub-')), 'custom');
    expect(prepareCustom(join(tmpdir(), 'no-such-custom'), pub)).toEqual([]);
    expect(JSON.parse(readFileSync(join(pub, 'index.json'), 'utf8'))).toEqual([]);
  });
  it('拷产物与网页用到的源文件，不拷 build.py；跳过没有 custom.json 的目录（如 orders/）', () => {
    const root = mkdtempSync(join(tmpdir(), 'custom-'));
    work(root, 'thunder-monk');
    mkdirSync(join(root, 'orders'));
    const pub = join(mkdtempSync(join(tmpdir(), 'pub-')), 'custom');
    const list = prepareCustom(root, pub);
    expect(list).toEqual([{ id: 'thunder-monk', name: '雷霆武僧', host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', effort: 'max', files: ['manifest.json', 'brain.js', 'DESIGN.md', 'order.md'] }]);
    for (const f of ['fighter.glb', 'frames.json', 'anim.json', 'moves.json', 'order.md']) expect(existsSync(join(pub, 'thunder-monk', f))).toBe(true);
    expect(existsSync(join(pub, 'thunder-monk', 'build.py'))).toBe(false);
  });
});
