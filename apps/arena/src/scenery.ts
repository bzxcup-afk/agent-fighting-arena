import { LoadAssetContainerAsync, type AssetContainer, type Scene } from '@babylonjs/core';
import '@babylonjs/loaders/glTF/index.js';

// Vite only ships local, reviewed stage packs. The query selects a catalogue entry.
const packs = import.meta.glob<string>('../../../stages/*/stage.glb', {
  eager: true, import: 'default', query: '?url',
});

export async function loadScenery(scene: Scene, requested: string | null): Promise<AssetContainer | undefined> {
  const id = requested ?? 'meridian-court';
  if (id === 'practice') return;
  const url = packs[`../../../stages/${id}/stage.glb`];
  if (!url) {
    console.warn(`未知场景 ${id}，使用练习台`);
    return;
  }
  try {
    return await LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
  } catch (error) {
    console.warn(`场景 ${id} 加载失败，使用练习台`, error);
  }
}
