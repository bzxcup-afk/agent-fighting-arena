import { GlowLayer, Vector3, type AssetContainer, type FreeCamera, type Scene } from '@babylonjs/core';
import type { SimEvent, World } from '@arena/sim';
import { CAMERA, frameCamera, shakeOffset } from './camera';
import { DebugView } from './debug-view';
import { ProjectileView, Sparks } from './effects';
import { FighterView } from './fighter-view';
import { interpPos, type PosSnap } from './loop';
import { createStage } from './stage';

const SPARK_Y = 1100;
const CAM_FOLLOW = 0.15;

/** 火花放在防守方身上 */
export function sparkAt(w: World, e: SimEvent): { kind: 'hit' | 'block'; x: number; y: number } | null {
  if (e.type !== 'hit' && e.type !== 'block') return null;
  const d = w.fighters[1 - e.attacker]!;
  return { kind: e.type, x: d.x, y: d.y + SPARK_Y };
}

export class ArenaRenderer {
  readonly views: [FighterView, FighterView];
  readonly camera: FreeCamera;
  readonly projectiles: ProjectileView;
  readonly debugView: DebugView;
  debug = false;
  private readonly sparks: Sparks | null;
  private cam: { x: number; dist: number } = { x: 0, dist: CAMERA.minDist };

  constructor(readonly scene: Scene, assets: [AssetContainer, AssetContainer], opts: { effects?: boolean } = {}) {
    const effects = opts.effects ?? true;
    const { camera, shadow } = createStage(scene, { shadows: effects });
    this.camera = camera;
    this.views = [new FighterView(scene, assets[0], 'p1_'), new FighterView(scene, assets[1], 'p2_')];
    if (shadow) for (const v of this.views) for (const m of v.root.getChildMeshes()) shadow.addShadowCaster(m);
    this.projectiles = new ProjectileView(scene);
    this.debugView = new DebugView(scene);
    this.sparks = effects ? new Sparks(scene) : null;
    if (effects) new GlowLayer('glow', scene).intensity = 0.8;
  }

  onStep(w: World): void {
    for (const e of w.events) {
      const s = sparkAt(w, e);
      if (s) this.sparks?.burst(s.kind, s.x, s.y);
    }
  }

  render(w: World, prev: PosSnap | null, alpha: number): void {
    const pos = [interpPos(prev, w, 0, alpha), interpPos(prev, w, 1, alpha)] as const;
    this.views.forEach((v, i) => v.update(w.fighters[i]!, pos[i]![0], pos[i]![1]));
    this.projectiles.update(w);

    const want = frameCamera(pos[0][0], pos[1][0], this.aspect());
    this.cam.x += (want.x - this.cam.x) * CAM_FOLLOW;
    this.cam.dist += (want.dist - this.cam.dist) * CAM_FOLLOW;
    this.applyCamera(shakeOffset(w.hitstop, w.frame));

    this.debugView.update(this.debug ? w : null);
  }

  /** 重开或首次渲染时，镜头直接跳到取景位置 */
  reset(w?: World): void {
    if (w) this.cam = frameCamera(w.fighters[0].x, w.fighters[1].x, this.aspect());
    else this.cam = { x: 0, dist: frameCamera(-1500, 1500, this.aspect()).dist };
    this.applyCamera(0);
  }

  private aspect(): number {
    const e = this.scene.getEngine();
    const h = e.getRenderHeight();
    return h > 0 ? e.getRenderWidth() / h : CAMERA.aspect;
  }

  private applyCamera(shake: number): void {
    this.camera.position.set(this.cam.x + shake, CAMERA.height, this.cam.dist);
    this.camera.setTarget(new Vector3(this.cam.x + shake, CAMERA.lookY, 0));
  }
}
