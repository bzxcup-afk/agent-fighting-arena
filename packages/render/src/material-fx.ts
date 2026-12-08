import { Mesh, type AbstractMesh, type Color4, type GlowLayer, type Material, type PBRMaterial } from '@babylonjs/core';
import type { Side, World } from '@arena/sim';
import type { FxFile } from '@arena/spec';
import type { ProjectileView } from './effects';
import type { FighterView } from './fighter-view';
import type { FxTimeline } from './fx-timeline';
import { emissiveLevel, idleLevel } from './light-curve';

/** 收集 fx.json 中需要按角色独立克隆与控制的原始材质名 */
export function fxMaterialNames(fx: FxFile | null | undefined): Set<string> {
  const names = new Set<string>();
  if (!fx) return names;
  if (fx.materials) {
    for (const name of Object.keys(fx.materials)) names.add(name);
  }
  for (const spec of Object.values(fx.moves)) {
    if (spec?.emissive) names.add(spec.emissive.material);
  }
  return names;
}

interface TrackedMat {
  side: Side;
  name: string;
  mat: PBRMaterial;
  baseIntensity: number;
  seed: number;
}

/** 管理分材质光晕选择器与材质自发光曲线（待机 + 招式） */
export class MaterialFx {
  private readonly tracked: TrackedMat[] = [];
  private readonly matOwner = new WeakMap<Material, { side: Side; name: string }>();
  private readonly excludedSynced = new WeakSet<AbstractMesh>();
  private readonly hasMaterials: boolean;
  private readonly reducedMotion: boolean;
  private readonly projectiles: ProjectileView | null;

  constructor(
    private readonly views: readonly [FighterView, FighterView],
    private readonly fx: readonly [FxFile | null, FxFile | null],
    private readonly glowLayer: GlowLayer | null,
    opts: { reducedMotion?: boolean; projectiles?: ProjectileView } = {},
  ) {
    this.reducedMotion = opts.reducedMotion ?? false;
    this.projectiles = opts.projectiles ?? null;
    this.hasMaterials = fx.some(f => !!f?.materials && Object.keys(f.materials).length > 0);

    for (const side of [0, 1] as const) {
      const f = fx[side];
      if (!f) continue;
      for (const name of fxMaterialNames(f)) {
        const mat = views[side].fxMaterial(name);
        if (!mat) continue;
        this.tracked.push({
          side,
          name,
          mat,
          baseIntensity: mat.emissiveIntensity,
          seed: side * 131 + [...name].reduce((a, c) => a + c.charCodeAt(0), 0),
        });
        this.matOwner.set(mat, { side, name });
      }
    }

    if (this.hasMaterials && this.glowLayer) {
      for (const side of [0, 1] as const) {
        this.excludeZeroGlow(views[side].root.getChildMeshes());
      }
      this.glowLayer.customEmissiveColorSelector = (_mesh, _subMesh, material, result: Color4) => {
        const owner = material ? this.matOwner.get(material) : undefined;
        const glowScale = owner ? (this.fx[owner.side]?.materials?.[owner.name]?.glow ?? 1) : 1;
        let textureLevel = 1.0;
        const m = material as (Material & { emissiveTexture?: { level: number } | null; emissiveColor?: { r: number; g: number; b: number }; emissiveIntensity?: number }) | null;
        if (m?.emissiveTexture) textureLevel = m.emissiveTexture.level;
        if (m?.emissiveColor) {
          const mult = textureLevel * (m.emissiveIntensity ?? 1) * glowScale;
          result.set(m.emissiveColor.r * mult, m.emissiveColor.g * mult, m.emissiveColor.b * mult, m.alpha);
        } else {
          const n = this.glowLayer!.neutralColor;
          result.set(n.r, n.g, n.b, n.a);
        }
      };
    }
  }

  private excludeZeroGlow(meshes: readonly AbstractMesh[]): void {
    if (!this.glowLayer) return;
    for (const mesh of meshes) {
      if (this.excludedSynced.has(mesh)) continue;
      this.excludedSynced.add(mesh);
      const owner = mesh.material ? this.matOwner.get(mesh.material) : undefined;
      if (owner && this.fx[owner.side]?.materials?.[owner.name]?.glow === 0 && mesh instanceof Mesh) {
        this.glowLayer.addExcludedMesh(mesh);
      }
    }
  }

  update(frame: number, timeline: FxTimeline, w: World): void {
    const activeEm = timeline.active(w).emissive;
    for (const item of this.tracked) {
      const idleMode = this.fx[item.side]?.materials?.[item.name]?.idle ?? 'steady';
      const idleMult = idleLevel(idleMode, frame, item.seed, this.reducedMotion);
      const em = activeEm.find(x => x.side === item.side && x.spec.material === item.name);
      const moveMult = em
        ? emissiveLevel(em.spec.curve, { mf: em.mf, startup: em.startup, active: em.active, age: em.age }, em.spec.peak, this.reducedMotion)
        : 1;
      item.mat.emissiveIntensity = item.baseIntensity * idleMult * moveMult;
    }

    if (this.hasMaterials && this.glowLayer && this.projectiles) {
      for (const c of this.projectiles.custom) {
        if (!c) continue;
        this.excludeZeroGlow(c.getChildMeshes());
      }
    }
  }

  reset(): void {
    for (const item of this.tracked) {
      item.mat.emissiveIntensity = item.baseIntensity;
    }
  }
}
