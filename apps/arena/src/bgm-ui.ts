import { t } from './i18n';
/**
 * 页面上的音乐控制条：静音按钮、当前曲名、下一首按钮。
 * 有回放条（对战页、回放页）时放进回放条，放在"分析"按钮前面；
 * 没有回放条（实时对局、旧 local / cpu / watch）时浮在右下角、操作说明上方。
 */

export interface BgmControlDeps {
  state: () => { kind: 'lobby' | 'battle' | null; title: string; muted: boolean; soundVolume: number };
  next: () => void;
  toggleMute: () => void;
  setSoundVolume: (value: number) => void;
  subscribe: (f: () => void) => unknown;
}

const ICON = {
  on: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none"/></svg>',
  off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" fill="none"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6l8 6-8 6zM13 6l8 6-8 6z"/></svg>',
};

let mounted = false;

export function mountBgmControl(d: BgmControlDeps): void {
  if (mounted) return;
  mounted = true;
  const el = document.createElement('div');
  el.id = 'bgm-ctl';
  el.innerHTML = `<button type="button" data-bgm="mute"></button><span class="bgm-title"></span><label class="sfx-volume" title="${t("音效音量")}"><span aria-hidden="true">SFX</span><input type="range" data-bgm="sfx-volume" min="0" max="1" step="0.05" aria-label="${t("音效音量")}"></label><button type="button" data-bgm="next" title="${t("下一首战斗曲（F8），会记住选择")}">${ICON.next}</button>`;
  const replay = document.getElementById('replay');
  const bar = document.getElementById('replay-bar');
  if (replay && bar && !replay.hidden) bar.insertBefore(el, document.getElementById('analysis-toggle'));
  else { el.classList.add('floating'); document.body.append(el); }

  const mute = el.querySelector<HTMLButtonElement>('[data-bgm="mute"]')!;
  const title = el.querySelector<HTMLElement>('.bgm-title')!;
  const volume = el.querySelector<HTMLInputElement>('[data-bgm="sfx-volume"]')!;
  const render = () => {
    const s = d.state();
    mute.innerHTML = s.muted ? ICON.off : ICON.on;
    mute.title = s.muted ? t("取消静音（F7）") : t("静音（F7，音效和音乐一起）");
    mute.classList.toggle('off', s.muted);
    title.textContent = s.title;
    title.title = t("{0}：{1}", s.kind === 'lobby' ? t("大厅曲") : t("战斗曲"), s.title);
    volume.value = String(s.soundVolume);
    el.classList.toggle('muted', s.muted);
  };
  el.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-bgm]');
    if (!b) return;
    if (b.dataset.bgm === 'mute') d.toggleMute();
    else if (b.dataset.bgm === 'next') d.next();
    else if (b.dataset.bgm === 'sfx-volume') d.setSoundVolume(Number((b as HTMLInputElement).value));
    if (b instanceof HTMLButtonElement) b.blur(); // 不留焦点，免得空格键再次触发按钮而不是回放的播放 / 暂停
  });
  el.addEventListener('input', e => {
    const input = (e.target as HTMLElement).closest<HTMLInputElement>('[data-bgm="sfx-volume"]');
    if (input) d.setSoundVolume(Number(input.value));
  });
  volume.addEventListener('keydown', e => {
    if (e.code.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(e.code)) e.stopPropagation();
  });
  // 回放条上的快捷键（空格、方向键）不受按钮影响
  el.addEventListener('keydown', e => { if (e.code === 'Space') e.preventDefault(); });
  d.subscribe(render);
  render();
}
