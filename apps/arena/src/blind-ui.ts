import { list, t } from './i18n';
import { Engine, Scene, Vector3, type AssetContainer } from '@babylonjs/core';
import type { Vote } from '@arena/eval';
import { createStage, FighterView, loadFighterAsset } from '@arena/render';
import { ALL_SLOTS } from '@arena/spec';
import { chainAt, chainPlan, exportVotes, importVotes, loadGate, loadVotes, progress, QUESTIONS, saveVotes, smartNextPair, type PairHint, type QuestionKey } from './blind-model';
import { shouldHandleHotkey } from './hotkey';
import { blindIndex, loadArt, loadFighter, type FighterEntry } from './load';

type Choice = NonNullable<Vote['looks']>;
type ViewMode = 'looks' | 'move' | 'chain';
const DIGIT_CHOICE: Record<string, Choice> = { '1': 'a', '2': 'tie', '3': 'b' };
const CHOICE_LABEL: [Choice, string][] = [['a', 'A'], ['tie', t("差不多")], ['b', 'B']];
const $ = (id: string) => document.getElementById(id)!;

export async function startBlind(q: URLSearchParams): Promise<void> {
  const name = q.get('campaign');
  if (!name) throw new Error(t("盲评页需要 campaign 参数"));
  document.body.dataset.mode = 'blind';
  $('hud').hidden = true;
  $('help').hidden = true;
  $('blind').hidden = false;
  const [index, art] = await Promise.all([blindIndex(name), loadArt(name).catch(() => null)]);
  const ids = index.map(e => e.id);
  const pairHint: PairHint | null = art ? {
    rating: new Map(art.criteria.looks.works.map(w => [w.alias, w.rating])),
    humanVotes: new Map(art.criteria.looks.works.map(w => [w.alias, w.humanVotes ?? (w.wins + w.losses + w.ties)])),
  } : null;
  let votes = loadVotes(localStorage, name);

  const canvas = $('view') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  addEventListener('resize', () => engine.resize());
  let scene: Scene | null = null;
  let views: [FighterView, FighterView] | null = null;
  let pair: { a: string; b: string } | null = null;
  let mode: ViewMode = 'looks';
  let plans: [ReturnType<typeof chainPlan>, ReturnType<typeof chainPlan>] = [[], []];
  let frame = 0;
  let angle = 0;
  const answer = Object.fromEntries(QUESTIONS.map(q => [q.key, null])) as Record<QuestionKey, Choice | null>;
  /** 键盘 1/2/3 回答的那一题 */
  let active = 0;
  const allAnswered = () => QUESTIONS.every(q => answer[q.key]);
  const clearAnswers = () => { for (const q of QUESTIONS) answer[q.key] = null; active = 0; };

  $('blind-qs').innerHTML = QUESTIONS.map((q, i) => `<div class="row q" data-q="${q.key}" data-i="${i}"><b title="${q.hint}">${i + 1}. ${q.title}</b>${
    CHOICE_LABEL.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('')}<small>${q.hint}</small></div>`).join('');

  const entry = (id: string): FighterEntry => index.find(e => e.id === id)!;
  const refreshProgress = () => {
    const p = progress(ids, votes);
    $('blind-progress').textContent = t("已比较 {0} / {1} 对，共 {2} 票", p.pairs, p.total, p.votes);
  };
  const refreshButtons = () => {
    for (const row of document.querySelectorAll<HTMLElement>('#blind .q')) {
      const k = row.dataset.q as QuestionKey;
      for (const b of row.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('cur', b.dataset.v === answer[k]);
      row.classList.toggle('active', Number(row.dataset.i) === active);
      row.classList.toggle('done', !!answer[k]);
    }
    ($('blind-submit') as HTMLButtonElement).disabled = !(pair && allAnswered());
  };

  /** 两边各自当前要显示的动画：外形 = 待机；招式 = 选中的槽（没有就待机并提示）；连播 = 各自按顺序串播 */
  const pose = () => {
    if (!views) return;
    if (mode === 'chain') {
      const now = views.map((fv, i) => {
        const at = chainAt(plans[i as 0 | 1], frame);
        fv.show(at ? { group: at.group, frame: at.frame } : { group: 'idle', frame: 0 });
        return at ? t("{0}：{1}（{2}/{3}）", i ? 'B' : 'A', at.group.replace(/^move_/, ''), at.step + 1, plans[i as 0 | 1].length) : '';
      });
      $('blind-missing').textContent = now.filter(Boolean).join(t("　"));
      return;
    }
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
    $('blind-missing').textContent = missing.length ? t("{0} 没有这个招式（显示待机）", list(missing)) : '';
  };

  const layout = () => {
    if (!views) return;
    views[0].place(-1600, 0, 1);
    views[1].place(1600, 0, 1);
    for (const fv of views) fv.root.rotation.y = mode === 'looks' ? angle : 0;
  };

  const gate = loadGate();
  let containers: AssetContainer[] = [];

  /** 换下一对：加载期间 pair 为空（不能投票）；先开始、后完成的旧加载直接丢弃，保证画面与要记票的那一对一致 */
  async function show(p: { a: string; b: string }): Promise<void> {
    const t = gate.start();
    pair = null;
    clearAnswers();
    (document.activeElement as HTMLElement | null)?.blur();
    refreshButtons();
    const [fa, fb] = await Promise.all([loadFighter(entry(p.a)), loadFighter(entry(p.b))]);
    if (!gate.current(t)) return;
    const s = new Scene(engine);
    s.useRightHandedSystem = true;
    const { camera, shadow } = createStage(s, { shadows: true });
    camera.position.set(0, 1.3, 5.2);
    camera.setTarget(new Vector3(0, 1.0, 0));
    const [aa, ab] = await Promise.all([loadFighterAsset(s, fa.glbUrl), loadFighterAsset(s, fb.glbUrl)]);
    if (!gate.current(t)) { aa.dispose(); ab.dispose(); s.dispose(); return; }
    for (const c of containers) c.dispose();
    scene?.dispose();
    scene = s;
    containers = [aa, ab];
    views = [new FighterView(s, aa, 'a_'), new FighterView(s, ab, 'b_')];
    pair = p;
    refreshButtons();
    if (shadow) for (const fv of views) for (const m of fv.root.getChildMeshes()) shadow.addShadowCaster(m);
    const slots = ALL_SLOTS.filter(s => fa.def.moves[s] || fb.def.moves[s]);
    const sel = $('blind-move') as HTMLSelectElement;
    const keep = sel.value;
    sel.innerHTML = slots.map(s => `<option value="${s}">${s}</option>`).join('');
    if (slots.includes(keep as never)) sel.value = keep;
    plans = [chainPlan(views[0].lengths, slots), chainPlan(views[1].lengths, slots)];
    frame = 0;
    layout();
    pose();
  }

  const next = async () => {
    const p = smartNextPair(ids, votes, pairHint);
    if (!p) throw new Error(t("盲评集里少于两件作品，无法比较"));
    await show(p);
  };

  for (const b of document.querySelectorAll<HTMLButtonElement>('#blind [data-view]')) {
    b.addEventListener('click', () => {
      mode = b.dataset.view as ViewMode;
      for (const x of document.querySelectorAll('#blind [data-view]')) x.classList.toggle('cur', x === b);
      frame = 0;
      layout();
      pose();
    });
  }
  $('blind-move').addEventListener('change', () => { frame = 0; pose(); });
  /** 回答第 i 题，然后跳到下一道还没答的题（都答完就停在最后答的那题） */
  const choose = (i: number, c: Choice) => {
    answer[QUESTIONS[i]!.key] = c;
    const rest = QUESTIONS.map((_, j) => (i + 1 + j) % QUESTIONS.length).find(j => !answer[QUESTIONS[j]!.key]);
    active = rest ?? i;
    refreshButtons();
  };
  for (const row of document.querySelectorAll<HTMLElement>('#blind .q')) {
    const i = Number(row.dataset.i);
    for (const b of row.querySelectorAll<HTMLButtonElement>('button')) b.addEventListener('click', () => { choose(i, b.dataset.v as Choice); b.blur(); });
    row.querySelector('b')!.addEventListener('click', () => { active = i; refreshButtons(); });
  }
  addEventListener('keydown', e => {
    const c = DIGIT_CHOICE[e.key];
    if (!c || !pair || !shouldHandleHotkey(e)) return;
    e.preventDefault();
    choose(active, c);
  });
  const submit = async () => {
    if (!pair || !allAnswered()) return;
    votes = [...votes, { a: pair.a, b: pair.b, at: new Date().toISOString(), ...Object.fromEntries(QUESTIONS.map(q => [q.key, answer[q.key]!])) }];
    saveVotes(localStorage, name, votes);
    refreshProgress();
    await next();
  };
  const fail = (e: unknown) => { console.error(e); const el = $('error'); el.hidden = false; el.textContent = (e as Error).message; };
  $('blind-submit').addEventListener('click', () => void submit().catch(fail));
  $('blind-skip').addEventListener('click', () => void next().catch(fail));
  // 阻止默认动作：否则 Enter 还会"点击"当前聚焦的答案按钮，把答案预填到下一对上
  addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); void submit().catch(fail); } });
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
