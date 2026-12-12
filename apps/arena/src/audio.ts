import { SoundFx, webAudioPlayer } from '@arena/render';
import { mountBgmControl } from './bgm-ui';
import { BATTLE_TRACKS, LOBBY_TRACK, parseTrackIndex, wrapIndex } from './bgm-model';

const MUTE_KEY = 'arena.muted';
const SFX_VOLUME_KEY = 'arena.sfx.volume';
/** 上次选的战斗曲序号：F8 或点"下一首"时记下，下次打开页面从这首开始 */
const BATTLE_KEY = 'arena.bgm.battle';
const BGM_VOLUME = 0.32;

export type BgmKind = 'lobby' | 'battle';
export interface BgmState { kind: BgmKind | null; title: string; muted: boolean; soundVolume: number }

let shared: SoundFx | null = null;
let bgmAudio: HTMLAudioElement | null = null;
let bgmUrl: string | null = null;
let bgmKind: BgmKind | null = null;
let battleIndex: number | null = null;
let listenersAttached = false;
let unlockAttached = false;
const subscribers = new Set<() => void>();

const notify = () => { for (const f of subscribers) f(); };

function load(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function save(key: string, v: string): void {
  try { localStorage.setItem(key, v); } catch { /* 受限环境存不了就算了 */ }
}

function isMuted(): boolean { return load(MUTE_KEY) === '1'; }

function parseVolume(value: string | null): number {
  const n = value === null ? NaN : Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.8;
}

function currentSoundVolume(): number { return parseVolume(load(SFX_VOLUME_KEY)); }

function currentBattle(): number {
  if (battleIndex === null) battleIndex = parseTrackIndex(load(BATTLE_KEY));
  return battleIndex;
}

function setMuted(muted: boolean): void {
  if (shared) shared.muted = muted;
  if (bgmAudio) {
    bgmAudio.muted = muted;
    if (!muted && bgmAudio.paused && bgmUrl) tryPlay(bgmAudio);
  }
  save(MUTE_KEY, muted ? '1' : '0');
  notify();
}

export function toggleMute(): void { setMuted(!(shared?.muted ?? isMuted())); }

/** 设置音效总线音量，和 BGM 音量、静音状态独立保存。 */
export function setSoundVolume(value: number): void {
  const volume = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0.8));
  if (shared) shared.volume = volume;
  save(SFX_VOLUME_KEY, String(volume));
  notify();
}

function tryPlay(el: HTMLAudioElement): void {
  if (isMuted()) return;
  void el.play().catch(() => {
    // 浏览器拦了自动播放：等第一次点击或按键再放
    if (unlockAttached) return;
    unlockAttached = true;
    const resume = () => {
      unlockAttached = false;
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
      if (bgmAudio && !isMuted() && bgmAudio.paused) void bgmAudio.play().catch(() => {});
    };
    window.addEventListener('pointerdown', resume, { once: true });
    window.addEventListener('keydown', resume, { once: true });
  });
}

function attachGlobalKeys(): void {
  if (listenersAttached) return;
  listenersAttached = true;
  // 捕获阶段监听：对战面板会拦下冒泡的按键，焦点在面板里时 F7 / F8 也要能用
  window.addEventListener('keydown', e => {
    if (e.repeat) return;
    if (e.code === 'F7') { e.preventDefault(); toggleMute(); }
    else if (e.code === 'F8') { e.preventDefault(); nextBgm(); }
  }, true);
}

/** 整个页面共用一个音效器；F7 切换静音（含 BGM），F8 切换战斗 BGM，都记在 localStorage */
export function sharedSound(): SoundFx {
  if (shared) return shared;
  const s = new SoundFx(webAudioPlayer());
  s.muted = isMuted();
  s.volume = currentSoundVolume();
  attachGlobalKeys();
  shared = s;
  return s;
}

export function bgmState(): BgmState {
  const title = bgmKind === 'lobby' ? LOBBY_TRACK.title : BATTLE_TRACKS[currentBattle()]!.title;
  return { kind: bgmKind, title, muted: shared?.muted ?? isMuted(), soundVolume: shared?.volume ?? currentSoundVolume() };
}

/** 背景音乐或静音状态变化时回调（页面上的音乐控制条用）；返回取消订阅的函数 */
export function onBgmChange(f: () => void): () => void {
  subscribers.add(f);
  return () => subscribers.delete(f);
}

/** 播放循环背景音乐（lobby: 选人 / 准备；battle: 对战 / 回放）。战斗曲默认接着上次选的那首 */
export function playBgm(kind: BgmKind, trackIndex?: number): void {
  attachGlobalKeys();
  if (kind === 'battle' && trackIndex !== undefined) {
    battleIndex = wrapIndex(trackIndex);
    save(BATTLE_KEY, String(battleIndex));
  }
  bgmKind = kind;
  const url = kind === 'lobby' ? LOBBY_TRACK.url : BATTLE_TRACKS[currentBattle()]!.url;
  if (!bgmAudio) {
    bgmAudio = new Audio();
    bgmAudio.loop = true;
    bgmAudio.volume = BGM_VOLUME;
    bgmAudio.muted = isMuted();
  }
  if (bgmUrl !== url) {
    bgmUrl = url;
    bgmAudio.src = url;
  }
  tryPlay(bgmAudio);
  mountBgmControl({ state: bgmState, next: nextBgm, toggleMute, setSoundVolume, subscribe: onBgmChange });
  notify();
}

/** 切换到下一首战斗背景音乐并记住；正在放大厅曲时先切到上次选的那首战斗曲 */
export function nextBgm(): void {
  playBgm('battle', bgmKind === 'battle' ? currentBattle() + 1 : currentBattle());
}
