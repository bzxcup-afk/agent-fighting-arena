import { describe, expect, it } from 'vitest';
import { hashWorld } from '../src/hash';
import { BTN } from '../src/input';
import { R06 } from '../src/rules06';
import { RULES } from '../src/rules';
import type { World } from '../src/types';
import { duel, duel6, IN, N, run, until } from './helpers';

/** 起跳帧计为第一个空中帧，落地帧单独计。 */
function jump(w: World, first: number, rest: number, hop = false) {
  run(w, 1, hop ? IN(first, 'L') : IN(first));
  run(w, RULES.prejump, IN(rest));
  const f = w.fighters[0];
  let air = 0;
  let peak = 0;
  while (f.air && air <= 60) {
    air++;
    peak = Math.max(peak, f.y);
    run(w, 1);
  }
  return { air, peak };
}

describe('rules-0.6 中跳', () => {
  it('同帧上 + L 选择中跳并消费 L，之后松开或重新按上都不改变', () => {
    const w = duel6();
    run(w, 1, IN(9, 'L'));
    expect(w.fighters[0]).toMatchObject({ mode: 'prejump', hop: true });
    expect(w.fighters[0].inp.used.L).toBe(w.fighters[0].inp.press.L);
    run(w, 1, IN(6));
    run(w, RULES.prejump - 1, IN(9));
    expect(w.fighters[0]).toMatchObject({
      mode: 'air', hop: true, y: R06.hop.vy, vy: R06.hop.vy - RULES.gravity, vx: RULES.jumpVx,
    });
  });

  it('只按上再松开，或在前摇中才按 L，仍是大跳', () => {
    expect(jump(duel6(), 9, 5)).toEqual({ air: 40, peak: 1470 });
    const w = duel6();
    run(w, 1, IN(9));
    run(w, RULES.prejump, IN(9, 'L'));
    expect(w.fighters[0]).toMatchObject({ mode: 'air', hop: false, y: RULES.jumpVy });
  });

  it('起跳输入不消费更早的 L 缓冲，0.5 同帧上 + L 也仍是站轻', () => {
    const w = duel6();
    Object.assign(w.fighters[0], { mode: 'landing', dur: 2 });
    run(w, 1, IN(5, 'L'));
    run(w, 1, IN(9));
    expect(w.fighters[0]).toMatchObject({ mode: 'attack', move: '5L', hop: false });
    const old = duel();
    run(old, 1, IN(9, 'L'));
    expect(old.fighters[0]).toMatchObject({ mode: 'attack', move: '5L', hop: false });
  });

  it('着地硬直里提前按上 + L 并一直按着上，能行动时缓冲成中跳', () => {
    const w = duel6();
    Object.assign(w.fighters[0], { mode: 'landing', dur: 2 });
    run(w, 1, IN(9, 'L'));
    run(w, 1, IN(9));
    expect(w.fighters[0]).toMatchObject({ mode: 'prejump', hop: true });
  });

  it('按 L 时按着上、能行动时已松开上，仍按缓冲出站轻', () => {
    const w = duel6();
    Object.assign(w.fighters[0], { mode: 'landing', dur: 2 });
    run(w, 1, IN(9, 'L'));
    run(w, 1, IN(5));
    expect(w.fighters[0]).toMatchObject({ mode: 'attack', move: '5L', hop: false });
  });

  it('同时按着其他键也能中跳', () => {
    const w = duel6();
    Object.assign(w.fighters[0].inp, { prevButtons: BTN.H });
    run(w, 1, IN(9, 'L', 'H'));
    expect(w.fighters[0]).toMatchObject({ mode: 'prejump', hop: true });
  });

  it.each([
    [7, 9, -RULES.jumpVx],
    [8, 9, 0],
    [9, 7, RULES.jumpVx],
  ])('起跳输入 %i 决定方向，前摇改按 %i 后水平速度仍是 %i', (first, last, vx) => {
    const w = duel6();
    run(w, 1, IN(first, 'L'));
    run(w, 1, IN(5));
    run(w, RULES.prejump - 1, IN(last));
    expect(w.fighters[0]).toMatchObject({ mode: 'air', hop: true, vx });
  });

  it('中跳 28 个离地帧、最高 735，按住不放是大跳 40 个离地帧、最高 1470', () => {
    const w = duel6();
    expect(jump(w, 9, 6, true)).toEqual({ air: 28, peak: 735 });
    expect(w.fighters[0]).toMatchObject({ mode: 'landing', hop: false, y: 0 });
    expect(jump(duel6(), 9, 9)).toEqual({ air: 40, peak: 1470 });
  });

  it('前摇被打断时立即清掉中跳标记，恢复后可以大跳', () => {
    const w = duel6(600);
    const [f, o] = w.fighters;
    const h = o.def.moves['5H']!;
    run(w, 1, N, IN(5, 'H'));
    run(w, h.startup - 3);
    run(w, 1, IN(9, 'L'));
    run(w, 1, IN(6));
    expect(f).toMatchObject({ mode: 'prejump', hop: true, y: 0 });
    run(w, 1, IN(9));
    expect(w.events).toContainEqual(expect.objectContaining({ type: 'hit', attacker: 1, slot: '5H' }));
    expect(f).toMatchObject({ mode: 'hitstun', hop: false, y: 0 });
    until(w, () => f.mode === 'stand');
    expect(jump(w, 9, 9)).toMatchObject({ air: 40, peak: 1470 });
  });

  it('与大跳相同，空中攻击不改变中跳速度与落地时机', () => {
    const w = duel6();
    run(w, 1, IN(9, 'L'));
    run(w, RULES.prejump, IN(6));
    run(w, 1, IN(5, 'H'));
    expect(w.fighters[0]).toMatchObject({ mode: 'attack', move: 'j.H', hop: true });
    run(w, 27);
    expect(w.fighters[0]).toMatchObject({ mode: 'landing', hop: false, y: 0 });
  });

  it('rules-0.5 前摇里松开仍是大跳，hop 始终为 false', () => {
    const w = duel();
    run(w, 1, IN(9));
    run(w, RULES.prejump, IN(6));
    expect(w.fighters[0]).toMatchObject({ mode: 'air', hop: false, y: RULES.jumpVy });
  });

  it('hop 只在为 true 时改变哈希', () => {
    const w = duel6();
    const base = hashWorld(w);
    w.fighters[0].hop = true;
    expect(hashWorld(w)).not.toBe(base);
    w.fighters[0].hop = false;
    expect(hashWorld(w)).toBe(base);
  });
});
