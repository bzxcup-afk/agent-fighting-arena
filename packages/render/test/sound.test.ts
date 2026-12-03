import { describe, it, expect } from 'vitest';
import { SoundFx, soundCues, webAudioPlayer, type SoundCue } from '../src/sound';
import { worldWithEvents, superStartWorld, activeStartWorld } from './helpers';

describe('soundCues', () => {
  it('命中按分档、防御、投、拆投、KO', () => {
    const w = worldWithEvents([
      { type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: false, combo: 1 },
      { type: 'hit', attacker: 0, slot: '5H', damage: 90, counter: false, combo: 1 },
      { type: 'hit', attacker: 1, slot: '5L', damage: 30, counter: true, combo: 1 },
      { type: 'block', attacker: 1, slot: '5L', chip: 0 },
      { type: 'hit', attacker: 0, slot: 'throw', damage: 100, counter: false, combo: 1 },
      { type: 'throw_tech' },
      { type: 'round_end', winner: 0, reason: 'ko' },
      { type: 'round_end', winner: 0, reason: 'time' },
    ]);
    expect(soundCues(w)).toEqual(['hit_light', 'hit_heavy', 'hit_counter', 'block', 'throw', 'tech', 'ko']);
  });
  it('大招第 1 帧出 super；打击技第一个生效帧出 whoosh，飞行道具不出', () => {
    expect(soundCues(superStartWorld())).toContain('super');
    expect(soundCues(activeStartWorld('5L'))).toContain('whoosh');
    expect(soundCues(activeStartWorld('5SP'))).not.toContain('whoosh');
  });
});

describe('webAudioPlayer 容错', () => {
  it('AudioContext 构造抛错时静默，不抛进游戏循环', () => {
    const g = globalThis as { AudioContext?: unknown };
    const old = g.AudioContext;
    g.AudioContext = class { constructor() { throw new Error('blocked'); } };
    try {
      const play = webAudioPlayer();
      expect(() => play('hit_heavy')).not.toThrow();
      expect(() => play('ko')).not.toThrow();
    } finally { g.AudioContext = old; }
  });
});

describe('SoundFx', () => {
  it('每步按事件出声，静音时不出，单步最多 3 个', () => {
    const heard: SoundCue[] = [];
    const s = new SoundFx(c => heard.push(c));
    const w = worldWithEvents(Array.from({ length: 6 }, () => ({ type: 'block', attacker: 0, slot: '5L', chip: 0 }) as const));
    s.onStep(w);
    expect(heard.length).toBe(3);
    s.muted = true;
    s.onStep(w);
    expect(heard.length).toBe(3);
  });
  it('没有 AudioContext 的环境（Node）webAudioPlayer 不抛错', () => {
    expect(() => webAudioPlayer()('hit_light')).not.toThrow();
  });
});
