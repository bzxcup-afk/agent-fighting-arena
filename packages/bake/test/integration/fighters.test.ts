import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, it, expect } from 'vitest';
import { compileFighter } from '@arena/spec';
import { makeTestFighter } from '@arena/spec/testing';
import { runMatch, type FrameInput, type InputSource } from '@arena/sim';
import { buildFighter } from '../../src/build';
import { findBlender } from '../../src/blender';

const blender = findBlender();
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'arena-fighters-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

export const FIGHTERS = ['paper-crane', 'brass-ram', 'spar-pressure', 'spar-zoner', 'spar-counter'];

/** 两份帧表的最大数值差（忽略 glbHash） */
function maxDiff(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (Array.isArray(a) && Array.isArray(b)) return a.length !== b.length ? Infinity : Math.max(0, ...a.map((v, i) => maxDiff(v, b[i])));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).filter(k => k !== 'glbHash').sort();
    const kb = Object.keys(b).filter(k => k !== 'glbHash').sort();
    if (ka.join() !== kb.join()) return Infinity;
    return Math.max(0, ...ka.map(k => maxDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])));
  }
  return a === b ? 0 : Infinity;
}

function randomSource(seed: number): InputSource {
  let s = seed >>> 0;
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
  const one = (): FrameInput => { const v = r(); return { dir: 1 + (v % 9), buttons: (v >>> 8) % 100 < 15 ? (v >>> 16) & 15 : 0 }; };
  return () => [one(), one()];
}

describe.skipIf(!blender)('示例角色（需要 Blender 4.5）', () => {
  for (const id of FIGHTERS) {
    it(`${id}：构建通过、自制外形、两次构建帧表一致、能上场对战`, async () => {
      const dir = join(ROOT, 'fighters', id);
      const a = await buildFighter(dir, { blender: blender!, outDir: join(tmp, `${id}-a`) });
      expect(a.errors).toEqual([]);
      expect(a.defaultBody).toBe(false);
      expect(a.validation!.total).toBeLessThanOrEqual(1000);
      const b = await buildFighter(dir, { blender: blender!, outDir: join(tmp, `${id}-b`) });
      const fa = JSON.parse(readFileSync(join(tmp, `${id}-a`, 'frames.json'), 'utf8'));
      const fb = JSON.parse(readFileSync(join(tmp, `${id}-b`, 'frames.json'), 'utf8'));
      expect(b.ok).toBe(true);
      expect(maxDiff(fa, fb)).toBeLessThanOrEqual(1);
      const moves = JSON.parse(readFileSync(join(dir, 'moves.json'), 'utf8'));
      const fighter = compileFighter(id, moves, fa);
      if (id === 'paper-crane') {
        const sweep = fighter.moves['6SP']!;
        expect(sweep).toMatchObject({ guard: 'low', knockdown: 'hard', damage: 60 });
        expect(sweep.startup).toBeGreaterThanOrEqual(15);
        expect(sweep.recovery).toBeGreaterThanOrEqual(21);
        expect(a.validation!.total).toBeLessThanOrEqual(850);
      }
      const { world } = runMatch(fighter, makeTestFighter('dummy'), randomSource(5), { maxFrames: 1200 });
      expect(world.frame).toBeGreaterThan(100); // 随机对局可能提前结束，这里只验证能正常运行
    });
  }
});

describe.skipIf(!blender)('范例 ember-monk（需要 Blender 4.5）', () => {
  it('构建通过、自制外形和 idle / 走路、带飞行道具外观节点、两次构建一致、能上场', async () => {
    const dir = join(ROOT, 'packages/agent-kit/examples/ember-monk');
    const a = await buildFighter(dir, { blender: blender!, outDir: join(tmp, 'ember-a') });
    expect(a.errors).toEqual([]);
    expect(a.defaultBody).toBe(false);
    expect(a.validation!.total).toBeLessThanOrEqual(1000);
    for (const n of ['idle', 'walk_f', 'walk_b']) expect(a.defaults).not.toContain(n);
    const glb = readdirSync(join(tmp, 'ember-a')).find(f => f.endsWith('.glb'))!;
    expect(readFileSync(join(tmp, 'ember-a', glb)).toString('latin1')).toMatch(/"name"\s*:\s*"projectile_5SP(\.\d+)?"/);
    const b = await buildFighter(dir, { blender: blender!, outDir: join(tmp, 'ember-b') });
    expect(b.ok).toBe(true);
    const fa = JSON.parse(readFileSync(join(tmp, 'ember-a', 'frames.json'), 'utf8'));
    const fb = JSON.parse(readFileSync(join(tmp, 'ember-b', 'frames.json'), 'utf8'));
    expect(maxDiff(fa, fb)).toBeLessThanOrEqual(1);
    const fighter = compileFighter('ember-monk', JSON.parse(readFileSync(join(dir, 'moves.json'), 'utf8')), fa);
    const { world } = runMatch(fighter, makeTestFighter('dummy'), randomSource(7), { maxFrames: 1200 });
    expect(world.frame).toBeGreaterThan(100);
  });
});
