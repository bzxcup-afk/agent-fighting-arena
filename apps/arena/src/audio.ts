import { SoundFx, webAudioPlayer } from '@arena/render';

const KEY = 'arena.muted';
const BGM_VOLUME = 0.32;
const BATTLE_TRACKS = [
  '/bgm/meridian_court_cyber_dojo.mp3',
  '/bgm/neon_overdrive_rush.mp3',
  '/bgm/crimson_boss_showdown.mp3',
] as const;
const LOBBY_TRACK = '/bgm/character_select_lobby.mp3';

let shared: SoundFx | null = null;
let bgmAudio: HTMLAudioElement | null = null;
let bgmUrl: string | null = null;
let battleIndex = 0;
let listenersAttached = false;
let unlockAttached = false;

function isMuted(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

function setMuted(muted: boolean): void {
  if (shared) shared.muted = muted;
  if (bgmAudio) {
    bgmAudio.muted = muted;
    if (!muted && bgmAudio.paused && bgmUrl) tryPlay(bgmAudio);
  }
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* 存不了就算了 */ }
}

function tryPlay(el: HTMLAudioElement): void {
  if (isMuted()) return;
  void el.play().catch(() => {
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
  window.addEventListener('keydown', e => {
    if (e.code === 'F7') {
      e.preventDefault();
      setMuted(!(shared?.muted ?? isMuted()));
    } else if (e.code === 'F8') {
      e.preventDefault();
      nextBgm();
    }
  });
}

/** 整个页面共用一个音效器；F7 切换静音（含 BGM），F8 切换战斗 BGM，记在 localStorage */
export function sharedSound(): SoundFx {
  if (shared) return shared;
  const s = new SoundFx(webAudioPlayer());
  s.muted = isMuted();
  attachGlobalKeys();
  shared = s;
  return s;
}

/** 播放循环背景音乐（lobby: 选人/准备；battle: 对战/回放） */
export function playBgm(kind: 'lobby' | 'battle', trackIndex?: number): void {
  attachGlobalKeys();
  if (kind === 'battle' && trackIndex !== undefined) {
    battleIndex = ((trackIndex % BATTLE_TRACKS.length) + BATTLE_TRACKS.length) % BATTLE_TRACKS.length;
  }
  const url = kind === 'lobby' ? LOBBY_TRACK : BATTLE_TRACKS[battleIndex]!;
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
}

/** 切换到下一首战斗背景音乐 */
export function nextBgm(): void {
  battleIndex = (battleIndex + 1) % BATTLE_TRACKS.length;
  playBgm('battle', battleIndex);
}
