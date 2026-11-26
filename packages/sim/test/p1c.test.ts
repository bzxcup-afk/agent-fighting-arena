import { describe, it, expect } from 'vitest';
import { IN, N, duel, hitEvent, run, until } from './helpers';
import { startMove } from '../src/fighter';
import { hashWorld } from '../src/hash';
import { step } from '../src/step';
import { cloneWorld } from '../src/world';
import type { FrameInput } from '../src/input';

describe('命中细节 detail', () => {
  it('近身命中：招式帧、第几个圆、碰到受击框', () => {
    const w = duel(350);
    until(w, hitEvent, IN(5, 'L'));
    const m = w.fighters[0].def.moves['5L']!;
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ detail: { mf: m.startup + 1, circle: 0, via: 'box', projectile: false } });
  });
  it('被防也带细节', () => {
    const w = duel(350);
    const m = w.fighters[0].def.moves['5L']!;
    run(w, 1, IN(5, 'L'));
    run(w, m.startup - 1);
    run(w, 1, N, IN(6)); // 只在生效那一帧按后（P2 朝左，屏幕 6 = 后）：提前按住会走出射程
    expect(w.events.find(e => e.type === 'block')).toMatchObject({ detail: { mf: m.startup + 1, circle: 0, via: 'box' } });
  });
  it('打到对方伸出来的手（受击延伸）', () => {
    const w = duel(750);
    const [a, b] = w.fighters;
    startMove(b, '5H');
    b.mf = b.def.moves['5H']!.startup - 1;
    startMove(a, '5L');
    a.mf = a.def.moves['5L']!.startup;
    run(w, 1);
    expect(w.events.find(e => e.type === 'hit' && e.attacker === 0)).toMatchObject({ detail: { via: 'ext' } });
  });
  it('飞行道具命中：projectile 为真，circle 为 −1', () => {
    const w = duel(3000);
    w.projectiles.push({ owner: 1, slot: '5SP', x: w.fighters[0].x + 300, y: 1200, vx: -60, r: 150, life: 50, hits: 1, cooldown: 0 });
    run(w, 1);
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ detail: { projectile: true, circle: -1 } });
  });
});

describe('cloneWorld', () => {
  const noise = (k: number): [FrameInput, FrameInput] => [{ dir: 1 + (k * 7) % 9, buttons: k % 11 === 0 ? 1 : 0 }, { dir: 1 + (k * 5) % 9, buttons: k % 13 === 0 ? 2 : 0 }];
  it('拷贝和原件推进相同的输入，哈希一致', () => {
    const w = duel();
    for (let k = 0; k < 200; k++) step(w, noise(k));
    const c = cloneWorld(w);
    expect(hashWorld(c)).toBe(hashWorld(w));
    for (let k = 200; k < 600; k++) { step(w, noise(k)); step(c, noise(k)); }
    expect(hashWorld(c)).toBe(hashWorld(w));
  });
  it('修改拷贝不影响原件，角色定义共享引用', () => {
    const w = duel();
    const c = cloneWorld(w);
    c.fighters[0].x = 99;
    c.fighters[0].inp.press.L = 123;
    c.projectiles.push({ owner: 0, slot: '5SP', x: 0, y: 0, vx: 1, r: 1, life: 1, hits: 1, cooldown: 0 });
    expect(w.fighters[0].x).toBe(-1500);
    expect(w.fighters[0].inp.press.L).not.toBe(123);
    expect(w.projectiles).toHaveLength(0);
    expect(c.fighters[0].def).toBe(w.fighters[0].def);
  });
});
