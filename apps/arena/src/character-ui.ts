import { t, withLanguage } from './i18n';
import { Engine, Scene, Vector3, type Mesh } from '@babylonjs/core';
import { createStage, FighterView, loadFighterAsset } from '@arena/render';
import { ALL_SLOTS, type BakedMove, type FramesFile } from '@arena/spec';
import { pct } from './board-model';
import { camPose, panBy, zoomAt, ZOOM0, type Lens, type V3, type ZoomState } from './char-camera';
import { actionOptions, characterHeader, fightHref, orderBody } from './character-model';
import { G_CUSTOM } from './duel-roster';
import { fighterBase, loadBoard, loadFighter } from './load';
import { mdToHtml } from './md';
import { esc, moveTable } from './move-table';
import { overlayAt } from './overlay';
import { drawOverlay } from './preview-mode';
import { loadRoster } from './roster-load';
import { loadArenaStage } from './scenery';
import { fxQuality, prefersReducedMotion } from './stage-catalog';
import { moveRows } from './work-model';

// 角色默认朝 +X，相机在 +Z。旋转角色让镜头始终朝向布景。
const VIEW_YAW: Record<string, number | null> = { turn: null, front: -Math.PI / 2, side: 0, back: Math.PI / 2 };
const CAMERA_POS: V3 = [0, 1.3, 5.2], LOOK_AT: V3 = [0, 1.0, 0];
const VIEW_LABEL: Record<string, string> = { turn: t("转台"), front: t("正面"), side: t("侧面"), back: t("背面") };

/** 角色页：上半 3D 展示（转台 / 三视图、动作循环、判定圆），下半资料（招式表、设计说明、用它对战） */
export async function startCharacter(q: URLSearchParams): Promise<void> {
  document.body.dataset.mode = 'character';
  const root = document.getElementById('character')!;
  root.hidden = false;
  root.innerHTML = `<p class="note">${t("读取角色…")}</p>`;
  const key = q.get('key') ?? '';
  const { roster } = await loadRoster();
  const item = roster.find(i => i.key === key);
  if (!item) { root.innerHTML = `<p>${t("没有角色 \"{0}\"。", esc(key))}<a href="${withLanguage('?mode=roster')}">${t("回到角色列表")}</a></p>`; return; }

  const e = item.entry;
  const [fighter, board, design, frames, order] = await Promise.all([
    loadFighter(e),
    item.campaign ? loadBoard(item.campaign).catch(() => null) : Promise.resolve(null),
    e.files.includes('DESIGN.md') ? fetch(fighterBase(e) + 'DESIGN.md').then(r => (r.ok ? r.text() : null)).catch(() => null) : Promise.resolve(null),
    fetch(fighterBase(e) + 'frames.json', { cache: 'no-cache' }).then(r => (r.ok ? (r.json() as Promise<FramesFile>) : null)).catch(() => null),
    item.group === G_CUSTOM && e.files.includes('order.md') ? fetch(fighterBase(e) + 'order.md').then(r => (r.ok ? r.text() : null)).catch(() => null) : Promise.resolve(null),
  ]);
  const work = board?.works.find(w => w.entryId === item.origId) ?? null;
  const h = characterHeader(item, work);
  const slots = ALL_SLOTS.filter(s => fighter.def.moves[s]);
  const rows = moveRows(fighter.def, work?.cost ?? null, null);
  document.title = t("{0} · Agent 格斗台", h.name);

  root.innerHTML = `
    <div class="char-stage"><canvas id="char-view"></canvas>
      <div class="char-ctl">
        ${Object.keys(VIEW_YAW).map(v => `<button data-view="${v}">${VIEW_LABEL[v]}</button>`).join('')}
        <select name="action"></select>
        <label><input type="checkbox" name="hitbox"> ${t("显示判定圆")}</label>
        <span class="zoom-ctl"><button data-zoom="in" title="${t("放大（也可在画面上滚动滚轮）")}">＋</button><button data-zoom="out" title="${t("缩小")}">－</button><button data-zoom="reset" title="${t("复位（也可双击画面）")}">${t("复位")}</button></span>
      </div>
    </div>
    <div class="char-info">
      <h1>${esc(h.name)}</h1>
      <div class="work-meta">
        ${h.model ? `<span>${esc(h.model)}${h.host ? ` / ${esc(h.host)}` : ''}</span>` : ''}
        <span>${esc(h.source)}</span>
        ${h.rate !== null ? `<span>${t("得分率")} <b>${pct(h.rate)}</b></span>` : ''}
        ${h.cost ? `<span>${t("成本 {0}", esc(h.cost))}</span>` : ''}
        ${h.workHref ? `<a href="${esc(h.workHref)}">${t("在排名中查看")}</a>` : ''}
        <a class="btn" href="${esc(fightHref(item.key))}">${t("用它对战")}</a>
      </div>
      <h2>${t("招式")}</h2>${moveTable(rows, false, { clickable: new Set(slots) })}
      <p class="note">${t("点某一行，上方播放这一招。")}</p>
      ${order !== null ? `<h2>${t("委托要求")}</h2>${mdToHtml(orderBody(order))}` : ''}
      <h2>${t("设计说明")}</h2>${design !== null ? mdToHtml(design) : `<p class="note">${t("没有提交设计说明。")}</p>`}
    </div>`;

  const canvas = root.querySelector('#char-view') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  addEventListener('resize', () => engine.resize());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  // 背景用对战场景（?stage= 可换，stage=practice 回到练习台）
  const [arenaStage, asset] = await Promise.all([loadArenaStage(scene, q.get('stage')), loadFighterAsset(scene, fighter.glbUrl)]);
  const { camera, shadow } = createStage(scene, { shadows: true, ...arenaStage });
  const fv = new FighterView(scene, asset, 'c_', {
    sigils: !prefersReducedMotion() && fxQuality(q) === 'full' ? fighter.fx : undefined,
  });
  const projectiles = slots.map(slot => ({ group: 'move_' + slot, proto: fv.projectileProto(slot) }));
  if (shadow) for (const m of fv.root.getChildMeshes()) shadow.addShadowCaster(m);
  fv.place(0, 0, 1);

  const sel = root.querySelector('[name="action"]') as HTMLSelectElement;
  sel.innerHTML = actionOptions(fv.lengths, slots).map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
  const hitbox = root.querySelector('[name="hitbox"]') as HTMLInputElement;
  let view = 'turn', angle = 0, frame = 0, overlay: Mesh | null = null;
  // 缩放 / 平移：切视角时保留，方便从正面、侧面、背面看同一处特写
  let zs: ZoomState = ZOOM0;
  const lens = (): Lens => ({ fovY: camera.fov, aspect: engine.getAspectRatio(camera) });
  const applyCam = () => {
    const p = camPose(CAMERA_POS, LOOK_AT, zs);
    camera.position.set(...p.position);
    camera.setTarget(new Vector3(...p.target));
  };
  const setZoom = (next: ZoomState) => { zs = next; applyCam(); };

  const setView = (v: string) => {
    view = v;
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-view]')) b.classList.toggle('cur', b.dataset.view === v);
    const yaw = VIEW_YAW[v];
    if (yaw != null) fv.root.rotation.y = yaw;
  };
  // 滚轮以光标处为中心缩放；拖动平移；双击复位
  const ndc = (ev: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return [((ev.clientX - r.left) / r.width) * 2 - 1, 1 - ((ev.clientY - r.top) / r.height) * 2] as const;
  };
  canvas.addEventListener('wheel', ev => {
    ev.preventDefault();
    const [x, y] = ndc(ev);
    setZoom(zoomAt(zs, Math.exp(-ev.deltaY * 0.0015), x, y, CAMERA_POS, LOOK_AT, lens()));
  }, { passive: false });
  let drag: readonly [number, number] | null = null;
  canvas.addEventListener('pointerdown', ev => { drag = ndc(ev); canvas.setPointerCapture(ev.pointerId); });
  canvas.addEventListener('pointermove', ev => {
    if (!drag) return;
    const cur = ndc(ev);
    setZoom(panBy(zs, cur[0] - drag[0], cur[1] - drag[1], CAMERA_POS, LOOK_AT, lens()));
    drag = cur;
  });
  const endDrag = () => { drag = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('dblclick', () => setZoom(ZOOM0));
  root.querySelectorAll<HTMLButtonElement>('[data-zoom]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.zoom;
    setZoom(k === 'reset' ? ZOOM0 : zoomAt(zs, k === 'in' ? 1.4 : 1 / 1.4, 0, 0, CAMERA_POS, LOOK_AT, lens()));
  }));
  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view!)));
  sel.addEventListener('change', () => { frame = 0; });
  // 判定圆画在侧面的平面上，其他视角看不见或错位：勾选时切到侧面，也只在侧面画
  hitbox.addEventListener('change', () => { if (hitbox.checked && view !== 'side') setView('side'); });
  root.querySelector('.moves')!.addEventListener('click', ev => {
    const slot = (ev.target as HTMLElement).closest<HTMLElement>('tr[data-slot]')?.dataset.slot;
    if (slot) { sel.value = `move_${slot}`; frame = 0; canvas.scrollIntoView({ behavior: 'smooth' }); }
  });
  applyCam();
  setView('turn');

  let last = performance.now(), acc = 0, drawn = '';
  engine.runRenderLoop(() => {
    const now = performance.now(), dt = (now - last) / 1000;
    last = now;
    if (view === 'turn') fv.root.rotation.y = (angle += dt * 0.6);
    acc += dt;
    const group = sel.value;
    const len = fv.lengths[group] ?? 1;
    while (acc >= 1 / 30) { acc -= 1 / 30; frame = (frame + 1) % len; }
    frame %= len;
    fv.show({ group, frame });
    const b = group.startsWith('move_') ? (frames?.moves as Record<string, BakedMove | undefined> | undefined)?.[group.slice(5)] : undefined;
    // 角色页只演示出手前的蓄力，发射后不让原型继续粘在手脚上。
    for (const p of projectiles) {
      p.proto?.setEnabled(p.group === group && !!b?.spawn && frame < b.spawn.frame);
    }
    const want = hitbox.checked && view === 'side' && b ? `${group}:${frame}` : '';
    if (want !== drawn) { // 只在帧变化时重画判定圆
      overlay?.dispose();
      overlay = want && b ? drawOverlay(scene, overlayAt(b, frame + 1)) : null;
      drawn = want;
    }
    scene.render();
  });
}
