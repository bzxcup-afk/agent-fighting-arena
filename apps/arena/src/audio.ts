import { SoundFx, webAudioPlayer } from '@arena/render';

const KEY = 'arena.muted';
let shared: SoundFx | null = null;

/** 整个页面共用一个音效器；F7 切换静音，记在 localStorage */
export function sharedSound(): SoundFx {
  if (shared) return shared;
  const s = new SoundFx(webAudioPlayer());
  try { s.muted = localStorage.getItem(KEY) === '1'; } catch { /* 受限环境：默认不静音 */ }
  window.addEventListener('keydown', e => {
    if (e.code !== 'F7') return;
    e.preventDefault();
    s.muted = !s.muted;
    try { localStorage.setItem(KEY, s.muted ? '1' : '0'); } catch { /* 存不了就算了 */ }
  });
  shared = s;
  return s;
}
