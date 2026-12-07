import { afterEach, describe, expect, it } from 'vitest';
import { FreeCamera, MeshBuilder, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { LOOKS } from '../src/look';
import { applyOutline, createPost } from '../src/post';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; });
const setup = () => { engine = new NullEngine(); const scene = new Scene(engine); return { scene, cam: new FreeCamera('c', Vector3.Zero(), scene) }; };

describe('后处理', () => {
  it('classic 什么都不建', () => {
    const { scene, cam } = setup();
    expect(createPost(scene, cam, LOOKS.classic)).toEqual({ ssao: false, bloom: false });
    expect(scene.postProcessRenderPipelineManager.supportedPipelines).toHaveLength(0);
  });
  it('pbr 在 NullEngine（非 WebGL2）下跳过 SSAO、不抛异常，Bloom 照建', () => {
    const { scene, cam } = setup();
    const r = createPost(scene, cam, LOOKS.pbr);
    expect(r.ssao).toBe(false);
    expect(r.bloom).toBe(true);
    expect(scene.imageProcessingConfiguration.isEnabled).toBe(true);
  });
  it('toon 给网格开描边；classic 不开', () => {
    const { scene } = setup();
    const a = MeshBuilder.CreateBox('a', {}, scene);
    const b = MeshBuilder.CreateBox('b', {}, scene);
    applyOutline([a], LOOKS.toon);
    applyOutline([b], LOOKS.classic);
    expect(a.renderOutline).toBe(true);
    expect(a.outlineWidth).toBeCloseTo(LOOKS.toon.outline!.width);
    expect(b.renderOutline).not.toBe(true);
  });
});
