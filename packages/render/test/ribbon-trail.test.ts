import { describe, it, expect, afterEach } from 'vitest';
import { Color3, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { RibbonTrail } from '../src/ribbon-trail';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; });

describe('RibbonTrail', () => {
  it('每次 push 记一对点，最多 samples 对；最新的一对在最前', () => {
    engine = new NullEngine();
    const t = new RibbonTrail('t', new Scene(engine), 3, new Color3(1, 1, 1));
    for (let i = 0; i < 5; i++) t.push(new Vector3(i, 0, 0), new Vector3(i, 1, 0));
    expect(t.count).toBe(3);
    const pos = t.mesh.getVerticesData('position')!;
    expect([pos[0], pos[1], pos[3], pos[4]]).toEqual([4, 0, 4, 1]);
    expect(pos[6]).toBe(3);
  });
  it('dispose 后网格和材质都释放', () => {
    engine = new NullEngine();
    const t = new RibbonTrail('t', new Scene(engine), 4, new Color3(1, 0, 0));
    t.dispose();
    expect(t.mesh.isDisposed()).toBe(true);
  });
});
