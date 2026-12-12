import { list, t } from './i18n';
import { Engine, Scene, type AssetContainer } from '@babylonjs/core';
import { BrainPlayer, chooseBrain, REACTION_DELAY } from '@arena/ai-runtime';
import { LATEST_RULES, type RulesId } from '@arena/sim';
import GENERIC from '@arena/ai-runtime/brains/generic.js?raw';
import type { MatchRecord, SideMeta } from '@arena/harness';
import {
  ArenaRenderer, buildRecord, debugRows, FixedStep, KeyTracker, loadFighterAsset, LocalMatch, MatchDriver,
  P1_KEYS, P2_KEYS, sha256Hex, snapPositions, type Controller, type PosSnap,
} from '@arena/render';
import { playBgm, sharedSound } from './audio';
import { HudDom } from './hud-dom';
import { loadArenaStage } from './scenery';
import { legacyHuman } from './fight-model';
import { displayName, loadFighter, ownStrategy, type FighterEntry, type LoadedFighter } from './load';
import { fxQuality, prefersReducedMotion } from './stage-catalog';

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!;

function pick(index: FighterEntry[], q: URLSearchParams): [FighterEntry, FighterEntry] {
  const ids = [q.get('p1') ?? index[0]!.id, q.get('p2') ?? index[1]?.id ?? index[0]!.id];
  return ids.map(id => {
    const e = index.find(x => x.id === id);
    if (!e) throw new Error(t("没有角色 \"{0}\"。可选：{1}", id, list(index.map(x => x.id))));
    return e;
  }) as [FighterEntry, FighterEntry];
}

function flash(): void {
  const el = document.getElementById('flash')!;
  el.classList.remove('on');
  void el.offsetWidth; // 重新触发 CSS 动画
  el.classList.add('on');
}

export interface PlayOpts {
  entries: [FighterEntry, FighterEntry];
  fighters?: [LoadedFighter, LoadedFighter];
  /** 哪边用键盘：P1 用 P1_KEYS，P2 用 P2_KEYS */
  human: [boolean, boolean];
  /** AI 一方的大脑：'self' 或 'generic:<风格>'；undefined = 自带 AI */
  brains: [string | undefined, string | undefined];
  seed: number | null;
  delay: number | null;
  stage: string | null;
  fxLow?: boolean;
  /** 规则版本；缺省最新 */
  rules?: RulesId;
  startX?: number;
  maxFrames?: number;
  bestOf?: 3;
  onFinish?: (record: MatchRecord) => void;
  signal?: AbortSignal;
  /** 按 Esc 时调用（对战页：回到选人）；不给则 Esc 无动作 */
  onExit?: () => void;
}

/** 旧网址 mode=local|cpu|watch：角色从本地（或 campaign=）索引里按 id 找 */
export async function startLegacyPlay(mode: 'local' | 'cpu' | 'watch', q: URLSearchParams, index: FighterEntry[]): Promise<void> {
  return startPlay({
    entries: pick(index, q), human: legacyHuman(mode),
    brains: [q.get('p1brain') ?? undefined, q.get('p2brain') ?? undefined],
    seed: q.get('seed') !== null ? Number(q.get('seed')) >>> 0 : null,
    delay: q.get('delay') !== null ? Number(q.get('delay')) : null,
    stage: q.get('stage'),
    fxLow: fxQuality(q) === 'low',
  });
}

export async function startPlay(o: PlayOpts): Promise<void> {
  const fighters = o.fighters ?? await Promise.all(o.entries.map(loadFighter));
  o.signal?.throwIfAborted();
  const seed = o.seed ?? randomSeed();
  const delay = o.delay ?? REACTION_DELAY;
  const rules = o.rules ?? LATEST_RULES;
  const human = o.human;

  const ctrls: Controller[] = [];
  const sides: SideMeta[] = [];
  const players: (BrainPlayer | null)[] = [];
  let engine: Engine | undefined;
  const banner = document.getElementById('banner')!;
  const debugBox = document.getElementById('debug')!;
  const events = new AbortController();
  const dispose = () => {
    events.abort();
    o.signal?.removeEventListener('abort', dispose);
    if (engine) {
      engine.dispose();
      engine = undefined;
      banner.textContent = '';
      debugBox.hidden = true;
      debugBox.textContent = '';
      document.getElementById('flash')!.classList.remove('on');
      delete (window as Window & { __arena?: unknown }).__arena;
    }
    for (const player of players.splice(0)) player?.dispose();
  };
  o.signal?.addEventListener('abort', dispose, { once: true });
  try {
    for (const i of [0, 1] as const) {
      const f = fighters[i]!;
      if (human[i]) {
        ctrls.push({ kind: 'human', keys: i === 0 ? P1_KEYS : P2_KEYS });
        players.push(null);
        sides.push({ id: f.id, packHash: f.packHash, brain: 'keyboard', brainHash: '', strategy: {}, balance: f.def.balance ?? null });
        continue;
      }
      const c = chooseBrain(o.brains[i], { source: f.brainSource, strategy: ownStrategy(f) }, GENERIC);
      const player = await BrainPlayer.create(c.source, { side: i, seed });
      players.push(player);
      o.signal?.throwIfAborted();
      const r = player.init(f.def, fighters[1 - i]!.def, delay, c.strategy, rules);
      if (!r.ok) throw new Error(t("P{0}（{1}）的 AI 初始化失败：{2}", i + 1, f.id, r.error));
      ctrls.push({ kind: 'brain', player });
      sides.push({ id: f.id, packHash: f.packHash, brain: c.name, brainHash: await sha256Hex(c.source), strategy: c.strategy, balance: f.def.balance ?? null });
    }

    o.signal?.throwIfAborted();
    const canvas = document.getElementById('view') as HTMLCanvasElement;
    const viewEngine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
    engine = viewEngine;
    const scene = new Scene(viewEngine);
    scene.useRightHandedSystem = true;
    const cache = new Map<string, Promise<AssetContainer>>();
    const asset = (url: string) => { if (!cache.has(url)) cache.set(url, loadFighterAsset(scene, url)); return cache.get(url)!; };
    const [assets, arenaStage] = await Promise.all([
      Promise.all([asset(fighters[0]!.glbUrl), asset(fighters[1]!.glbUrl)]),
      loadArenaStage(scene, o.stage),
    ]);
    o.signal?.throwIfAborted();

    const match = new LocalMatch(fighters[0]!.def, fighters[1]!.def, o.startX, rules, o.bestOf);
    const driver = new MatchDriver(match, ctrls as [Controller, Controller], delay);
    const fxLow = o.fxLow ?? (typeof location !== 'undefined' ? fxQuality(new URLSearchParams(location.search)) === 'low' : false);
    const renderer = new ArenaRenderer(scene, assets, {
      ...arenaStage,
      fx: [fighters[0]!.fx, fighters[1]!.fx],
      fxLow,
      reducedMotion: prefersReducedMotion(),
      onDanger: flash,
      sound: sharedSound(),
    });
    playBgm('battle');
    renderer.reset(match.w);
    const hud = new HudDom(document.getElementById('hud')!, banner);
    const labels: [string, string] = [0, 1].map(i => `${fighters[i]!.label} · ${sides[i]!.brain}`) as [string, string];
    const names: [string, string] = [displayName(fighters[0]!), displayName(fighters[1]!)];
    document.getElementById('seed')!.textContent = t("种子 {0}", seed);
    const keys = new KeyTracker();
    const clock = new FixedStep();
    let prev: PosSnap | null = null;
    let paused = false;
    let finished = false;
    const ended = () => match.over || (o.maxFrames !== undefined && match.inputs.length >= o.maxFrames);

    const stepOnce = () => {
      if (match.over) return renderer.advanceOutro(match.w);
      if (o.onFinish && ended()) return;
      prev = snapPositions(match.w);
      driver.step(keys.sample());
      renderer.onStep(match.w);
    };
    const record = () => buildRecord(match, { seed, delay, sides: [sides[0]!, sides[1]!], stats: [players[0]?.stats ?? null, players[1]?.stats ?? null] });
    const download = () => {
      const blob = new Blob([JSON.stringify(record())], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `arena-${fighters[0]!.id}-vs-${fighters[1]!.id}-${seed}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };

    addEventListener('keydown', e => {
      if (e.code === 'Escape' && o.onExit) { e.preventDefault(); o.onExit(); return; }
      if (e.code === 'F1') { e.preventDefault(); renderer.debug = !renderer.debug; debugBox.hidden = !renderer.debug; return; }
      if (e.code === 'F2') { e.preventDefault(); paused = !paused; return; }
      if (e.code === 'F3') { e.preventDefault(); if (paused) stepOnce(); return; }
      if (e.code === 'F6') { e.preventDefault(); download(); return; }
      if (e.code === 'Enter' && match.over && !o.onFinish) { location.reload(); return; }
      if (keys.key(e.code, true)) e.preventDefault();
    }, { signal: events.signal });
    addEventListener('keyup', e => { if (keys.key(e.code, false)) e.preventDefault(); }, { signal: events.signal });
    addEventListener('blur', () => keys.clear(), { signal: events.signal });
    addEventListener('resize', () => viewEngine.resize(), { signal: events.signal });

    let last = performance.now();
    viewEngine.runRenderLoop(() => {
      const now = performance.now();
      const elapsed = paused ? 0 : now - last;
      const { steps, alpha } = clock.advance(elapsed);
      last = now;
      for (let i = 0; i < steps; i++) stepOnce();
      renderer.render(match.w, prev, paused ? 1 : alpha, elapsed / 1000);
      hud.update(match.hud.model(match.w, names, t, renderer.announcingKO, !o.onFinish), labels);
      if (renderer.debug) debugBox.textContent = debugRows(match.w, t).join('\n');
      scene.render();
      if (o.onFinish && !finished && ended() && (!match.over || renderer.outroDone)) {
        finished = true;
        o.onFinish(record());
      }
    });

    (window as unknown as { __arena: unknown }).__arena = {
      match, driver, renderer, keys, seed, record,
      runFrames: (n: number) => { for (let i = 0; i < n; i++) stepOnce(); },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
