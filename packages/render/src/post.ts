import { Color3, Constants, DefaultRenderingPipeline, Engine, SSAO2RenderingPipeline, type AbstractMesh, type Camera, type Scene } from '@babylonjs/core';
import type { Look } from './look';

/** HDR 管线先计算 Bloom，再应用与 ScreenTone 共用的色调映射配置。 */
export function createPost(scene: Scene, camera: Camera, look: Look): { ssao: boolean; bloom: boolean } {
  let ssao = false;
  let bloom = false;
  const engine = scene.getEngine();
  const caps = engine.getCaps();
  if (look.ssao && engine instanceof Engine && engine.webGLVersion >= 2 && caps.drawBuffersExtension) {
    // SSAO 也会复制原场景颜色，HDR 中间缓冲可保留交给 Bloom 和 ACES 的高光。
    const type = caps.textureHalfFloatRender ? Constants.TEXTURETYPE_HALF_FLOAT
      : caps.textureFloatRender ? Constants.TEXTURETYPE_FLOAT : Constants.TEXTURETYPE_UNSIGNED_BYTE;
    const p = new SSAO2RenderingPipeline('ssao', scene, { ssaoRatio: 0.5, blurRatio: 1 }, [camera], false, type);
    p.radius = 0.6;
    p.totalStrength = 1.1;
    p.samples = 16;
    ssao = true;
  }
  if (look.bloom) {
    const p = new DefaultRenderingPipeline('post', true, scene, [camera]);
    p.bloomEnabled = true;
    p.bloomThreshold = look.bloom.threshold;
    p.bloomWeight = look.bloom.weight;
    p.bloomKernel = 48;
    p.fxaaEnabled = true;
    bloom = true;
  }
  return { ssao, bloom };
}

export function applyOutline(meshes: AbstractMesh[], look: Look): void {
  if (!look.outline) return;
  const [r, g, b] = look.outline.color;
  for (const m of meshes) {
    if (m.getTotalVertices() === 0) continue;
    m.renderOutline = true;
    m.outlineWidth = look.outline.width;
    m.outlineColor = new Color3(r, g, b);
  }
}
