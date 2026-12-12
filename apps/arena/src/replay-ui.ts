import { clauses, list, t } from './i18n';
import { Engine, Scene } from '@babylonjs/core';
import type { MatchRecord } from '@arena/harness';
import { ArenaRenderer, explain, FixedStep, hpPath, loadFighterAsset, ReplayPlayer, sideRows, type TimelineEntry } from '@arena/render';
import type { SimEvent } from '@arena/sim';
import type { Board } from '@arena/eval';
import { boardHref, entriesForReplay, replaySideBalances, type CampaignRef } from './board-model';
import { playBgm, sharedSound } from './audio';
import { HudDom } from './hud-dom';
import { loadArenaStage } from './scenery';
import { shouldHandleHotkey } from './hotkey';
import { campaignBase, displayName, loadFighter, resolveDataUrl, type FighterEntry } from './load';
import { fxQuality, prefersReducedMotion } from './stage-catalog';

const KINDS: SimEvent['type'][] = ['hit', 'block', 'counter_catch', 'danger', 'pushblock', 'throw_tech', 'round_end', 'match_end'];
const $ = (id: string) => document.getElementById(id)!;

function asRecord(raw: unknown): MatchRecord {
  const r = (raw && typeof raw === 'object' && 'record' in raw ? (raw as { record: unknown }).record : raw) as MatchRecord;
  if (!r || typeof r !== 'object' || !r.p1?.id || !r.p2?.id) throw new Error(t("不是对局记录文件（需要 pnpm fight 或 F6 导出的 .json）"));
  if (!r.replay) throw new Error(t("这场是弃权局，没有回放"));
  return r;
}

/** 回放页对外的句柄：对战台用它加载刚跑完的记录并自动开播 */
export interface ReplayHandle { load(raw: unknown, stage?: string): Promise<void>; play(): void }

export async function startReplay(q: URLSearchParams, index: FighterEntry[], campaign: { ref: CampaignRef; board: Board } | null = null): Promise<ReplayHandle> {
  document.body.dataset.mode = 'replay';
  $('replay').hidden = false;
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  addEventListener('resize', () => engine.resize());
  const hud = new HudDom($('hud'), $('banner'));
  let scene: Scene | null = null;
  let player: ReplayPlayer | null = null;
  let renderer: ArenaRenderer | null = null;
  let names: [string, string] = ['P1', 'P2'];
  let packOk: [boolean, boolean] = [true, true];
  let playing = false;
  let speed = 1;
  const clock = new FixedStep();
  const slider = document.querySelector('[data-act="seek"]') as HTMLInputElement;

  const describe = (entry: TimelineEntry) => explain(entry.event, entry.frame, player!.w, names, t);
  const refreshPanel = () => {
    if (!player) return;
    $('frame-panel').textContent = sideRows(player.w, t).join('\n');
    $('replay-frame').textContent = t("帧 {0} / {1}", player.pos, player.length);
    slider.value = String(player.pos);
    const last = player.eventsUpTo(player.pos, KINDS).at(-1);
    if (last) {
      const x = describe(last);
      $('explain').textContent = t("第 {0} 帧　{1}\n{2}", x.frame, x.title, x.lines.join('\n'));
    } else $('explain').textContent = '';
    for (const li of $('timeline').querySelectorAll('li')) li.classList.toggle('cur', Number((li as HTMLElement).dataset.frame) === last?.frame);
    const cur = document.getElementById('hp-cur');
    if (cur) { const x = (600 * player.pos) / Math.max(1, player.length); cur.setAttribute('x1', String(x)); cur.setAttribute('x2', String(x)); }
  };
  const seek = (n: number) => { if (!player) return; player.seekWithEffects(n, renderer!); refreshPanel(); };

  async function load(raw: unknown, stage = q.get('stage')): Promise<void> {
    const rec = asRecord(raw);
    const entries = entriesForReplay(raw, index, campaign?.board ?? null);
    const bals = replaySideBalances(raw);
    // 按记录里这一方的平衡版本加载，rules-0.7 回放的补帧才与对局时一致
    const fighters = await Promise.all(entries.map((e, i) => loadFighter(bals[i] ? { ...e, balance: bals[i] } : e)));
    packOk = [fighters[0]!.packHash === rec.p1.packHash, fighters[1]!.packHash === rec.p2.packHash];
    names = [displayName(fighters[0]!), displayName(fighters[1]!)];
    player = new ReplayPlayer(fighters[0]!.def, fighters[1]!.def, rec.replay!);
    scene?.dispose();
    renderer = null; // 新场景还没有相机和角色：渲染循环在 renderer 重建之前不能跑（否则每帧抛 No camera defined）
    scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const target = scene;
    const [assets, arenaStage] = await Promise.all([
      Promise.all([loadFighterAsset(target, fighters[0]!.glbUrl), loadFighterAsset(target, fighters[1]!.glbUrl)]),
      loadArenaStage(target, stage),
    ]);
    if (scene !== target) return;
    renderer = new ArenaRenderer(scene, assets, {
      ...arenaStage,
      fx: [fighters[0]!.fx, fighters[1]!.fx],
      fxLow: fxQuality(q) === 'low',
      reducedMotion: prefersReducedMotion(),
      sound: sharedSound(),
    });
    playBgm('battle');
    renderer.debug = document.body.hasAttribute('data-analysis'); // 默认干净；展开分析面板时一并打开判定框
    renderer.reset(player.w);
    slider.max = String(player.length);
    const warn: string[] = [];
    if (!packOk[0] || !packOk[1]) warn.push(t("角色内容哈希不一致（{0}）：角色改过，回放可能不一致", list(packOk.map((ok, i) => (ok ? '' : `P${i + 1}`)).filter(Boolean))));
    if (player.mismatch !== null) warn.push(t("✗ 检查点从第 {0} 个开始不一致", player.mismatch));
    $('replay-status').textContent = warn.length ? clauses(warn) : t("✓ 回放校验一致（{0} 个检查点，{1} 帧）　{2} vs {3}　种子 {4}", rec.replay!.checkpoints.length, player.length, rec.p1.brain, rec.p2.brain, rec.seed);
    $('replay-status').classList.toggle('bad', warn.length > 0);
    $('replay-drop').hidden = true;
    $('timeline').innerHTML = '';
    for (const entry of player.timeline.filter(e => KINDS.includes(e.event.type))) {
      const li = document.createElement('li');
      li.dataset.frame = String(entry.frame);
      li.textContent = t("{0}　{1}", entry.frame, describe(entry).title);
      li.addEventListener('click', () => seek(entry.frame));
      $('timeline').appendChild(li);
    }
    const svg = $('hp-curve');
    const W = 600, H = 60;
    svg.innerHTML = `${player.roundEnds.map(f => `<line class="round" x1="${(W * f) / player!.length}" x2="${(W * f) / player!.length}" y1="0" y2="${H}"/>`).join('')}
      <path class="p1" d="${hpPath(player.hp, 0, W, H)}"/><path class="p2" d="${hpPath(player.hp, 1, W, H)}"/>
      <line id="hp-cur" x1="0" x2="0" y1="0" y2="${H}"/>`;
    svg.onclick = ev => {
      const r = svg.getBoundingClientRect();
      seek(Math.round(((ev.clientX - r.left) / r.width) * player!.length));
    };
    refreshPanel();
  }

  const readFile = async (f: File) => { try { await load(JSON.parse(await f.text())); } catch (e) { $('replay-status').textContent = (e as Error).message; $('replay-status').classList.add('bad'); } };
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) void readFile(f); });
  ($('replay-drop').querySelector('input') as HTMLInputElement).addEventListener('change', e => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void readFile(f); });

  const jump = (dir: 1 | -1) => {
    if (!player) return;
    const f = dir > 0 ? player.nextEventFrame(player.pos, ['hit', 'block', 'counter_catch']) : player.prevEventFrame(player.pos, ['hit', 'block', 'counter_catch']);
    if (f !== null) seek(f);
  };
  const togglePlay = () => {
    if (!player || !renderer) return;
    if (!playing && player.pos === player.length && (player.w.phase !== 'matchEnd' || renderer.outroDone)) seek(0);
    playing = !playing;
  };
  document.querySelector('[data-act="play"]')!.addEventListener('click', togglePlay);
  document.querySelector('[data-act="prev"]')!.addEventListener('click', () => jump(-1));
  document.querySelector('[data-act="next"]')!.addEventListener('click', () => jump(1));
  (document.querySelector('[data-act="speed"]') as HTMLSelectElement).addEventListener('change', e => { speed = Number((e.target as HTMLSelectElement).value); });
  slider.addEventListener('input', () => seek(Number(slider.value)));
  addEventListener('keydown', e => {
    if (!player) return;
    const n = e.shiftKey ? 10 : 1;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); playing = false; seek(player.pos + n); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); playing = false; seek(player.pos - n); }
    else if (e.code === 'BracketRight') jump(1);
    else if (e.code === 'BracketLeft') jump(-1);
    else if (e.code === 'F1') { e.preventDefault(); if (renderer) renderer.debug = !renderer.debug; }
    else if (e.code === 'KeyA' && shouldHandleHotkey(e)) toggleAnalysis();
  });

  const toggleAnalysis = () => {
    const on = document.body.toggleAttribute('data-analysis');
    if (renderer) renderer.debug = on;
  };
  $('analysis-toggle').addEventListener('click', toggleAnalysis);

  let last = performance.now();
  engine.runRenderLoop(() => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    if (!player || !renderer || !scene) return;
    if (playing) {
      const { steps } = clock.advance(dt * speed);
      for (let i = 0; i < steps; i++) {
        if (player.pos === player.length && player.w.phase === 'matchEnd') {
          renderer.advanceOutro(player.w);
          if (renderer.outroDone) { playing = false; break; }
          continue;
        }
        if (!player.stepForward()) { playing = false; break; }
        renderer.onStep(player.w);
      }
      if (steps) refreshPanel();
    } else clock.advance(0);
    (document.querySelector('[data-act="play"]') as HTMLButtonElement).textContent = playing ? '⏸' : '▶';
    renderer.render(player.w, null, 1, playing ? dt * speed / 1000 : 0);
    hud.update(player.hud.model(player.w, names, t, renderer.announcingKO, false));
    scene.render();
  });

  (window as unknown as { __arena: unknown }).__arena = {
    get player() { return player; }, get renderer() { return renderer; }, load,
    status: () => ({ verified: player?.mismatch === null && packOk[0] && packOk[1], mismatch: player?.mismatch ?? null, packOk }),
  };

  const match = q.get('match');
  const src = campaign && match !== null
    ? `${campaignBase(campaign.ref)}${q.get('set') === 'generic' ? 'generic' : 'own'}/${encodeURIComponent(match)}.json`
    : (q.get('src') ? resolveDataUrl(q.get('src')!) : null);
  if (campaign) {
    const back = document.createElement('a');
    back.id = 'board-back';
    back.href = boardHref(campaign.ref);
    back.textContent = t("← 返回 {0} v{1} 排名", campaign.ref.name, campaign.ref.v);
    $('replay').prepend(back);
  }
  if (src) {
    const r = await fetch(src);
    if (!r.ok) throw new Error(t("读取回放 {0} 失败：HTTP {1}", src, r.status));
    await load(await r.json());
  }
  return { load, play: () => { playing = true; } };
}
