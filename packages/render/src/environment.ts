import { Constants, RawCubeTexture, type BaseTexture, type Scene } from '@babylonjs/core';

type V3 = [number, number, number];
const smooth = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };

const SKY: V3 = [0.55, 0.62, 0.75];
const HORIZON: V3 = [0.35, 0.35, 0.36];
const GROUND: V3 = [0.05, 0.05, 0.06];
const KEY_DIR = norm([0, 0.5, 0.87]);
const KEY: V3 = [2.2, 2.1, 2.0];
const RIM_L_DIR = norm([-0.7, 0.2, -0.7]);
const RIM_R_DIR = norm([0.7, 0.2, -0.7]);
const RIM_L: V3 = [0.9, 1.15, 1.5];
const RIM_R: V3 = [1.5, 1.15, 0.85];

/** 方向 → 线性 RGB：摄影棚式的环境，只用于反射和环境漫反射 */
export function studioRadiance(dir: V3): V3 {
  const y = dir[1];
  let c = y >= 0 ? lerp3(HORIZON, SKY, smooth(0, 0.8, y)) : lerp3(HORIZON, GROUND, smooth(0, 0.25, -y));
  const add = (light: V3, ldir: V3, width: number) => {
    const k = smooth(1 - width, 1, dot(dir, ldir));
    c = [c[0] + light[0] * k, c[1] + light[1] * k, c[2] + light[2] * k];
  };
  add(KEY, KEY_DIR, 0.25);
  add(RIM_L, RIM_L_DIR, 0.08);
  add(RIM_R, RIM_R_DIR, 0.08);
  return c;
}

/** Babylon 立方体贴图面序 +X −X +Y −Y +Z −Z；(u, v) ∈ [−1, 1]，v 向下 */
const FACE_DIR: ((u: number, v: number) => V3)[] = [
  (u, v) => [1, -v, -u], (u, v) => [-1, -v, u],
  (u, v) => [u, 1, v], (u, v) => [u, -1, -v],
  (u, v) => [u, -v, 1], (u, v) => [-u, -v, -1],
];

export function studioFaces(size: number): Float32Array[] {
  return FACE_DIR.map(fd => {
    const out = new Float32Array(size * size * 4);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const c = studioRadiance(norm(fd(((i + 0.5) / size) * 2 - 1, ((j + 0.5) / size) * 2 - 1)));
      out.set([c[0], c[1], c[2], 1], (j * size + i) * 4);
    }
    return out;
  });
}

const SIZE = 64;

/** 设为 scene.environmentTexture；不支持浮点纹理的引擎返回 null（保持没有环境贴图的样子） */
export function createStudioEnvironment(scene: Scene, intensity: number): BaseTexture | null {
  const caps = scene.getEngine().getCaps();
  if (!caps.textureFloat || !caps.textureFloatRender || !caps.textureFloatLinearFiltering) return null;
  const tex = new RawCubeTexture(scene, studioFaces(SIZE), SIZE, Constants.TEXTUREFORMAT_RGBA, Constants.TEXTURETYPE_FLOAT, true);
  tex.gammaSpace = false;
  // 网格反射向量使用世界坐标生成环境，右手场景无需再翻 Z。
  tex.invertZ = scene.useRightHandedSystem;
  scene.environmentTexture = tex;
  scene.environmentIntensity = intensity;
  return tex;
}
