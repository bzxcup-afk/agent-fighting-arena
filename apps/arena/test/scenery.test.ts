import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssetContainer, Scene } from '@babylonjs/core';

const load = vi.hoisted(() => vi.fn());
vi.mock('@babylonjs/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@babylonjs/core')>()),
  LoadAssetContainerAsync: load,
}));
vi.mock('@babylonjs/loaders/glTF/index.js', () => ({}));

const { loadArenaStage } = await import('../src/scenery');
const scene = {} as Scene;

afterEach(() => { load.mockReset(); vi.restoreAllMocks(); });

describe('loadArenaStage', () => {
  it('场景加载成功时带上该场景的粒子', async () => {
    const container = {} as AssetContainer;
    load.mockResolvedValue(container);
    const stage = await loadArenaStage(scene, 'lantern-quay');
    expect(stage.scenery).toBe(container);
    expect(stage.ambient?.kind).toBe('fireflies');
  });

  it('场景 GLB 加载失败、回退练习台时不放粒子', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    load.mockRejectedValue(new Error('404'));
    expect(await loadArenaStage(scene, 'lantern-quay')).toEqual({ scenery: undefined, ambient: null });
  });

  it('练习台不加载场景也不放粒子', async () => {
    expect(await loadArenaStage(scene, 'practice')).toEqual({ scenery: undefined, ambient: null });
    expect(load).not.toHaveBeenCalled();
  });
});
