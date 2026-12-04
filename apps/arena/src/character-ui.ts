import { Engine, Scene, Vector3, type Mesh } from '@babylonjs/core';
import { createStage, FighterView, loadFighterAsset } from '@arena/render';
import { ALL_SLOTS, type BakedMove, type FramesFile } from '@arena/spec';
import { pct } from './board-model';
import { actionOptions, characterHeader, fightHref } from './character-model';
import { fighterBase, loadBoard, loadFighter } from './load';
import { mdToHtml } from './md';
import { esc, moveTable } from './move-table';
import { overlayAt } from './overlay';
import { drawOverlay } from './preview-mode';
import { loadRoster } from './roster-load';
import { moveRows } from './work-model';

const VIEWS: Record<string, [number, number, number] | null> = { turn: null, front: [4, 1.0, 0], side: [0, 1.0, 4], back: [-4, 1.0, 0] };
const VIEW_LABEL: Record<string, string> = { turn: '转台', front: '正面', side: '侧面', back: '背面' };

/** 角色页：上半 3D 展示（转台 / 三视图、动作循环、判定圆），下半资料（招式表、设计说明、用它对战） */
export async function startCharacter(q: URLSearchParams): Promise<void> {
  document.body.dataset.mode = 'character';
  const root = document.getElementById('character')!;
  root.hidden = false;
  root.innerHTML = '<p class="note">读取角色…</p>';
  const key = q.get('key') ?? '';
  const { roster } = await loadRoster();
  const item = roster.find(i => i.key === key);
  if (!item) { root.innerHTML = `<p>没有角色 "${esc(key)}"。<a href="?mode=roster">回到角色列表</a></p>`; return; }

  const e = item.entry;
  const [fighter, board, design, frames] = await Promise.all([
    loadFighter(e),
    item.campaign ? loadBoard(item.campaign).catch(() => null) : Promise.resolve(null),
    e.files.includes('DESIGN.md') ? fetch(fighterBase(e) + 'DESIGN.md').then(r => (r.ok ? r.text() : null)).catch(() => null) : Promise.resolve(null),
    fetch(fighterBase(e) + 'frames.json').then(r => (r.ok ? (r.json() as Promise<FramesFile>) : null)).catch(() => null),
  ]);
  const work = board?.works.find(w => w.entryId === item.origId) ?? null;
  const h = characterHeader(item, work);
  const slots = ALL_SLOTS.filter(s => fighter.def.moves[s]);
  const rows = moveRows(fighter.def, work?.cost ?? null, null);
  document.title = `${h.name} · Agent 格斗台`;

  root.innerHTML = `
    <div class="char-stage"><canvas id="char-view"></canvas>
      <div class="char-ctl">
        ${Object.keys(VIEWS).map(v => `<button data-view="${v}">${VIEW_LABEL[v]}</button>`).join('')}
        <select name="action"></select>
        <label><input type="checkbox" name="hitbox"> 显示判定圆</label>
      </div>
    </div>
    <div class="char-info">
      <h1>${esc(h.name)}</h1>
      <div class="work-meta">
        ${h.model ? `<span>${esc(h.model)}${h.host ? ` / ${esc(h.host)}` : ''}</span>` : ''}
        <span>${esc(h.source)}</span>
        ${h.rate !== null ? `<span>得分率 <b>${pct(h.rate)}</b></span>` : ''}
        ${h.cost ? `<span>成本 ${esc(h.cost)}</span>` : ''}
        ${h.workHref ? `<a href="${esc(h.workHref)}">在排名中查看</a>` : ''}
        <a class="btn" href="${esc(fightHref(item.key))}">用它对战</a>
      </div>
      <h2>招式</h2>${moveTable(rows, false, { clickable: new Set(slots) })}
      <p class="note">点某一行，上方播放这一招。</p>
      <h2>设计说明</h2>${design !== null ? mdToHtml(design) : '<p class="note">没有提交设计说明。</p>'}
    </div>`;

  const canvas = root.querySelector('#char-view') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  addEventListener('resize', () => engine.resize());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const { camera, shadow } = createStage(scene, { shadows: true });
  const fv = new FighterView(scene, await loadFighterAsset(scene, fighter.glbUrl), 'c_', { hideProjectiles: false });
  if (shadow) for (const m of fv.root.getChildMeshes()) shadow.addShadowCaster(m);
  fv.place(0, 0, 1);

  const sel = root.querySelector('[name="action"]') as HTMLSelectElement;
  sel.innerHTML = actionOptions(fv.lengths, slots).map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
  const hitbox = root.querySelector('[name="hitbox"]') as HTMLInputElement;
  let view = 'turn', angle = 0, frame = 0, overlay: Mesh | null = null;

  const setView = (v: string) => {
    view = v;
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-view]')) b.classList.toggle('cur', b.dataset.view === v);
    const p = VIEWS[v];
    if (p) { fv.root.rotation.y = 0; camera.position.set(p[0], p[1], p[2]); }
    else camera.position.set(0, 1.3, 5.2);
    camera.setTarget(new Vector3(0, 1.0, 0));
  };
  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view!)));
  sel.addEventListener('change', () => { frame = 0; });
  // 判定圆画在侧面的平面上，其他视角看不见或错位：勾选时切到侧面，也只在侧面画
  hitbox.addEventListener('change', () => { if (hitbox.checked && view !== 'side') setView('side'); });
  root.querySelector('.moves')!.addEventListener('click', ev => {
    const slot = (ev.target as HTMLElement).closest<HTMLElement>('tr[data-slot]')?.dataset.slot;
    if (slot) { sel.value = `move_${slot}`; frame = 0; canvas.scrollIntoView({ behavior: 'smooth' }); }
  });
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
    const want = hitbox.checked && view === 'side' && b ? `${group}:${frame}` : '';
    if (want !== drawn) { // 只在帧变化时重画判定圆
      overlay?.dispose();
      overlay = want && b ? drawOverlay(scene, overlayAt(b, frame + 1)) : null;
      drawn = want;
    }
    scene.render();
  });
}
