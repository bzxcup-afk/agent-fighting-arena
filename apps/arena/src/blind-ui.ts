import { Engine, Scene, Vector3 } from '@babylonjs/core';
import type { Vote } from '@arena/eval';
import { createStage, FighterView, loadFighterAsset } from '@arena/render';
import { ALL_SLOTS } from '@arena/spec';
import { exportVotes, importVotes, loadVotes, nextPair, progress, saveVotes } from './blind-model';
import { blindIndex, loadFighter, type FighterEntry } from './load';

type Choice = Vote['looks'];
const $ = (id: string) => document.getElementById(id)!;

export async function startBlind(q: URLSearchParams): Promise<void> {
  const name = q.get('campaign');
  if (!name) throw new Error('盲评页需要 campaign 参数');
  document.body.dataset.mode = 'blind';
  $('hud').hidden = true;
  $('help').hidden = true;
  $('blind').hidden = false;
  const index = await blindIndex(name);
  const ids = index.map(e => e.id);
  let votes = loadVotes(localStorage, name);

  const canvas = $('view') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  addEventListener('resize', () => engine.resize());
  let scene: Scene | null = null;
  let views: [FighterView, FighterView] | null = null;
  let pair: { a: string; b: string } | null = null;
  let mode: 'looks' | 'move' = 'looks';
  let frame = 0;
  let angle = 0;
  const answer: { looks: Choice | null; read: Choice | null } = { looks: null, read: null };

  const entry = (id: string): FighterEntry => index.find(e => e.id === id)!;
  const refreshProgress = () => {
    const p = progress(ids, votes);
    $('blind-progress').textContent = `已比较 ${p.pairs} / ${p.total} 对，共 ${p.votes} 票`;
  };
  const refreshButtons = () => {
    for (const row of document.querySelectorAll<HTMLElement>('#blind .q')) {
      const k = row.dataset.q as 'looks' | 'read';
      for (const b of row.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('cur', b.dataset.v === answer[k]);
    }
    ($('blind-submit') as HTMLButtonElement).disabled = !(answer.looks && answer.read);
  };

  /** 两边各自当前要显示的动画：外形 = 待机；招式 = 选中的槽（没有就待机并提示） */
  const pose = () => {
    if (!views) return;
    const slot = ($('blind-move') as HTMLSelectElement).value;
    const missing: string[] = [];
    views.forEach((fv, i) => {
      if (mode === 'move' && fv.lengths[`move_${slot}`]) {
        fv.show({ group: `move_${slot}`, frame: frame % fv.lengths[`move_${slot}`]! });
      } else {
        if (mode === 'move') missing.push(i === 0 ? 'A' : 'B');
        fv.show({ group: 'idle', frame: 0 });
      }
    });
    $('blind-missing').textContent = missing.length ? `${missing.join('、')} 没有这个招式（显示待机）` : '';
  };

  const layout = () => {
    if (!views) return;
    views[0].place(-1600, 0, 1);
    views[1].place(1600, 0, 1);
    for (const fv of views) fv.root.rotation.y = mode === 'looks' ? angle : 0;
  };

  async function show(p: { a: string; b: string }): Promise<void> {
    pair = p;
    answer.looks = null;
    answer.read = null;
    refreshButtons();
    const [fa, fb] = await Promise.all([loadFighter(entry(p.a)), loadFighter(entry(p.b))]);
    scene?.dispose();
    scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const { camera, shadow } = createStage(scene, { shadows: true });
    camera.position.set(0, 1.3, 5.2);
    camera.setTarget(new Vector3(0, 1.0, 0));
    const [aa, ab] = await Promise.all([loadFighterAsset(scene, fa.glbUrl), loadFighterAsset(scene, fb.glbUrl)]);
    views = [new FighterView(scene, aa, 'a_'), new FighterView(scene, ab, 'b_')];
    if (shadow) for (const fv of views) for (const m of fv.root.getChildMeshes()) shadow.addShadowCaster(m);
    const slots = ALL_SLOTS.filter(s => fa.def.moves[s] || fb.def.moves[s]);
    const sel = $('blind-move') as HTMLSelectElement;
    const keep = sel.value;
    sel.innerHTML = slots.map(s => `<option value="${s}">${s}</option>`).join('');
    if (slots.includes(keep as never)) sel.value = keep;
    frame = 0;
    layout();
    pose();
  }

  const next = async () => {
    const p = nextPair(ids, votes);
    if (!p) throw new Error('盲评集里少于两件作品，无法比较');
    await show(p);
  };

  for (const b of document.querySelectorAll<HTMLButtonElement>('#blind [data-view]')) {
    b.addEventListener('click', () => {
      mode = b.dataset.view as 'looks' | 'move';
      for (const x of document.querySelectorAll('#blind [data-view]')) x.classList.toggle('cur', x === b);
      frame = 0;
      layout();
      pose();
    });
  }
  $('blind-move').addEventListener('change', () => { frame = 0; pose(); });
  for (const row of document.querySelectorAll<HTMLElement>('#blind .q')) {
    for (const b of row.querySelectorAll<HTMLButtonElement>('button')) {
      b.addEventListener('click', () => { answer[row.dataset.q as 'looks' | 'read'] = b.dataset.v as Choice; refreshButtons(); });
    }
  }
  const submit = async () => {
    if (!pair || !answer.looks || !answer.read) return;
    votes = [...votes, { a: pair.a, b: pair.b, looks: answer.looks, read: answer.read, at: new Date().toISOString() }];
    saveVotes(localStorage, name, votes);
    refreshProgress();
    await next();
  };
  $('blind-submit').addEventListener('click', () => void submit());
  $('blind-skip').addEventListener('click', () => void next());
  addEventListener('keydown', e => { if (e.key === 'Enter') void submit(); });
  $('blind-export').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportVotes(name, votes)], { type: 'application/json' }));
    a.download = `${name}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('blind-import').addEventListener('change', async e => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      votes = importVotes(name, await f.text(), votes);
      saveVotes(localStorage, name, votes);
      refreshProgress();
    } catch (err) {
      alert((err as Error).message);
    }
  });

  let last = performance.now();
  let acc = 0;
  engine.runRenderLoop(() => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    if (mode === 'looks') { angle += dt * 0.6; layout(); }
    else { acc += dt * 30; while (acc >= 1) { frame++; acc -= 1; } pose(); }
    scene?.render();
  });

  refreshProgress();
  await next();
}
