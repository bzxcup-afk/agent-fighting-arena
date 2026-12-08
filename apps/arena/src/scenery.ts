import { t } from './i18n';
import { LoadAssetContainerAsync, type AssetContainer, type Scene } from '@babylonjs/core';
import '@babylonjs/loaders/glTF/index.js';

import { DEFAULT_STAGE, prefersReducedMotion, stageAmbient, stageUrls } from './stage-catalog';

export async function loadScenery(scene: Scene, requested: string | null): Promise<AssetContainer | undefined> {
  const id = requested || DEFAULT_STAGE;
  if (id === 'practice') return;
  const url = stageUrls.get(id);
  if (!url) {
    console.warn(t("未知场景 {0}，使用练习台", id));
    return;
  }
  try {
    return await LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
  } catch (error) {
    console.warn(t("场景 {0} 加载失败，使用练习台", id), error);
  }
}

export async function loadArenaStage(scene: Scene, stage: string | null) {
  const scenery = await loadScenery(scene, stage);
  const ambient = scenery ? stageAmbient(stage, { reducedMotion: prefersReducedMotion() }) : null;
  return { scenery, ambient };
}
