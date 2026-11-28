import { describe, it, expect } from 'vitest';
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { buildFighter } from '../../src/build';

const SRC = resolve(import.meta.dirname, '../../../../fighters/paper-crane');

describe('构建产物逐字节确定', () => {
  it('同一份源文件在两个干净目录各构建一次：fighter.glb 与 frames.json 完全相同', async () => {
    const outs: string[] = [];
    for (let i = 0; i < 2; i++) {
      const d = join(mkdtempSync(join(tmpdir(), 'det-')), 'paper-crane');
      cpSync(SRC, d, { recursive: true, filter: f => relative(SRC, f).split(sep)[0] !== 'out' });
      const r = await buildFighter(d);
      expect(r.ok, JSON.stringify(r.errors)).toBe(true);
      outs.push(d);
    }
    for (const f of ['fighter.glb', 'frames.json', 'anim.json']) {
      expect(readFileSync(join(outs[0]!, 'out', f)).equals(readFileSync(join(outs[1]!, 'out', f))), f).toBe(true);
    }
  }, 900_000);
});
