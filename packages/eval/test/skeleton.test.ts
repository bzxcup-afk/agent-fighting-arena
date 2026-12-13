import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applySkeleton, assertSkeletonConsistent } from '../src/skeleton';

describe('applySkeleton', () => {
  it('配置指定 v2：写入环境并返回 v2', () => {
    const env: NodeJS.ProcessEnv = {};
    expect(applySkeleton({ name: 's6', skeleton: 'arena-humanoid-2' }, env)).toBe('arena-humanoid-2');
    expect(env.ARENA_SKELETON).toBe('arena-humanoid-2');
  });
  it('环境已是同一版本：照常通过', () => {
    const env: NodeJS.ProcessEnv = { ARENA_SKELETON: 'arena-humanoid-2' };
    expect(applySkeleton({ name: 's6', skeleton: 'arena-humanoid-2' }, env)).toBe('arena-humanoid-2');
  });
  it('环境与配置不一致：报错', () => {
    expect(() => applySkeleton({ name: 's6', skeleton: 'arena-humanoid-2' }, { ARENA_SKELETON: 'arena-humanoid-1' })).toThrow(/骨架/);
  });
  it('配置没写、环境设了 v2：报错，避免旧战役被按 v2 跑', () => {
    expect(() => applySkeleton({ name: 's5-trial' }, { ARENA_SKELETON: 'arena-humanoid-2' })).toThrow(/骨架/);
  });
  it('配置没写、环境也没设：按 v1，不写环境', () => {
    const env: NodeJS.ProcessEnv = {};
    expect(applySkeleton({ name: 's5-trial' }, env)).toBe('arena-humanoid-1');
    expect(env.ARENA_SKELETON).toBeUndefined();
  });
});

function wsWith(skeleton?: string): string {
  const ws = mkdtempSync(join(tmpdir(), 'ws-'));
  mkdirSync(join(ws, '.arena'), { recursive: true });
  writeFileSync(join(ws, '.arena', 'attempt.json'), JSON.stringify({ status: 'submitted', ...(skeleton ? { skeleton } : {}) }));
  return ws;
}

describe('assertSkeletonConsistent', () => {
  it('已有尝试是 v1（或没记录），现在配置 v2：报错', () => {
    expect(() => assertSkeletonConsistent({ name: 's6', skeleton: 'arena-humanoid-2' }, [{ status: 'submitted', workspace: wsWith() }])).toThrow(/骨架/);
  });
  it('一致时通过', () => {
    expect(() => assertSkeletonConsistent({ name: 's6', skeleton: 'arena-humanoid-2' }, [{ status: 'submitted', workspace: wsWith('arena-humanoid-2') }])).not.toThrow();
  });
});
