import { Engine, Scene, type AssetContainer } from '@babylonjs/core';
import { compileFighter, type CompiledFighter } from '@arena/spec';
import {
  ArenaRenderer, debugRows, FixedStep, KeyTracker, loadFighterAsset, LocalMatch, P1_KEYS, P2_KEYS, readInput, snapPositions,
  type PosSnap,
} from '@arena/render';
import { HudDom } from './hud-dom';

const errorBox = document.getElementById('error')!;
function showError(msg: string): void {
  errorBox.hidden = false;
  errorBox.textContent = msg;
}

async function getJson(url: string): Promise<unknown> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`读取 ${url} 失败：HTTP ${r.status}`);
  return r.json();
}

async function loadDef(id: string): Promise<CompiledFighter> {
  const base = `/fighters/${encodeURIComponent(id)}/`;
  const [moves, frames] = await Promise.all([getJson(base + 'moves.json'), getJson(base + 'frames.json')]);
  return compileFighter(id, moves, frames);
}

async function main(): Promise<void> {
  const list = (await getJson('/fighters/index.json').catch(() => {
    throw new Error('没有找到角色产物。请先运行：pnpm arena:prepare');
  })) as string[];
  if (!list.length) throw new Error('角色列表为空。请先运行：pnpm arena:prepare');
  const q = new URLSearchParams(location.search);
  const ids: [string, string] = [q.get('p1') ?? list[0]!, q.get('p2') ?? list[1] ?? list[0]!];
  for (const id of ids) if (!list.includes(id)) throw new Error(`没有角色 "${id}"。可选：${list.join('、')}`);

  const defs = await Promise.all(ids.map(id => loadDef(id).catch(e => { throw new Error(`角色 ${id} 加载失败：\n${(e as Error).message}`); })));

  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const cache = new Map<string, Promise<AssetContainer>>();
  const asset = (id: string) => {
    if (!cache.has(id)) cache.set(id, loadFighterAsset(scene, `/fighters/${encodeURIComponent(id)}/fighter.glb`));
    return cache.get(id)!;
  };
  const assets = (await Promise.all(ids.map(asset))) as [AssetContainer, AssetContainer];

  const match = new LocalMatch(defs[0]!, defs[1]!);
  const renderer = new ArenaRenderer(scene, assets);
  renderer.reset(match.w);
  const hud = new HudDom(document.getElementById('hud')!, document.getElementById('banner')!);
  const debugBox = document.getElementById('debug')!;
  const keys = new KeyTracker();
  const clock = new FixedStep();
  let prev: PosSnap | null = null;
  let paused = false;

  const stepOnce = () => {
    const down = keys.sample();
    prev = snapPositions(match.w);
    match.tick([readInput(down, P1_KEYS), readInput(down, P2_KEYS)]);
    renderer.onStep(match.w);
  };

  addEventListener('keydown', e => {
    if (e.code === 'F1') { e.preventDefault(); renderer.debug = !renderer.debug; debugBox.hidden = !renderer.debug; return; }
    if (e.code === 'F2') { e.preventDefault(); paused = !paused; return; }
    if (e.code === 'F3') { e.preventDefault(); if (paused) stepOnce(); return; }
    if (e.code === 'Enter' && match.over) { match.restart(); prev = null; renderer.reset(match.w); return; }
    if (keys.key(e.code, true)) e.preventDefault();
  });
  addEventListener('keyup', e => { if (keys.key(e.code, false)) e.preventDefault(); });
  addEventListener('blur', () => keys.clear());
  addEventListener('resize', () => engine.resize());

  let last = performance.now();
  engine.runRenderLoop(() => {
    const now = performance.now();
    const { steps, alpha } = clock.advance(paused ? 0 : now - last);
    last = now;
    for (let i = 0; i < steps; i++) stepOnce();
    renderer.render(match.w, prev, paused ? 1 : alpha);
    hud.update(match.hud.model(match.w, ids));
    if (renderer.debug) debugBox.textContent = debugRows(match.w).join('\n');
    scene.render();
  });

  (window as unknown as { __arena: unknown }).__arena = { match, renderer, keys };
}

main().catch(e => showError((e as Error).message));
