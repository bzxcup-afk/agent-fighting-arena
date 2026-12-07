import { LoadAssetContainerAsync, type AssetContainer, type Scene } from '@babylonjs/core';
import '@babylonjs/loaders/glTF/index.js';

import { DEFAULT_STAGE, stageUrls } from './stage-catalog';

export async function loadScenery(scene: Scene, requested: string | null): Promise<AssetContainer | undefined> {
  const id = requested || DEFAULT_STAGE;
  if (id === 'practice') return;
  const url = stageUrls.get(id);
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
