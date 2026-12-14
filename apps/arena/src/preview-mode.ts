import { list, t } from './i18n';
import { Color4, Engine, GlowLayer, MeshBuilder, ParticleSystem, Scene, Vector3, type Mesh } from '@babylonjs/core';
import {
  createStage, FighterView, fxMaterialNames, FxView, loadFighterAsset, MaterialFx, ProjectileView,
} from '@arena/render';
import { createWorld, startMove, type SimEvent } from '@arena/sim';
import type { BakedMove, FramesFile, Slot } from '@arena/spec';
import { fighterBase, loadFighter, type FighterEntry } from './load';
import { overlayAt, type OverlayCircle } from './overlay';
import { fxQuality, prefersReducedMotion } from './stage-catalog';

const VIEW_POS: Record<string, [number, number, number]> = {
  front: [4, 1.0, 0],
  side: [0, 1.0, 4],
  back: [-4, 1.0, 0],
  hero: [2.4, 1.15, 2.7],
  closeup: [1.1, 1.4, 1.3],
};
const VIEW_TARGET_Y: Record<string, number> = { closeup: 1.25 };

const OVERLAY_COLORS: Record<OverlayCircle['kind'], Color4> = {
  hit: new Color4(1, 0.2, 0.2, 1),
  hurtExt: new Color4(0.2, 0.9, 1, 1),
};

const SEG = 24;
const OVERLAY_Z = 0.4;

export function drawOverlay(scene: Scene, circles: OverlayCircle[]): Mesh | null {
  if (!circles.length) return null;
  const lines: Vector3[][] = [];
  const colors: Color4[][] = [];
  for (const c of circles) {
    const pts = Array.from({ length: SEG + 1 }, (_, k) => {
      const a = (k / SEG) * Math.PI * 2;
      return new Vector3((c.x + c.r * Math.cos(a)) / 1000, (c.y + c.r * Math.sin(a)) / 1000, OVERLAY_Z);
    });
    lines.push(pts);
    colors.push(pts.map(() => OVERLAY_COLORS[c.kind]));
  }
  const mesh = MeshBuilder.CreateLineSystem('previewOverlay', { lines, colors, useVertexAlpha: false }, scene);
  mesh.renderingGroupId = 1;
  mesh.isPickable = false;
  return mesh;
}

export async function startPreview(q: URLSearchParams, index: FighterEntry[]): Promise<void> {
  document.body.dataset.mode = 'preview';
  document.getElementById('hud')!.hidden = true;
  document.getElementById('help')!.hidden = true;
  try {
    const id = q.get('p1') ?? index[0]!.id;
    const entry = index.find(x => x.id === id);
    if (!entry) throw new Error(t("没有角色 \"{0}\"。可选：{1}", id, list(index.map(x => x.id))));

    const move = q.get('move');
    const view = q.get('view') ?? 'side';
    const clean = q.get('clean') === '1';
    if (!move && !Object.hasOwn(VIEW_POS, view)) throw new Error(t("未知机位 \"{0}\"：可用 front、side、back、hero、closeup", view));
    if (clean) {
      const nav = document.getElementById('nav');
      if (nav) nav.hidden = true;
    }
    const frame = move ? Number(q.get('frame') ?? '1') : 0;
    const hitbox = q.get('hitbox') === '1';
    const hitAtRaw = q.get('hitAt');
    const hitAt = hitAtRaw !== null && /^\d+$/.test(hitAtRaw) ? Number(hitAtRaw) : null;
    const fxLow = fxQuality(q) === 'low';
    const reducedMotion = prefersReducedMotion();

    const [fighter, frames] = await Promise.all([
      loadFighter(entry),
      fetch(`${fighterBase(entry)}frames.json`).then(async r => {
        if (!r.ok) throw new Error(t("读取 frames.json 失败：HTTP {0}", r.status));
        return r.json() as Promise<FramesFile>;
      }),
    ]);

    const canvas = document.getElementById('view') as HTMLCanvasElement;
    const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
    addEventListener('resize', () => engine.resize());
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const { camera, shadow, grounds } = createStage(scene, { shadows: true });
    const glowLayer = new GlowLayer('glow', scene);
    glowLayer.intensity = 0.8;

    const asset = await loadFighterAsset(scene, fighter.glbUrl);
    const fv = new FighterView(scene, asset, 'p1_', {
      hideProjectiles: false, fxMaterials: fxMaterialNames(fighter.fx),
      sigils: !fxLow && !reducedMotion ? fighter.fx : undefined,
    });
    if (shadow) for (const m of fv.root.getChildMeshes()) shadow.addShadowCaster(m);
    fv.place(0, 0, 1);

    const dummy = move && hitAt !== null ? new FighterView(scene, asset, 'p2_') : null;
    if (dummy && shadow) for (const m of dummy.root.getChildMeshes()) shadow.addShadowCaster(m);
    const projectiles = new ProjectileView(scene);
    const views: [FighterView, FighterView] = [fv, dummy ?? fv];
    const materialFx = fighter.fx ? new MaterialFx(views, [fighter.fx, null], glowLayer, { reducedMotion, projectiles }) : null;
    const fxView = fighter.fx ? new FxView(scene, views, [fighter.fx, null], { fxLow, reducedMotion, grounds, projectiles }) : null;

    if (move) {
      const b = (frames.moves as Record<string, BakedMove | undefined>)[move];
      if (!b) throw new Error(t("角色 \"{0}\" 没有招式 \"{1}\"", id, move));
      const firstHit = b.hit[0]?.[0];
      const dummyX = firstHit ? Math.max(1050, firstHit.x + firstHit.r + 280) : 1150;
      const w = createWorld(fighter.def, fighter.def);
      w.fighters[0].x = 0;
      w.fighters[1].x = dummyX;
      const slot = move as Slot;
      const mDef = fighter.def.moves[slot];

      if (dummy) {
        dummy.place(dummyX, 0, -1);
        dummy.show({ group: 'idle', frame: 0 });
      }

      if (fxView || materialFx) {
        const targetFrame = Math.max(1, frame);
        startMove(w.fighters[0], slot);
        for (let k = 1; k <= targetFrame; k++) {
          w.frame = k;
          w.af = k;
          w.fighters[0].mf = k;
          if (mDef?.block === 'projectile' && b.spawn) {
            if (k === b.spawn.frame && w.projectiles.length === 0) {
              w.projectiles.push({
                owner: 0, slot, x: b.spawn.x, y: b.spawn.y,
                vx: mDef.projectile.speed, r: mDef.projectile.radius,
                life: mDef.projectile.lifetime, hits: mDef.projectile.hits, cooldown: 0,
              });
            } else {
              for (const p of w.projectiles) { p.x += p.vx; p.life--; }
            }
          }
          w.events = [];
          if (hitAt !== null && k === hitAt) {
            const ev: SimEvent = {
              type: 'hit',
              attacker: 0,
              slot,
              damage: mDef?.damage ?? 50,
              counter: false,
              combo: 1,
              detail: firstHit ? { mf: b.startup + 1, circle: 0, via: 'box', projectile: false } : undefined,
            };
            w.events.push(ev);
          }
          fv.update(w.fighters[0], 0, 0);
          projectiles.update(w, [s => fv.projectileProto(s), () => undefined]);
          fxView?.onStep(w);
          fxView?.update(w);
          if (fxView) materialFx?.update(w.frame, fxView.timeline, w);
          for (const ps of scene.particleSystems) {
            if (ps instanceof ParticleSystem) ps.animate(true);
            else ps.animate();
          }
        }
        // 冻结粒子：之后的渲染循环按真实时间推进，不冻结的话截图时短寿命的命中爆发、电光早已消失
        for (const ps of scene.particleSystems) ps.updateSpeed = 0;
      }
      fv.show({ group: `move_${move}`, frame: frame - 1 });
      const camX = dummy ? dummyX / 2000 : 0;
      const camZ = dummy ? 4.6 : 4;
      camera.position.set(camX, 1.0, camZ);
      camera.setTarget(new Vector3(camX, 1.0, 0));
      if (hitbox) drawOverlay(scene, overlayAt(b, frame));
    } else {
      fv.show({ group: 'idle', frame: 0 });
      if (fxView && materialFx) {
        const w = createWorld(fighter.def, fighter.def);
        materialFx.update(0, fxView.timeline, w);
      }
      const [cx, cy, cz] = VIEW_POS[view]!;
      camera.position.set(cx, cy, cz);
      camera.setTarget(new Vector3(0, VIEW_TARGET_Y[view] ?? 1.0, 0));
    }

    if (!clean) {
      const label = document.createElement('div');
      label.id = 'preview-label';
      label.style.cssText = 'position:fixed;top:10px;left:12px;padding:4px 8px;background:rgba(0,0,0,.6);font:13px/1.4 Consolas,"Microsoft YaHei",sans-serif;pointer-events:none;z-index:10';
      label.textContent = t("{0} · {1} · 第 {2} 帧", entry.id, move ?? view, frame);
      document.body.appendChild(label);
    }

    await scene.whenReadyAsync();
    scene.render();
    scene.render();
    document.body.dataset.ready = '1';
    engine.runRenderLoop(() => scene.render());
  } catch (e) {
    const msg = (e as Error).message;
    document.body.dataset.error = msg;
    throw e;
  }
}
