import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveFighterDirs } from '../src/pack';

describe('verify 的角色目录查找', () => {
  it('优先在 --fighter-dir 里找，找不到退回 fighters/<id>', () => {
    const extra = mkdtempSync(join(tmpdir(), 'fd-'));
    mkdirSync(join(extra, 'utsusemi'));
    const [a, b] = resolveFighterDirs({ p1: { id: 'utsusemi' }, p2: { id: 'spar-zoner' } }, [extra], '/repo');
    expect(a).toBe(join(extra, 'utsusemi'));
    expect(b).toBe(join('/repo', 'fighters', 'spar-zoner'));
  });
});
