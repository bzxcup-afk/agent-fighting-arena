import {
  AbstractMesh, Color3, Light, MultiMaterial, PointLight, Vector3,
  type Material, type Scene,
} from '@babylonjs/core';
import { RULES, type Side } from '@arena/sim';
import type { FxFile } from '@arena/spec';
import type { V3 } from './arc';

const MAX_LIGHTS = 6;
/** PBR 物理平方反比衰减下，距地面 1.0–1.4 m 且受室外主光与 IBL 衬托的招式/飞行道具需要适当增益才能映亮地面 */
export const LIGHT_GAIN = 12.0;

/** 判断双方 fx.json 是否声明了任何招式或飞行道具动态点光源 */
export function needsDynamicLights(fx: readonly [FxFile | null, FxFile | null]): boolean {
  for (const f of fx) {
    if (!f) continue;
    for (const spec of Object.values(f.moves)) {
      if (spec?.light || spec?.projectile?.light) return true;
    }
  }
  return false;
}

/**
 * 按世界包围盒判定是否为舞台地面：顶面在 -0.5–0.05 m 之间、有水平面积，且 x 与舞台范围有重叠。
 * 分块拼接的地面每一块都算（只认跨过中心的那块，两侧地块会照不亮）；场景根节点这类零尺寸网格不算。
 */
export function isGroundMesh(min: V3, max: V3, stageHalfM = RULES.stageHalf / 1000): boolean {
  const flat = max[1] <= 0.05 && max[1] >= -0.5;
  const hasArea = max[0] - min[0] > 0.01 && max[2] - min[2] > 0.01;
  const overlapsStage = min[0] <= stageHalfM && max[0] >= -stageHalfM;
  return flat && hasArea && overlapsStage;
}

function raiseMaterialMaxLights(mat: Material | null | undefined, seen: WeakSet<Material>): void {
  if (!mat) return;
  if (mat instanceof MultiMaterial) {
    for (const sub of mat.subMaterials) raiseMaterialMaxLights(sub, seen);
    return;
  }
  if (seen.has(mat)) return;
  seen.add(mat);
  const m = mat as Material & { maxSimultaneousLights?: number };
  if (typeof m.maxSimultaneousLights === 'number' && m.maxSimultaneousLights < MAX_LIGHTS) {
    m.maxSimultaneousLights = MAX_LIGHTS;
  }
}

/** 双方各 1 盏常驻 PointLight（开局建好，避免运行期重编译着色器） */
export class DynamicLightPool {
  readonly lights: [PointLight, PointLight];
  private readonly knownMeshes = new WeakSet<AbstractMesh>();
  private readonly knownMats = new WeakSet<Material>();
  private readonly included: AbstractMesh[] = [];

  constructor(
    scene: Scene,
    private readonly collectMeshes: () => AbstractMesh[],
  ) {
    const make = (side: Side) => {
      const l = new PointLight(`dynLight_${side}`, Vector3.Zero(), scene);
      l.intensity = 0;
      l.falloffType = Light.FALLOFF_GLTF;
      l.includedOnlyMeshes = this.included;
      return l;
    };
    this.lights = [make(0), make(1)];
    this.syncTargets();
  }

  /** 将新增网格及其材质纳入光照列表并把 maxSimultaneousLights 提到 6 */
  syncTargets(): void {
    const meshes = this.collectMeshes();
    let changed = false;
    for (const mesh of meshes) {
      raiseMaterialMaxLights(mesh.material, this.knownMats);
      if (this.knownMeshes.has(mesh)) continue;
      this.knownMeshes.add(mesh);
      this.included.push(mesh);
      changed = true;
    }
    if (changed) {
      for (const l of this.lights) l.includedOnlyMeshes = this.included;
    }
  }

  apply(side: Side, p: { pos: Vector3; color: string; intensity: number; rangeM: number } | null): void {
    const l = this.lights[side];
    if (!p || p.intensity <= 0) {
      l.intensity = 0;
      return;
    }
    l.position.copyFrom(p.pos);
    const c = Color3.FromHexString(p.color);
    l.diffuse = c;
    l.specular = c;
    l.range = p.rangeM;
    l.intensity = p.intensity * LIGHT_GAIN;
  }

  reset(): void {
    this.lights[0].intensity = 0;
    this.lights[1].intensity = 0;
  }

  dispose(): void {
    this.lights[0].dispose();
    this.lights[1].dispose();
  }
}
