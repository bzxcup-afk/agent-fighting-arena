import { moveOf, type World } from '@arena/sim';
import { impactTier, superStartOf } from './presentation';

export type SoundCue = 'whoosh' | 'hit_light' | 'hit_heavy' | 'hit_counter' | 'hit_super' | 'block' | 'throw' | 'tech' | 'super' | 'super_release' | 'slam' | 'ko';

/** 本步该出哪些声音（只读模拟状态） */
export function soundCues(w: World): SoundCue[] {
  const out: SoundCue[] = [];
  for (const e of w.events) {
    if (e.type === 'hit') out.push(e.slot === 'throw' ? 'throw' : (`hit_${impactTier(e)}` as SoundCue));
    else if (e.type === 'block') out.push('block');
    else if (e.type === 'throw_tech') out.push('tech');
    else if (e.type === 'round_end' && e.reason === 'ko') out.push('ko');
  }
  for (const side of [0, 1] as const) {
    if (superStartOf(w, side)) out.push('super');
    const f = w.fighters[side];
    const m = f.mode === 'attack' ? moveOf(f) : null;
    // 超必杀保留独立的起手声。它的有效帧由宿主在真实释放时补
    // `super_release`，避免把超杀释放误报成普通挥空。
    if (m && f.move !== 'super' && w.hitstop === 0 && f.mf === m.startup + 1 && m.block !== 'projectile' && m.block !== 'teleport') out.push('whoosh');
  }
  return out;
}

/** 每步最多同时出几个声音（快放回放时不至于糊成一片） */
export const MAX_PER_STEP = 3;

/** 事件优先级。终结和超杀命中不能被同一步的普通挥空挤掉。 */
const cuePriority: Record<SoundCue, number> = {
  ko: 100, hit_super: 90, super_release: 85, hit_counter: 80, slam: 75,
  hit_heavy: 60, throw: 55, block: 40, tech: 38, hit_light: 30, whoosh: 10, super: 5,
};

function orderedCues(cues: readonly SoundCue[]): SoundCue[] {
  return cues.map((cue, index) => ({ cue, index }))
    .sort((a, b) => cuePriority[b.cue] - cuePriority[a.cue] || a.index - b.index)
    .map(({ cue }) => cue);
}

export interface SoundPlayer {
  (cue: SoundCue, gainScale?: number): void;
  reset?: () => void;
  setVolume?: (volume: number) => void;
}

/**
 * 音效总线。所有提示先经过这里排序、限流与 6 步内重复衰减，再交给播放器。
 * extra 用于渲染层确认的落地与超杀释放，避免从模拟状态猜演出结果。
 */
export class SoundBus {
  muted = false;
  private _volume = 1;
  private lastFrame = -1;
  private readonly recent = new Map<SoundCue, number>();
  constructor(private readonly play: SoundPlayer) {}
  get volume(): number { return this._volume; }
  set volume(value: number) {
    this._volume = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 1));
    this.play.setVolume?.(this._volume);
  }
  /** 每次 step 后调用；拖进度（只 reset、不 step）不会出声 */
  onStep(w: World, extra: readonly SoundCue[] = []): void {
    if (w.frame === this.lastFrame) return;
    this.lastFrame = w.frame;
    if (this.muted) return;
    const cues = orderedCues([...soundCues(w), ...extra]).slice(0, MAX_PER_STEP);
    for (const c of cues) {
      const previous = this.recent.get(c);
      const gainScale = previous !== undefined && w.frame - previous <= 6 ? 0.5 : 1;
      this.recent.set(c, w.frame);
      this.play(c, gainScale);
    }
    for (const [cue, frame] of this.recent) if (w.frame - frame > 6) this.recent.delete(cue);
  }
  reset(): void {
    this.lastFrame = -1;
    this.recent.clear();
    this.play.reset?.();
  }
}

/** 旧名称保留给宿主和外部包，新的代码可直接使用 SoundBus。 */
export class SoundFx extends SoundBus {}

interface Layer { kind: 'noise' | 'sine' | 'square' | 'triangle'; f0: number; f1: number; dur: number; gain: number; filter?: BiquadFilterType; fq?: number }
const RECIPES: Record<SoundCue, Layer[]> = {
  whoosh: [{ kind: 'noise', f0: 700, f1: 2600, dur: 0.13, gain: 0.14, filter: 'bandpass', fq: 1.2 }],
  hit_light: [{ kind: 'noise', f0: 3000, f1: 1500, dur: 0.06, gain: 0.32, filter: 'lowpass' }, { kind: 'sine', f0: 190, f1: 90, dur: 0.07, gain: 0.25 }],
  hit_heavy: [{ kind: 'noise', f0: 1800, f1: 600, dur: 0.13, gain: 0.45, filter: 'lowpass' }, { kind: 'sine', f0: 130, f1: 48, dur: 0.16, gain: 0.45 }],
  hit_counter: [{ kind: 'noise', f0: 1800, f1: 600, dur: 0.13, gain: 0.45, filter: 'lowpass' }, { kind: 'sine', f0: 130, f1: 48, dur: 0.16, gain: 0.4 }, { kind: 'triangle', f0: 900, f1: 1400, dur: 0.09, gain: 0.14 }],
  hit_super: [{ kind: 'noise', f0: 1500, f1: 300, dur: 0.25, gain: 0.5, filter: 'lowpass' }, { kind: 'sine', f0: 70, f1: 32, dur: 0.38, gain: 0.55 }],
  block: [{ kind: 'square', f0: 1250, f1: 900, dur: 0.05, gain: 0.1 }, { kind: 'noise', f0: 3500, f1: 3500, dur: 0.04, gain: 0.14, filter: 'highpass' }],
  throw: [{ kind: 'sine', f0: 210, f1: 75, dur: 0.2, gain: 0.35 }, { kind: 'noise', f0: 900, f1: 400, dur: 0.22, gain: 0.3, filter: 'lowpass' }],
  tech: [{ kind: 'triangle', f0: 1500, f1: 1750, dur: 0.08, gain: 0.15 }],
  super: [{ kind: 'sine', f0: 220, f1: 880, dur: 0.42, gain: 0.18 }, { kind: 'noise', f0: 400, f1: 2400, dur: 0.42, gain: 0.08, filter: 'bandpass', fq: 0.8 }],
  super_release: [{ kind: 'noise', f0: 900, f1: 180, dur: 0.22, gain: 0.28, filter: 'lowpass' }, { kind: 'sine', f0: 180, f1: 52, dur: 0.28, gain: 0.3 }],
  slam: [{ kind: 'noise', f0: 420, f1: 70, dur: 0.22, gain: 0.34, filter: 'lowpass' }, { kind: 'sine', f0: 92, f1: 38, dur: 0.2, gain: 0.3 }],
  ko: [{ kind: 'sine', f0: 300, f1: 55, dur: 0.75, gain: 0.4 }, { kind: 'noise', f0: 700, f1: 200, dur: 0.5, gain: 0.32, filter: 'lowpass' }],
};

/** Web Audio 实时合成；环境里没有 AudioContext 时返回空操作。第一次出声时才创建上下文（浏览器要求有过用户操作） */
export function webAudioPlayer(): SoundPlayer {
  const Ctx = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Ctx) return () => {};
  const make = Ctx;
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let repeated: BiquadFilterNode | null = null;
  const active = new Set<AudioScheduledSourceNode>();
  let noise: AudioBuffer | null = null;
  let broken = false;
  let volume = 1;
  const player = ((cue: SoundCue, gainScale = 1) => {
    if (broken) return;
    try { play(cue, gainScale); } catch { broken = true; } // 音频失败就静音，绝不抛进游戏循环
  }) as SoundPlayer;
  player.reset = () => {
    for (const src of active) src.stop();
    active.clear();
  };
  player.setVolume = v => {
    volume = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
    if (master && ctx) master.gain.setValueAtTime(volume, ctx.currentTime);
  };
  return player;
  function play(cue: SoundCue, gainScale: number): void {
    ctx ??= new make();
    if (ctx.state === 'suspended') void ctx.resume()?.catch?.(() => {});
    if (!master) {
      master = ctx.createGain();
      master.gain.setValueAtTime(volume, ctx.currentTime);
      master.connect(ctx.destination);
      repeated = ctx.createBiquadFilter();
      repeated.type = 'lowshelf';
      repeated.frequency.value = 250;
      repeated.gain.value = -6;
      repeated.connect(master);
    }
    if (!noise) {
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.8), ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime;
    for (const l of RECIPES[cue]) {
      const g = ctx.createGain();
      // 同类音只保留低频尾部，避免叠加第二个尖锐音头。
      if (gainScale < 1 && (l.kind === 'noise' || l.f0 > 500)) continue;
      g.gain.setValueAtTime(l.gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + l.dur);
      let src: AudioScheduledSourceNode;
      if (l.kind === 'noise') {
        const b = ctx.createBufferSource();
        b.buffer = noise;
        const f = ctx.createBiquadFilter();
        f.type = l.filter ?? 'lowpass';
        f.frequency.setValueAtTime(l.f0, t);
        f.frequency.exponentialRampToValueAtTime(l.f1, t + l.dur);
        if (l.fq) f.Q.value = l.fq;
        b.connect(f).connect(g);
        src = b;
      } else {
        const o = ctx.createOscillator();
        o.type = l.kind;
        o.frequency.setValueAtTime(l.f0, t);
        o.frequency.exponentialRampToValueAtTime(l.f1, t + l.dur);
        o.connect(g);
        src = o;
      }
      g.connect(gainScale < 1 ? repeated! : master);
      active.add(src);
      src.onended = () => { active.delete(src); src.disconnect(); g.disconnect(); };
      src.start(t);
      src.stop(t + l.dur + 0.02);
    }
  }
}
