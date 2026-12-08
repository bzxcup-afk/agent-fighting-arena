import { describe, it, expect } from 'vitest';
import { NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { createWorld, startMove } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import type { FxFile } from '@arena/spec';
import { arcSeed, buildArcPaths, type V3 } from '../src/arc';
import { FxView } from '../src/fx-view';

function distToSegment(p: V3, a: V3, b: V3): number {
  const ab: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap: V3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const len2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  if (len2 === 0) return Math.hypot(ap[0], ap[1], ap[2]);
  const t = Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / len2));
  const dx = p[0] - (a[0] + ab[0] * t);
  const dy = p[1] - (a[1] + ab[1] * t);
  const dz = p[2] - (a[2] + ab[2] * t);
  return Math.hypot(dx, dy, dz);
}

describe('arc 电弧生成', () => {
  const from: V3 = [0.2, 1.1, 0];
  const to: V3 = [1.0, 1.3, 0.2];
  const dist = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);

  it('同一 seed 输出逐项相同', () => {
    const a = buildArcPaths(from, to, { jitter: 0.35, branches: 2 }, 12345);
    const b = buildArcPaths(from, to, { jitter: 0.35, branches: 2 }, 12345);
    expect(a).toEqual(b);
  });

  it('frame 相差 2 以上时形状不同；reduced 时相同', () => {
    const s1 = arcSeed(0, '5H', 10, false);
    const s2 = arcSeed(0, '5H', 12, false);
    expect(s1).not.toBe(s2);
    expect(buildArcPaths(from, to, { jitter: 0.35, branches: 1 }, s1)).not.toEqual(
      buildArcPaths(from, to, { jitter: 0.35, branches: 1 }, s2),
    );

    const r1 = arcSeed(0, '5H', 10, true);
    const r2 = arcSeed(0, '5H', 12, true);
    expect(r1).toBe(r2);
  });

  it('首点、末点等于 from / to；路径条数 = 1 + branches；主线偏移不超过 jitter * dist', () => {
    for (const branches of [0, 1, 2]) {
      const paths = buildArcPaths(from, to, { jitter: 0.25, branches }, 99);
      expect(paths).toHaveLength(1 + branches);
      const main = paths[0]!;
      expect(main[0]).toEqual(from);
      expect(main[main.length - 1]).toEqual(to);
      for (const p of main) {
        expect(distToSegment(p, from, to)).toBeLessThanOrEqual(0.25 * dist + 1e-6);
      }
    }
  });

  it('FxView 在 NullEngine 下更新带电弧与 fxLow / clearTrails 不抛异常', () => {
    const engine = new NullEngine();
    try {
      const scene = new Scene(engine);
      const FX: FxFile = {
        specVersion: '0.3',
        moves: {
          '5H': {
            arc: { from: 'hand_R', to: 'opponent', on: ['hit'], color: '#9fd8ff', width: 40, jitter: 0.3, branches: 1 },
          },
        },
      };
      const view = { node: () => ({}), worldPos: () => new Vector3(0.5, 1.1, 0), tryWorldPos: () => new Vector3(0.5, 1.1, 0) } as never;
      const fv = new FxView(scene, [view, view], [FX, null], { fxLow: false });
      const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
      startMove(w.fighters[0], '5H');
      w.frame = 5;
      w.events = [{ type: 'hit', attacker: 0, slot: '5H', damage: 100, counter: false, combo: 1 }];
      fv.onStep(w);
      expect(() => fv.update(w)).not.toThrow();
      expect(fv.timeline.active(w).arcs).toHaveLength(1);
      fv.clearTrails();
      expect(fv.timeline.active(w).arcs).toHaveLength(0);
    } finally {
      engine.dispose();
    }
  });
});
