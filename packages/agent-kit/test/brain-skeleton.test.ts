import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestPack } from '@arena/spec/testing';
import { loadPack, runBrainMatch } from '@arena/harness';
import { SKELETON_PATH } from '../src/spec-sections';

function pack(root: string, id: string, brain: string) {
  const dir = join(root, id);
  mkdirSync(join(dir, 'out'), { recursive: true });
  const { moves, frames } = makeTestPack();
  writeFileSync(join(dir, 'moves.json'), JSON.stringify(moves));
  writeFileSync(join(dir, 'out', 'frames.json'), JSON.stringify(frames));
  writeFileSync(join(dir, 'brain.js'), brain);
  return loadPack(dir);
}

describe('最小 brain.js 骨架', () => {
  it('在真实沙箱里打完一场：0 异常、0 超时、0 非法，且赢下不动的对手', async () => {
    const root = mkdtempSync(join(tmpdir(), 'skeleton-'));
    const me = pack(root, 'skel', readFileSync(SKELETON_PATH, 'utf8'));
    const idle = pack(root, 'idle', 'export function decide(){ return { dir: 5 }; }');
    for (const [p1, p2, side] of [[me, idle, 0], [idle, me, 1]] as const) {
      const rec = await runBrainMatch({ p1: { pack: p1 }, p2: { pack: p2 }, seed: 3 });
      expect(rec.result.initErrors[side]).toBeNull();
      expect(rec.stats[side]).toMatchObject({ timeouts: 0, errors: 0, invalid: 0 });
      expect(rec.result.winner).toBe(side);
    }
  }, 120_000);
});
