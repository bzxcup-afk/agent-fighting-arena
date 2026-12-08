import { describe, it, expect } from 'vitest';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { buildFighter } from '../../src/build';

const SRC = resolve(import.meta.dirname, '../../../../fighters/paper-crane');
const MINI = join(import.meta.dirname, 'mini');
const ROBE = resolve(import.meta.dirname, '../../../agent-kit/examples/looks/robe.py');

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

  it('带贴图和细分的蒙皮布衣在两个干净目录构建，GLB、帧表和动作清单逐字节相同', async () => {
    const root = mkdtempSync(join(tmpdir(), 'robe-det-'));
    try {
      const appearance = readFileSync(ROBE, 'utf8');
      const actions = readFileSync(join(MINI, 'build.py'), 'utf8');
      const outDirs: string[] = [];
      for (const name of ['first', 'second']) {
        const dir = join(root, name);
        mkdirSync(dir);
        copyFileSync(join(MINI, 'moves.json'), join(dir, 'moves.json'));
        writeFileSync(join(dir, 'build.py'), appearance + '\n' + actions);
        const report = await buildFighter(dir);
        expect(report.ok, JSON.stringify(report.errors)).toBe(true);
        outDirs.push(report.outDir);
      }
      for (const f of ['fighter.glb', 'frames.json', 'anim.json']) {
        expect(readFileSync(join(outDirs[0]!, f)).equals(readFileSync(join(outDirs[1]!, f))), f).toBe(true);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 900_000);
});
