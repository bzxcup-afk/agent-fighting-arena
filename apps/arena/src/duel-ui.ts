import GENERIC from '@arena/ai-runtime/brains/generic.js?raw';
import type { MatchRecord } from '@arena/harness';
import type { CampaignRef } from './board-model';
import { duelSeedFromQuery, duelUrl, runDuel, type DuelSide } from './duel-model';
import { displayName, loadFighter, ownStrategy, type FighterEntry, type LoadedFighter } from './load';
import { startReplay } from './replay-ui';

const BRAINS = ['self', 'generic:balanced', 'generic:pressure', 'generic:zoner', 'generic:counter'];
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const sideOf = (f: LoadedFighter): DuelSide => ({ id: f.id, packHash: f.packHash, def: f.def, brainSource: f.brainSource, strategy: ownStrategy(f) });

/** 对战台：选两个角色 → 网页里跑完整场（无界面，几秒）→ 自动进回放并开播 */
export async function startDuel(q: URLSearchParams, index: FighterEntry[], campaign: { ref: CampaignRef } | null): Promise<void> {
  document.body.dataset.duel = '';
  const replay = await startReplay(new URLSearchParams(), index, null);
  const loaded = new Map<string, LoadedFighter>();
  await Promise.all(index.map(async e => { loaded.set(e.id, await loadFighter(e)); }));

  const panel = $('duel');
  const bar = $('duel-bar');
  const opt = (v: string, t: string) => `<option value="${esc(v)}">${esc(t)}</option>`;
  const fighters = index.map(e => opt(e.id, displayName(loaded.get(e.id)!))).join('');
  const brains = BRAINS.map(b => opt(b, b === 'self' ? '自带 AI' : b)).join('');
  panel.innerHTML = `
    <h2>对战台</h2>
    <div class="side"><b>P1</b><select name="p1">${fighters}</select><select name="p1brain">${brains}</select></div>
    <div class="side"><b>P2</b><select name="p2">${fighters}</select><select name="p2brain">${brains}</select></div>
    <div class="row"><label>种子 <input name="seed" placeholder="留空随机" size="12"></label><button data-act="go">开打</button><button data-act="swap">互换 P1 / P2</button></div>
    <div class="status"></div>
    <p>双方由 AI 操控，网页里直接打完整场，打完自动回放（空格播放 / 暂停，←/→ 逐帧，A 分析面板）。同样的种子和选择得到同样的结果。</p>`;
  const field = (n: string) => panel.querySelector(`[name="${n}"]`) as HTMLInputElement | HTMLSelectElement;
  const status = panel.querySelector('.status') as HTMLElement;
  const go = panel.querySelector('[data-act="go"]') as HTMLButtonElement;
  const swap = panel.querySelector('[data-act="swap"]') as HTMLButtonElement;
  // 面板里的按键不要冒泡到回放页的快捷键（空格 / 方向键 / A）
  for (const t of ['keydown', 'keyup'] as const) panel.addEventListener(t, e => e.stopPropagation());

  const pickId = (v: string | null, fallback: string) => (v && index.some(e => e.id === v) ? v : fallback);
  field('p1').value = pickId(q.get('p1'), index[0]!.id);
  field('p2').value = pickId(q.get('p2'), (index[1] ?? index[0]!).id);
  for (const n of ['p1brain', 'p2brain']) field(n).value = BRAINS.includes(q.get(n) ?? '') ? q.get(n)! : 'self';
  field('seed').value = q.get('seed') ?? '';

  const state = () => ({
    p1: field('p1').value, p2: field('p2').value, p1brain: field('p1brain').value, p2brain: field('p2brain').value, seed: field('seed').value,
    ...(campaign ? { campaign: campaign.ref.name, v: String(campaign.ref.v) } : {}),
  });
  const syncUrl = () => history.replaceState(null, '', duelUrl(state()));
  for (const n of ['p1', 'p2', 'p1brain', 'p2brain', 'seed']) field(n).addEventListener('change', syncUrl);

  const setStatus = (msg: string, bad = false) => {
    status.textContent = msg;
    status.classList.toggle('bad', bad);
    if (panel.hidden && msg) { bar.hidden = false; bar.textContent = msg; } // 面板收起时（再来一场）进度显示在顶栏
  };
  const busy = (b: boolean) => { go.disabled = b; swap.disabled = b; };
  let last: MatchRecord | null = null;

  const showBar = (rec: MatchRecord) => {
    const w = rec.result.winner;
    const names = [displayName(loaded.get(rec.p1.id)!), displayName(loaded.get(rec.p2.id)!)];
    const verdict = w === null ? '平局' : `${names[w]} 获胜`;
    bar.innerHTML = `<button data-act="again">再来一场（换种子）</button><button data-act="change">换对手</button><span>${esc(`${names[0]} vs ${names[1]} · ${rec.result.wins[0]}-${rec.result.wins[1]} · ${verdict} · 种子 ${rec.seed}`)}</span><button data-act="save">导出记录</button>`;
    bar.hidden = false;
  };

  async function fight(seedText: string): Promise<void> {
    busy(true);
    setStatus('准备中…');
    try {
      const s = state();
      const seed = duelSeedFromQuery(seedText);
      const rec = await runDuel({
        sides: [sideOf(loaded.get(s.p1)!), sideOf(loaded.get(s.p2)!)], brains: [s.p1brain, s.p2brain], seed, generic: GENERIC,
        onProgress: f => setStatus(`对战中… 已模拟 ${f} 帧`),
      });
      if (!rec.replay) throw new Error('这场没有生成回放');
      last = rec;
      field('seed').value = String(seed);
      syncUrl();
      await replay.load(rec);
      panel.hidden = true;
      showBar(rec);
      replay.play();
      setStatus('');
    } catch (e) {
      panel.hidden = false;
      if (last) showBar(last); else bar.hidden = true;
      setStatus((e as Error).message, true);
    } finally {
      busy(false);
    }
  }

  go.addEventListener('click', () => void fight(field('seed').value));
  swap.addEventListener('click', () => {
    for (const [a, b] of [['p1', 'p2'], ['p1brain', 'p2brain']] as const) { const t = field(a).value; field(a).value = field(b).value; field(b).value = t; }
    syncUrl();
  });
  bar.addEventListener('click', e => {
    const act = (e.target as HTMLElement).dataset.act;
    if (act === 'again') { panel.hidden = true; void fight(''); }
    else if (act === 'change') { panel.hidden = false; }
    else if (act === 'save' && last) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(last)], { type: 'application/json' }));
      a.download = `arena-${last.p1.id}-vs-${last.p2.id}-${last.seed}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });

  panel.hidden = false;
  (window as unknown as { __duel: unknown }).__duel = { fight, state, get last() { return last; } };
}
