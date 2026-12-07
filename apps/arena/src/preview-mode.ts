import { list, t } from './i18n';
import { Color4, Engine, MeshBuilder, Scene, Vector3, type Mesh } from '@babylonjs/core';
import { createStage, FighterView, loadFighterAsset } from '@arena/render';
import type { BakedMove, FramesFile } from '@arena/spec';
import { fighterBase, loadFighter, type FighterEntry } from './load';
import { overlayAt, type OverlayCircle } from './overlay';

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
    const { camera, shadow } = createStage(scene, { shadows: true });

    const asset = await loadFighterAsset(scene, fighter.glbUrl);
    const fv = new FighterView(scene, asset, 'p1_', { hideProjectiles: false });
    if (shadow) for (const m of fv.root.getChildMeshes()) shadow.addShadowCaster(m);
    fv.place(0, 0, 1);

    if (move) {
      const b = (frames.moves as Record<string, BakedMove | undefined>)[move];
      if (!b) throw new Error(t("角色 \"{0}\" 没有招式 \"{1}\"", id, move));
      fv.show({ group: `move_${move}`, frame: frame - 1 });
      camera.position.set(0, 1.0, 4);
      if (hitbox) drawOverlay(scene, overlayAt(b, frame));
    } else {
      fv.show({ group: 'idle', frame: 0 });
      const [cx, cy, cz] = VIEW_POS[view]!;
      camera.position.set(cx, cy, cz);
    }
    camera.setTarget(new Vector3(0, move ? 1.0 : VIEW_TARGET_Y[view] ?? 1.0, 0));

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
