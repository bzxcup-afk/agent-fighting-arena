import { Engine, Scene, Vector3, type AssetContainer } from '@babylonjs/core';
import { BrainPlayer, chooseBrain, REACTION_DELAY } from '@arena/ai-runtime';
import GENERIC from '@arena/ai-runtime/brains/generic.js?raw';
import {
  ArenaRenderer, createStage, FighterView, FixedStep, KeyTracker, loadFighterAsset, LocalMatch, MatchDriver,
  P1_KEYS, P2_KEYS, snapPositions, SoundFx, webAudioPlayer,
  type Controller, type KeyMap, type PosSnap,
} from '@arena/render';
import { compileLegacyFighter, validateFx, validateManifest, type CompiledFighter, type FxFile, type Manifest, type MovesFile } from '@arena/spec';
import { buildArcadeLadder, type ArcadeStageSpec, type CgFighterCard, type CgMode } from './cg-arcade';
import { initCrazyGamesSdk, notifyGameplayStart, notifyGameplayStop, notifyHappytime } from './cg-sdk';
import { HudDom } from './hud-dom';
import { loadArenaStage } from './scenery';
import { prefersReducedMotion } from './stage-catalog';

type Lang = 'en' | 'zh';

const SOLO_P1_KEYS: KeyMap = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  L: ['KeyJ', 'KeyZ'],
  H: ['KeyK', 'KeyX'],
  SP: ['KeyL', 'KeyC'],
  G: ['KeyU', 'KeyV'],
};

const SCROLL_BLOCK_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

interface LoadedCgFighter {
  card: CgFighterCard;
  def: CompiledFighter;
  manifest: Manifest | null;
  fx: FxFile | null;
  brainSource: string | null;
  glbUrl: string;
}

class CgAudio {
  readonly sound = new SoundFx(webAudioPlayer());
  private bgm: HTMLAudioElement | null = null;
  private curUrl = '';
  muted = false;

  setMuted(m: boolean): void {
    this.muted = m;
    this.sound.muted = m;
    if (this.bgm) {
      this.bgm.muted = m;
      if (!m && this.bgm.paused && this.curUrl) void this.bgm.play().catch(() => {});
    }
  }

  toggle(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  play(relUrl: string): void {
    if (!this.bgm) {
      this.bgm = new Audio();
      this.bgm.loop = true;
      this.bgm.volume = 0.28;
      this.bgm.muted = this.muted;
    }
    if (this.curUrl !== relUrl) {
      this.curUrl = relUrl;
      this.bgm.src = relUrl;
    }
    if (!this.muted) {
      void this.bgm.play().catch(() => {
        const unlock = () => {
          window.removeEventListener('pointerdown', unlock);
          window.removeEventListener('keydown', unlock);
          if (this.bgm && !this.muted && this.bgm.paused) void this.bgm.play().catch(() => {});
        };
        window.addEventListener('pointerdown', unlock, { once: true });
        window.addEventListener('keydown', unlock, { once: true });
      });
    }
  }
}

const BATTLE_BGMS = [
  './bgm/meridian_court_cyber_dojo.mp3',
  './bgm/neon_overdrive_rush.mp3',
  './bgm/crimson_boss_showdown.mp3',
];

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const audio = new CgAudio();
let lang: Lang = 'en';
let roster: CgFighterCard[] = [];
let mode: CgMode = 'arcade';
let p1Id = '';
let p2Id = '';
let vsDifficulty: 'easy' | 'normal' | 'model' = 'normal';
let vsStage: 'sakura-peak' | 'meridian-court' | 'lantern-quay' = 'sakura-peak';
let pickSlot: 1 | 2 = 1;

let activeLadder: ArcadeStageSpec[] = [];
let activeStageIdx = 0;

const canvas = $('view') as HTMLCanvasElement;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
window.addEventListener('resize', () => engine.resize());

let activeCleanup: (() => void) | null = null;
const fighterCache = new Map<string, Promise<LoadedCgFighter>>();

function hudT(msg: string, ...values: unknown[]): string {
  const map: Record<string, string> = {
    '第 {0} 局': 'Round {0}',
    '开打！': 'FIGHT!',
    '时间到': 'TIME UP',
    '平局': 'DRAW',
    '{0} 获胜': '{0} WINS',
    '{0} 连击': '{0} HIT',
  };
  const tpl = lang === 'en' ? (map[msg] ?? msg) : msg;
  return tpl.replace(/\{(\d+)\}/g, (_, i) => String(values[Number(i)] ?? ''));
}

function tr(en: string, zh: string): string {
  return lang === 'zh' ? zh : en;
}

function fighterName(c: CgFighterCard): string {
  return lang === 'zh' ? c.nameZh : c.nameEn;
}

function setLoading(show: boolean, msg = ''): void {
  $('cg-loading').hidden = !show;
  if (msg) $('cg-loading-text').textContent = msg;
}

function flash(): void {
  const el = $('flash');
  el.classList.remove('on');
  void el.offsetWidth;
  el.classList.add('on');
}

async function fetchText(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Failed to load ${url} (HTTP ${r.status})`);
  return r.text();
}

function loadCgFighter(card: CgFighterCard): Promise<LoadedCgFighter> {
  const cached = fighterCache.get(card.id);
  if (cached) return cached;
  const p = (async () => {
    const [movesText, framesText] = await Promise.all([
      fetchText(`${card.base}moves.json`),
      fetchText(`${card.base}frames.json`),
    ]);
    const moves = JSON.parse(movesText) as MovesFile;
    const def = compileLegacyFighter(card.id, moves, JSON.parse(framesText));
    let manifest: Manifest | null = null;
    if (card.files.includes('manifest.json')) {
      const v = validateManifest(JSON.parse(await fetchText(`${card.base}manifest.json`)));
      if (v.ok) manifest = v.manifest;
    }
    let fx: FxFile | null = null;
    if (card.files.includes('fx.json')) {
      const v = validateFx(JSON.parse(await fetchText(`${card.base}fx.json`)), moves);
      if (v.ok) fx = v.fx;
    }
    const brainSource = card.files.includes('brain.js') ? await fetchText(`${card.base}brain.js`) : null;
    return { card, def, manifest, fx, brainSource, glbUrl: `${card.base}fighter.glb` };
  })();
  fighterCache.set(card.id, p);
  return p;
}

function clearActiveScene(): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  engine.stopRenderLoop();
}

/** 大厅 3D 展示台：实时 PBR 展示当前选中的角色与舞台 */
let previewToken = 0;
async function showLobbyPreview(card: CgFighterCard, stageId: 'sakura-peak' | 'meridian-court' | 'lantern-quay'): Promise<void> {
  const token = ++previewToken;
  clearActiveScene();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;

  const [arenaStage, asset] = await Promise.all([
    loadArenaStage(scene, stageId),
    loadFighterAsset(scene, `${card.base}fighter.glb`),
  ]);

  if (token !== previewToken) {
    asset.dispose();
    arenaStage.scenery?.dispose();
    scene.dispose();
    return;
  }

  const { camera, shadow } = createStage(scene, { shadows: true, ...arenaStage });
  // 相机在 +Z 侧正对舞台布景与顺光；镜头和目标偏 -X，让处于 x=0 的角色自然落在画面右半区
  camera.position.set(-0.8, 1.32, 3.9);
  camera.setTarget(new Vector3(-0.8, 0.98, 0));

  const fv = new FighterView(scene, asset, 'p_', { hideProjectiles: false });
  if (shadow) for (const m of fv.root.getChildMeshes()) shadow.addShadowCaster(m);
  fv.place(0, 0, 1);

  let angle = 0;
  let frame = 0;
  let last = performance.now();

  engine.runRenderLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    angle += dt * 0.45;
    // 角色默认朝 +X，-PI/2 正面朝向 +Z 镜头；加一点 3/4 侧身与轻缓摆动
    fv.root.rotation.y = -Math.PI / 2 + 0.35 + Math.sin(angle) * 0.25;
    const len = fv.lengths.idle ?? 1;
    frame = (frame + dt * 60) % len;
    fv.show({ group: 'idle', frame: Math.floor(frame) });
    scene.render();
  });

  activeCleanup = () => {
    fv.dispose();
    arenaStage.scenery?.dispose();
    asset.dispose();
    scene.dispose();
  };
}

function renderLobby(): void {
  const p1 = roster.find(f => f.id === p1Id) ?? roster[0]!;
  const p2 = roster.find(f => f.id === p2Id) ?? roster[1] ?? roster[0]!;
  const ladder = buildArcadeLadder(roster, p1.id);
  const previewCard = (mode !== 'arcade' && pickSlot === 2) ? p2 : p1;
  const previewStage = mode === 'arcade' ? 'meridian-court' : vsStage;

  $('hud').hidden = true;
  $('battle-top').hidden = true;
  $('controls-bar').hidden = true;
  $('banner').textContent = '';
  $('cg-modal').hidden = true;
  $('cg-lobby').hidden = false;

  const cardsHtml = roster.map(c => {
    const isP1 = c.id === p1.id;
    const isP2 = mode !== 'arcade' && c.id === p2.id;
    const cls = isP1 && isP2 ? 'sel-both' : isP1 ? 'sel-p1' : isP2 ? 'sel-p2' : '';
    return `<button class="cg-card ${cls}" data-id="${esc(c.id)}" type="button">
      <div class="thumb">
        <img src="${esc(c.portrait)}" alt="${esc(fighterName(c))}" loading="eager" />
        <div class="badges">
          ${isP1 ? '<span class="badge p1">P1</span>' : ''}
          ${isP2 ? `<span class="badge p2">${mode === 'local_2p' ? 'P2' : 'CPU'}</span>` : ''}
          ${c.bossTier && !isP1 && !isP2 ? '<span class="badge boss">BOSS</span>' : ''}
        </div>
      </div>
      <div class="meta">
        <div class="cname">${esc(fighterName(c))}</div>
        <div class="cmodel">${esc(c.model)}</div>
      </div>
    </button>`;
  }).join('');

  const modePanelHtml = mode === 'arcade'
    ? `<div class="cg-box">
        <div class="cg-section-title">
          <span>${tr('5-STAGE ARCADE LADDER', '5 关街机闯关路线')}</span>
          <span>${tr('ROOKIE → MODEL BOSS', '入门 → 大模型 BOSS')}</span>
        </div>
        <div class="cg-ladder">
          ${ladder.map(s => `<div class="cg-step ${s.stageNum === 5 ? 'boss' : ''}">
            <div class="snum">${s.stageNum === 5 ? 'BOSS' : `S${s.stageNum}`}</div>
            <img src="${esc(s.opponent.portrait)}" alt="${esc(fighterName(s.opponent))}" />
            <div class="sname">${esc(fighterName(s.opponent))}</div>
            <div class="stier">${esc(tr(s.tierEn, s.tierZh))}</div>
          </div>`).join('')}
        </div>
      </div>`
    : `<div class="cg-box">
        <div class="cg-vs-opts">
          <button type="button" id="cg-slot-1" style="padding:5px 10px;border-radius:6px;cursor:pointer;font-weight:800;border:1px solid ${pickSlot === 1 ? 'var(--p1)' : 'var(--border)'};background:${pickSlot === 1 ? 'rgba(56,189,248,0.2)' : 'transparent'};color:#fff;">
            P1: ${esc(fighterName(p1))}
          </button>
          <button type="button" id="cg-slot-2" style="padding:5px 10px;border-radius:6px;cursor:pointer;font-weight:800;border:1px solid ${pickSlot === 2 ? 'var(--p2)' : 'var(--border)'};background:${pickSlot === 2 ? 'rgba(249,115,22,0.2)' : 'transparent'};color:#fff;">
            ${mode === 'local_2p' ? 'P2' : 'CPU'}: ${esc(fighterName(p2))}
          </button>
          ${mode === 'vs_ai' ? `<label>${tr('AI:', '难度:')}
            <select id="cg-diff">
              <option value="easy" ${vsDifficulty === 'easy' ? 'selected' : ''}>${tr('Easy', '简单')}</option>
              <option value="normal" ${vsDifficulty === 'normal' ? 'selected' : ''}>${tr('Normal', '普通')}</option>
              <option value="model" ${vsDifficulty === 'model' ? 'selected' : ''}>${tr('Model Native AI (Hard)', '大模型原生 AI（困难）')}</option>
            </select>
          </label>` : ''}
          <label>${tr('Stage:', '舞台:')}
            <select id="cg-stage">
              <option value="sakura-peak" ${vsStage === 'sakura-peak' ? 'selected' : ''}>${tr('Sakura Peak', '樱雪峰')}</option>
              <option value="meridian-court" ${vsStage === 'meridian-court' ? 'selected' : ''}>${tr('Meridian Court', '子午台')}</option>
              <option value="lantern-quay" ${vsStage === 'lantern-quay' ? 'selected' : ''}>${tr('Lantern Quay', '照水灯市')}</option>
            </select>
          </label>
        </div>
      </div>`;

  const startLabel = mode === 'arcade'
    ? tr('START ARCADE (STAGE 1 / 5)', '开始街机闯关（第 1 / 5 关）')
    : mode === 'vs_ai'
      ? tr('FIGHT VS AI', '开始人机对战')
      : tr('START 2P LOCAL FIGHT', '开始双人同屏对战');

  $('cg-lobby').innerHTML = `
    <div class="cg-header">
      <div class="cg-brand">
        <h1>AGENT FIGHTING ARENA</h1>
        <span class="sub">${tr('Every fighter & AI built from scratch by an LLM', '每位 3D 角色与战斗 AI 均由大模型自主打造')}</span>
      </div>
      <div class="cg-tabs">
        <button data-mode="arcade" class="${mode === 'arcade' ? 'active' : ''}" type="button">${tr('ARCADE', '街机闯关')}</button>
        <button data-mode="vs_ai" class="${mode === 'vs_ai' ? 'active' : ''}" type="button">${tr('VS AI', '人机对战')}</button>
        <button data-mode="local_2p" class="${mode === 'local_2p' ? 'active' : ''}" type="button">${tr('2P LOCAL', '双人同屏')}</button>
      </div>
      <div class="cg-tools">
        <button id="cg-lang" type="button">${lang === 'en' ? '中文' : 'EN'}</button>
        <button id="cg-mute" type="button">${audio.muted ? '🔇' : '🔊'}</button>
      </div>
    </div>

    <div class="cg-main">
      <div class="cg-roster-panel">
        <div class="cg-section-title">
          <span>${tr('SELECT YOUR FIGHTER', '选择你的参战角色')}</span>
          <span>${roster.length} ${tr('AI-BUILT FIGHTERS', '位 AI 造人')}</span>
        </div>
        <div class="cg-grid">${cardsHtml}</div>
        ${modePanelHtml}
      </div>

      <div class="cg-hero">
        <div class="h-model">${tr('Built by', '打造模型')} · ${esc(previewCard.model)}</div>
        <h2>${esc(fighterName(previewCard))}</h2>
        <div class="h-tag">${esc(tr(previewCard.taglineEn, previewCard.taglineZh))}</div>
        <button id="cg-start" class="cg-start-btn" type="button">${startLabel}</button>
      </div>
    </div>

    <div class="cg-footer">
      <div>
        ${mode === 'local_2p'
          ? `P1: <kbd>WASD</kbd> ${tr('Move', '移动')} <kbd>J</kbd>/<kbd>K</kbd>/<kbd>L</kbd>/<kbd>U</kbd> ${tr('Attack/Throw', '攻击/投')} &nbsp;|&nbsp; P2: <kbd>↑↓←→</kbd> <kbd>Num1-3</kbd> / <kbd>, . / M</kbd>`
          : `${tr('Controls', '操作')}: <kbd>WASD</kbd> ${tr('or', '或')} <kbd>↑↓←→</kbd> ${tr('Move & Block (Hold Back)', '移动 / 按后防御')} &nbsp; <kbd>J</kbd>/<kbd>Z</kbd> ${tr('Light', '轻')} &nbsp; <kbd>K</kbd>/<kbd>X</kbd> ${tr('Heavy', '重')} &nbsp; <kbd>L</kbd>/<kbd>C</kbd> ${tr('Special', '必杀')} &nbsp; <kbd>U</kbd>/<kbd>V</kbd> ${tr('Throw', '投技')} &nbsp; <kbd>J+K</kbd> ${tr('Super', '超杀')}`
        }
      </div>
      <div><kbd>ESC</kbd> ${tr('Pause', '暂停')}</div>
    </div>
  `;

  // 事件绑定
  $('cg-lobby').querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(btn => {
    btn.onclick = () => {
      mode = btn.dataset.mode as CgMode;
      pickSlot = 1;
      renderLobby();
    };
  });
  $('cg-lang').onclick = () => {
    lang = lang === 'en' ? 'zh' : 'en';
    renderLobby();
  };
  $('cg-mute').onclick = () => {
    audio.toggle();
    $('cg-mute').textContent = audio.muted ? '🔇' : '🔊';
  };
  $('cg-lobby').querySelectorAll<HTMLButtonElement>('.cg-card').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.id!;
      if (mode === 'arcade' || pickSlot === 1) p1Id = id;
      else p2Id = id;
      renderLobby();
    };
  });
  const s1 = document.getElementById('cg-slot-1');
  const s2 = document.getElementById('cg-slot-2');
  if (s1) s1.onclick = () => { pickSlot = 1; renderLobby(); };
  if (s2) s2.onclick = () => { pickSlot = 2; renderLobby(); };
  const diffSel = document.getElementById('cg-diff') as HTMLSelectElement | null;
  if (diffSel) diffSel.onchange = () => { vsDifficulty = diffSel.value as typeof vsDifficulty; };
  const stageSel = document.getElementById('cg-stage') as HTMLSelectElement | null;
  if (stageSel) stageSel.onchange = () => { vsStage = stageSel.value as typeof vsStage; renderLobby(); };

  $('cg-start').onclick = () => {
    if (mode === 'arcade') {
      activeLadder = buildArcadeLadder(roster, p1.id);
      activeStageIdx = 0;
      void launchArcadeStage(0);
    } else if (mode === 'vs_ai') {
      const brain = vsDifficulty === 'easy' ? 'generic:zoner' : vsDifficulty === 'normal' ? 'generic:balanced' : 'self';
      const delay = vsDifficulty === 'easy' ? 18 : vsDifficulty === 'normal' ? 14 : REACTION_DELAY;
      void startBattle({
        p1, p2, human: [true, false], p2Brain: brain, delay, stageId: vsStage,
        tag: `VS AI · ${tr(vsDifficulty.toUpperCase(), vsDifficulty === 'easy' ? '简单' : vsDifficulty === 'normal' ? '普通' : '大模型原生 AI')}`,
        bgmIdx: vsStage === 'lantern-quay' ? 2 : 0,
      });
    } else {
      void startBattle({
        p1, p2, human: [true, true], p2Brain: undefined, delay: REACTION_DELAY, stageId: vsStage,
        tag: tr('2P LOCAL VERSUS', '双人同屏对战'),
        bgmIdx: 1,
      });
    }
  };

  audio.play('./bgm/character_select_lobby.mp3');
  void showLobbyPreview(previewCard, previewStage);
}

async function launchArcadeStage(idx: number): Promise<void> {
  const step = activeLadder[idx]!;
  const p1 = roster.find(f => f.id === p1Id) ?? roster[0]!;
  await startBattle({
    p1,
    p2: step.opponent,
    human: [true, false],
    p2Brain: step.brain,
    delay: step.delay,
    stageId: step.stageId,
    tag: `${tr(`STAGE ${step.stageNum}/${step.totalStages}`, `第 ${step.stageNum}/${step.totalStages} 关`)} · ${tr(step.tierEn, step.tierZh)}`,
    bgmIdx: step.stageNum === 5 ? 2 : (step.stageNum - 1) % 2,
    arcadeStep: step,
  });
}

interface BattleParams {
  p1: CgFighterCard;
  p2: CgFighterCard;
  human: [boolean, boolean];
  p2Brain: string | undefined;
  delay: number;
  stageId: 'sakura-peak' | 'meridian-court' | 'lantern-quay';
  tag: string;
  bgmIdx: number;
  arcadeStep?: ArcadeStageSpec;
}

async function startBattle(bp: BattleParams): Promise<void> {
  previewToken++;
  clearActiveScene();
  $('cg-lobby').hidden = true;
  $('cg-modal').hidden = true;
  setLoading(true, tr(`Loading ${fighterName(bp.p1)} vs ${fighterName(bp.p2)}...`, `正在加载 ${fighterName(bp.p1)} vs ${fighterName(bp.p2)}...`));

  try {
    const [f1, f2] = await Promise.all([loadCgFighter(bp.p1), loadCgFighter(bp.p2)]);
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;

    const ctrls: Controller[] = [];
    const brainsToDispose: BrainPlayer[] = [];

    if (bp.human[0]) {
      ctrls.push({ kind: 'human', keys: bp.human[1] ? P1_KEYS : SOLO_P1_KEYS });
    }
    if (bp.human[1]) {
      ctrls.push({ kind: 'human', keys: P2_KEYS });
    } else {
      const chosen = chooseBrain(bp.p2Brain, { source: f2.brainSource, strategy: {} }, GENERIC);
      const player = await BrainPlayer.create(chosen.source, { side: 1, seed });
      const init = player.init(f2.def, f1.def, bp.delay, chosen.strategy);
      if (!init.ok) throw new Error(`AI init failed: ${init.error}`);
      brainsToDispose.push(player);
      ctrls.push({ kind: 'brain', player });
    }

    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const assetCache = new Map<string, Promise<AssetContainer>>();
    const loadAsset = (url: string) => {
      if (!assetCache.has(url)) assetCache.set(url, loadFighterAsset(scene, url));
      return assetCache.get(url)!;
    };
    const [assets, arenaStage] = await Promise.all([
      Promise.all([loadAsset(f1.glbUrl), loadAsset(f2.glbUrl)]),
      loadArenaStage(scene, bp.stageId),
    ]);

    const match = new LocalMatch(f1.def, f2.def);
    const driver = new MatchDriver(match, ctrls as [Controller, Controller], bp.delay);
    const renderer = new ArenaRenderer(scene, assets, {
      ...arenaStage,
      fx: [f1.fx, f2.fx],
      fxLow: false,
      reducedMotion: prefersReducedMotion(),
      onDanger: flash,
      sound: audio.sound,
    });
    renderer.reset(match.w);

    const hud = new HudDom($('hud'), $('banner'));
    const names: [string, string] = [
      `${fighterName(bp.p1)} · ${bp.p1.model}`,
      `${fighterName(bp.p2)} · ${bp.p2.model}`,
    ];
    const labels: [string, string] = [
      bp.human[0] ? 'PLAYER 1' : 'AI',
      bp.human[1] ? 'PLAYER 2' : (bp.arcadeStep ? tr(bp.arcadeStep.tierEn, bp.arcadeStep.tierZh) : 'CPU'),
    ];

    $('hud').hidden = false;
    $('battle-top').hidden = false;
    $('battle-stage-tag').textContent = bp.tag;
    $('battle-mute').textContent = audio.muted ? '🔇' : '🔊';
    $('controls-bar').hidden = false;
    $('controls-bar').innerHTML = bp.human[1]
      ? `P1: <kbd>WASD</kbd> <kbd>J</kbd><kbd>K</kbd><kbd>L</kbd><kbd>U</kbd> &nbsp;|&nbsp; P2: <kbd>↑↓←→</kbd> <kbd>Num1-3/0</kbd> / <kbd>, . / M</kbd>`
      : `<kbd>WASD</kbd>/<kbd>↑↓←→</kbd> ${tr('Move & Block', '移动/按后防')} &nbsp; <kbd>J</kbd>/<kbd>Z</kbd> ${tr('Light', '轻')} &nbsp; <kbd>K</kbd>/<kbd>X</kbd> ${tr('Heavy', '重')} &nbsp; <kbd>L</kbd>/<kbd>C</kbd> ${tr('Special', '必杀')} &nbsp; <kbd>U</kbd>/<kbd>V</kbd> ${tr('Throw', '投')} &nbsp; <kbd>J+K</kbd> ${tr('Super', '超杀')}`;

    setLoading(false);
    audio.play(BATTLE_BGMS[bp.bgmIdx % BATTLE_BGMS.length]!);
    notifyGameplayStart();

    const keys = new KeyTracker();
    const clock = new FixedStep();
    let prev: PosSnap | null = null;
    let paused = false;
    let finished = false;

    const showPauseModal = () => {
      paused = true;
      keys.clear();
      notifyGameplayStop();
      $('cg-modal').hidden = false;
      $('cg-modal').innerHTML = `<div class="cg-dialog">
        <h2>${tr('PAUSED', '已暂停')}</h2>
        <p class="sub">${esc(bp.tag)}</p>
        <div class="actions">
          <button id="m-resume" class="primary" type="button">${tr('RESUME', '继续战斗')}</button>
          <button id="m-restart" type="button">${tr('RESTART MATCH', '重打本局')}</button>
          <button id="m-mute" type="button">${audio.muted ? tr('UNMUTE AUDIO', '开启声音') : tr('MUTE AUDIO', '静音')}</button>
          <button id="m-back" type="button">${tr('CHARACTER SELECT', '返回选人')}</button>
        </div>
        <div class="keys-help">
          <b>P1:</b> WASD / Arrows = ${tr('Move & Hold Back to Block', '移动 / 按后防御')}<br/>
          J/Z = ${tr('Light', '轻攻击')}, K/X = ${tr('Heavy', '重攻击')}, L/C = ${tr('Special', '必杀')}, U/V = ${tr('Throw', '投技')}, J+K = ${tr('Super (Full Meter)', '超必杀（满能量）')}
        </div>
      </div>`;
      $('m-resume').onclick = () => {
        paused = false;
        $('cg-modal').hidden = true;
        notifyGameplayStart();
      };
      $('m-restart').onclick = () => { void startBattle(bp); };
      $('m-mute').onclick = () => {
        audio.toggle();
        $('battle-mute').textContent = audio.muted ? '🔇' : '🔊';
        $('m-mute').textContent = audio.muted ? tr('UNMUTE AUDIO', '开启声音') : tr('MUTE AUDIO', '静音');
      };
      $('m-back').onclick = () => {
        notifyGameplayStop();
        renderLobby();
      };
    };

    const showResultModal = (winner: 0 | 1 | null) => {
      finished = true;
      keys.clear();
      notifyGameplayStop();
      const p1Won = winner === 0;
      if (p1Won) notifyHappytime();

      const isArcade = Boolean(bp.arcadeStep);
      const isFinalClear = isArcade && p1Won && activeStageIdx + 1 >= activeLadder.length;

      let title = p1Won ? tr('VICTORY!', '胜利！') : winner === 1 ? tr('DEFEAT', '惜败') : tr('DRAW', '平局');
      let sub = `${fighterName(bp.p1)} ${match.w.wins[0]} - ${match.w.wins[1]} ${fighterName(bp.p2)}`;
      if (isFinalClear) {
        title = tr('🏆 ARCADE CHAMPION!', '🏆 街机通关冠军！');
        sub = tr(`You defeated all 5 AI-built fighters including ${fighterName(bp.p2)}!`, `你击败了全部 5 位大模型打造的强敌，登顶演武台！`);
      } else if (isArcade && p1Won) {
        const nextStep = activeLadder[activeStageIdx + 1]!;
        title = tr(`STAGE ${bp.arcadeStep!.stageNum} CLEAR!`, `第 ${bp.arcadeStep!.stageNum} 关通过！`);
        sub = tr(`Next opponent: ${fighterName(nextStep.opponent)} (${nextStep.tierEn})`, `下一关对手：${fighterName(nextStep.opponent)}（${nextStep.tierZh}）`);
      }

      $('cg-modal').hidden = false;
      $('cg-modal').innerHTML = `<div class="cg-dialog">
        <h2>${title}</h2>
        <p class="sub ${p1Won ? 'win' : ''}">${esc(sub)}</p>
        <div class="actions">
          ${isArcade && p1Won && !isFinalClear
            ? `<button id="r-next" class="primary" type="button">${tr(`NEXT STAGE (${activeStageIdx + 2}/${activeLadder.length}) →`, `进入第 ${activeStageIdx + 2}/${activeLadder.length} 关 →`)}</button>`
            : `<button id="r-retry" class="primary" type="button">${isFinalClear ? tr('PLAY ARCADE AGAIN', '再通一次街机') : tr('REMATCH', '再来一局')}</button>`
          }
          <button id="r-back" type="button">${tr('CHARACTER SELECT', '返回选人')}</button>
        </div>
      </div>`;

      const nextBtn = document.getElementById('r-next');
      if (nextBtn) {
        nextBtn.onclick = () => {
          activeStageIdx++;
          void launchArcadeStage(activeStageIdx);
        };
      }
      const retryBtn = document.getElementById('r-retry');
      if (retryBtn) {
        retryBtn.onclick = () => {
          if (isFinalClear) {
            activeStageIdx = 0;
            void launchArcadeStage(0);
          } else {
            void startBattle(bp);
          }
        };
      }
      $('r-back').onclick = () => renderLobby();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (SCROLL_BLOCK_KEYS.has(e.code)) e.preventDefault();
      if (e.code === 'Escape' && !finished) {
        e.preventDefault();
        if (paused) {
          paused = false;
          $('cg-modal').hidden = true;
          notifyGameplayStart();
        } else {
          showPauseModal();
        }
        return;
      }
      if (!paused && !finished) {
        // 兼容 SOLO_P1_KEYS（含 Z/X/C/V）
        const mapped = mapSoloKey(e.code, !bp.human[1]);
        if (keys.key(mapped, true)) e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const mapped = mapSoloKey(e.code, !bp.human[1]);
      keys.key(mapped, false);
    };
    const onBlur = () => { keys.clear(); };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    $('battle-pause').onclick = () => { if (!finished) showPauseModal(); };
    $('battle-mute').onclick = () => {
      audio.toggle();
      $('battle-mute').textContent = audio.muted ? '🔇' : '🔊';
    };

    let last = performance.now();
    engine.runRenderLoop(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      const { steps, alpha } = clock.advance(paused || finished ? 0 : now - last);
      last = now;
      for (let i = 0; i < steps; i++) {
        if (match.over) { renderer.advanceOutro(match.w); continue; }
        prev = snapPositions(match.w);
        driver.step(keys.sample());
        renderer.onStep(match.w);
      }
      renderer.render(match.w, prev, paused || finished ? 1 : alpha, paused || finished ? 0 : dt);
      hud.update(match.hud.model(match.w, names, hudT, renderer.announcingKO, false), labels);
      scene.render();
      if (match.over && renderer.outroDone && !finished) {
        showResultModal(match.w.result?.winner ?? null);
      }
    });

    activeCleanup = () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      for (const b of brainsToDispose) b.dispose();
      arenaStage.scenery?.dispose();
      for (const a of assets) a.dispose();
      scene.dispose();
    };
  } catch (err) {
    setLoading(false);
    $('cg-modal').hidden = false;
    $('cg-modal').innerHTML = `<div class="cg-dialog">
      <h2>Error</h2>
      <p class="sub">${esc((err as Error).message)}</p>
      <div class="actions"><button id="e-back" class="primary" type="button">Back</button></div>
    </div>`;
    $('e-back').onclick = () => renderLobby();
  }
}

/** 单人模式下把方向键与 Z/X/C/V 映射到 KeyTracker 认识的 P1_KEYS 键码 */
function mapSoloKey(code: string, isSolo: boolean): string {
  if (!isSolo) return code;
  switch (code) {
    case 'ArrowUp': return 'KeyW';
    case 'ArrowDown': return 'KeyS';
    case 'ArrowLeft': return 'KeyA';
    case 'ArrowRight': return 'KeyD';
    case 'KeyZ': return 'KeyJ';
    case 'KeyX': return 'KeyK';
    case 'KeyC': return 'KeyL';
    case 'KeyV': return 'KeyU';
    default: return code;
  }
}

async function boot(): Promise<void> {
  setLoading(true, 'Loading Arena...');
  await initCrazyGamesSdk(muted => {
    audio.setMuted(muted);
  });
  const text = await fetchText('./fighters/roster.json');
  roster = JSON.parse(text) as CgFighterCard[];
  p1Id = roster[0]!.id;
  p2Id = roster[1]?.id ?? roster[0]!.id;
  setLoading(false);
  renderLobby();
}

void boot();
