import { moveOf, type World } from '@arena/sim';
import { impactTier, superStartOf } from './presentation';

export type SoundCue = 'whoosh' | 'hit_light' | 'hit_heavy' | 'hit_counter' | 'hit_super' | 'block' | 'throw' | 'tech' | 'super' | 'ko';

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
    if (m && w.hitstop === 0 && f.mf === m.startup + 1 && m.block !== 'projectile' && m.block !== 'teleport') out.push('whoosh');
  }
  return out;
}

/** 每步最多同时出几个声音（快放回放时不至于糊成一片） */
export const MAX_PER_STEP = 3;

export class SoundFx {
  muted = false;
  constructor(private readonly play: (cue: SoundCue) => void) {}
  /** 每次 step 后调用；拖进度（只 reset、不 step）不会出声 */
  onStep(w: World): void {
    if (this.muted) return;
    for (const c of soundCues(w).slice(0, MAX_PER_STEP)) this.play(c);
  }
}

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
  ko: [{ kind: 'sine', f0: 300, f1: 55, dur: 0.75, gain: 0.4 }, { kind: 'noise', f0: 700, f1: 200, dur: 0.5, gain: 0.32, filter: 'lowpass' }],
};

/** Web Audio 实时合成；环境里没有 AudioContext 时返回空操作。第一次出声时才创建上下文（浏览器要求有过用户操作） */
export function webAudioPlayer(): (cue: SoundCue) => void {
  const Ctx = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Ctx) return () => {};
  const make = Ctx;
  let ctx: AudioContext | null = null;
  let noise: AudioBuffer | null = null;
  let broken = false;
  return cue => {
    if (broken) return;
    try { play(cue); } catch { broken = true; } // 音频失败就静音，绝不抛进游戏循环
  };
  function play(cue: SoundCue): void {
    ctx ??= new make();
    if (ctx.state === 'suspended') void ctx.resume()?.catch?.(() => {});
    if (!noise) {
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.8), ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime;
    for (const l of RECIPES[cue]) {
      const g = ctx.createGain();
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
      g.connect(ctx.destination);
      src.start(t);
      src.stop(t + l.dur + 0.02);
    }
  }
}
