import GENERIC from '@arena/ai-runtime/brains/generic.js?raw';
import type { MatchRecord } from '@arena/harness';
import { duelSeedFromQuery, duelUrl, runDuel, type DuelSide } from './duel-model';
import { buildRoster, campaignItems, groupRoster, localItems, type Meta, type RosterItem } from './duel-roster';
import { campaignIndex, campaignList, campaignVersions, fighterBase, fighterIndex, loadBoard, loadFighter, ownStrategy, pickVersion, type FighterEntry, type LoadedFighter } from './load';
import { startReplay } from './replay-ui';

const BRAINS = ['self', 'generic:balanced', 'generic:pressure', 'generic:zoner', 'generic:counter'];
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const sideOf = (f: LoadedFighter): DuelSide => ({ id: f.id, packHash: f.packHash, def: f.def, brainSource: f.brainSource, strategy: ownStrategy(f) });

async function manifestMeta(e: FighterEntry): Promise<Meta | null> {
  if (!e.files.includes('manifest.json')) return null;
  try {
    const r = await fetch(fighterBase(e) + 'manifest.json');
    return r.ok ? ((await r.json()) as Meta) : null;
  } catch {
    return null;
  }
}

/** 所有能选的角色：本地 fighters/ + 每个已发布战役的最新版本（某个战役读不出来就跳过并记一条提示） */
async function loadRoster(): Promise<{ roster: RosterItem[]; warnings: string[] }> {
  const warnings: string[] = [];
  const local = await fighterIndex();
  const meta = new Map(await Promise.all(local.map(async e => [e.id, await manifestMeta(e)] as const)));
  const names = await campaignList().catch(() => [] as string[]);
  // 新战役在前：锚点 / 基线重复时留最新那份
  const groups = await Promise.all([...names].reverse().map(async name => {
    try {
      const v = pickVersion(await campaignVersions(name), null);
      const ref = { name, v };
      const [entries, board] = await Promise.all([campaignIndex(ref), loadBoard(ref)]);
      return campaignItems(name, v, board.snapshot.tournament?.own.rules ?? null, entries, board.works);
    } catch (e) {
      warnings.push(`战役 ${name} 没能读出来，已跳过：${(e as Error).message}`);
      return [];
    }
  }));
  return { roster: buildRoster(localItems(local, meta), groups), warnings };
}

/** 对战台：选两个角色 → 网页里跑完整场（无界面，几秒）→ 自动进回放并开播 */
export async function startDuel(q: URLSearchParams): Promise<void> {
  document.body.dataset.duel = '';
  const { roster, warnings } = await loadRoster();
  const byKey = new Map(roster.map(i => [i.key, i]));
  const replay = await startReplay(new URLSearchParams(q.has('stage') ? { stage: q.get('stage')! } : {}), roster.map(i => i.entry), null);
  const loaded = new Map<string, Promise<LoadedFighter>>();
  const getFighter = (key: string) => {
    if (!loaded.has(key)) loaded.set(key, loadFighter(byKey.get(key)!.entry));
    return loaded.get(key)!;
  };

  const panel = $('duel');
  const bar = $('duel-bar');
  const opt = (v: string, t: string) => `<option value="${esc(v)}">${esc(t)}</option>`;
  const fighters = groupRoster(roster)
    .map(g => `<optgroup label="${esc(g.group)}">${g.items.map(i => opt(i.key, i.source ? `${i.label}　〔${i.source}〕` : i.label)).join('')}</optgroup>`).join('');
  const brains = BRAINS.map(b => opt(b, b === 'self' ? '自带 AI' : b)).join('');
  panel.innerHTML = `
    <h2>对战台</h2>
    <div class="side"><b>P1</b><select name="p1">${fighters}</select><select name="p1brain">${brains}</select></div>
    <div class="side"><b>P2</b><select name="p2">${fighters}</select><select name="p2brain">${brains}</select></div>
    <div class="row"><label>种子 <input name="seed" placeholder="留空随机" size="12"></label><button data-act="go">开打</button><button data-act="swap">互换 P1 / P2</button></div>
    <div class="status"></div>
    <p>双方由 AI 操控，网页里直接打完整场，打完自动回放（空格播放 / 暂停，←/→ 逐帧，A 分析面板）。同样的种子和选择得到同样的结果。共 ${roster.length} 个角色；旧赛季的角色按当前规则重打，结果可能与当年榜上不同。</p>`;
  const field = (n: string) => panel.querySelector(`[name="${n}"]`) as HTMLInputElement | HTMLSelectElement;
  const status = panel.querySelector('.status') as HTMLElement;
  const go = panel.querySelector('[data-act="go"]') as HTMLButtonElement;
  const swap = panel.querySelector('[data-act="swap"]') as HTMLButtonElement;
  // 面板里的按键不要冒泡到回放页的快捷键（空格 / 方向键 / A）
  for (const t of ['keydown', 'keyup'] as const) panel.addEventListener(t, e => e.stopPropagation());

  const pickKey = (v: string | null, fallback: string) => (v && byKey.has(v) ? v : fallback);
  const first = (groupRoster(roster)[0]?.group.endsWith('正式参赛') ? groupRoster(roster)[0]!.items[0]!.key : null) ?? roster.find(i => i.key === 'iron-tide')?.key ?? roster[0]!.key;  // 有正式赛季时默认选赛季第一位
  field('p1').value = pickKey(q.get('p1'), first);
  field('p2').value = pickKey(q.get('p2'), roster.find(i => i.key !== field('p1').value)?.key ?? first);
  for (const n of ['p1brain', 'p2brain']) field(n).value = BRAINS.includes(q.get(n) ?? '') ? q.get(n)! : 'self';
  field('seed').value = q.get('seed') ?? '';

  const state = () => ({ p1: field('p1').value, p2: field('p2').value, p1brain: field('p1brain').value, p2brain: field('p2brain').value, seed: field('seed').value });
  const syncUrl = () => history.replaceState(null, '', duelUrl(state()));
  for (const n of ['p1', 'p2', 'p1brain', 'p2brain', 'seed']) field(n).addEventListener('change', syncUrl);

  const setStatus = (msg: string, bad = false) => {
    status.textContent = msg;
    status.classList.toggle('bad', bad);
    if (panel.hidden && msg) { bar.hidden = false; bar.textContent = msg; } // 面板收起时（再来一场）进度显示在顶栏
  };
  const busy = (b: boolean) => { go.disabled = b; swap.disabled = b; };
  let last: MatchRecord | null = null;
  if (warnings.length) setStatus(warnings.join('\n'), true);

  const showBar = (rec: MatchRecord) => {
    const w = rec.result.winner;
    const names = [byKey.get(rec.p1.id)?.label ?? rec.p1.id, byKey.get(rec.p2.id)?.label ?? rec.p2.id];
    const verdict = w === null ? '平局' : `${names[w]} 获胜`;
    bar.innerHTML = `<button data-act="again">再来一场（换种子）</button><button data-act="change">换对手</button><span>${esc(`${names[0]} vs ${names[1]} · ${rec.result.wins[0]}-${rec.result.wins[1]} · ${verdict} · 种子 ${rec.seed}`)}</span><button data-act="save">导出记录</button>`;
    bar.hidden = false;
  };

  async function fight(seedText: string): Promise<void> {
    busy(true);
    setStatus('读取角色…');
    try {
      const s = state();
      const seed = duelSeedFromQuery(seedText);
      const [a, b] = await Promise.all([getFighter(s.p1), getFighter(s.p2)]);
      const rec = await runDuel({
        sides: [sideOf(a), sideOf(b)], brains: [s.p1brain, s.p2brain], seed, generic: GENERIC,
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
      a.download = `arena-${last.p1.id.replace(/[^\w.-]+/g, '_')}-vs-${last.p2.id.replace(/[^\w.-]+/g, '_')}-${last.seed}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });

  panel.hidden = false;
  (window as unknown as { __duel: unknown }).__duel = { fight, state, roster, get last() { return last; } };
}
