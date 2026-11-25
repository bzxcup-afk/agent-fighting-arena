import { describe, it, expect } from 'vitest';
import { IN, duel, run, until, hitEvent } from './helpers';

describe('飞行道具', () => {
  it('在 spawn 帧生成，匀速前进，命中后消失', () => {
    const w = duel(1500);
    const m = w.fighters[0].def.moves['5SP']!;
    run(w, 1, IN(5, 'SP'));
    run(w, m.spawn!.frame - 2);
    expect(w.projectiles).toHaveLength(0);
    run(w, 1);
    expect(w.projectiles).toHaveLength(1);
    expect(w.projectiles[0]).toMatchObject({ owner: 0, x: -900, y: 1200, vx: 60 });
    run(w, 1);
    expect(w.projectiles[0]!.x).toBe(-840);
    until(w, hitEvent);
    expect(w.fighters[1].hp).toBe(940);
    expect(w.projectiles).toHaveLength(0);
  });
  it('自己的飞行道具还在场上时，不能再发动', () => {
    const w = duel(1500);
    run(w, 1, IN(5, 'SP'));
    until(w, ww => ww.fighters[0].mode === 'stand');
    expect(w.projectiles).toHaveLength(1);
    run(w, 1, IN(5, 'SP'));
    expect(w.fighters[0].mode).toBe('stand');
    expect(w.projectiles).toHaveLength(1);
  });
  it('双方的飞行道具相撞后一起消失', () => {
    const w = duel(1500);
    run(w, 1, IN(5, 'SP'), IN(5, 'SP'));
    run(w, 20);
    expect(w.projectiles).toHaveLength(2);
    run(w, 80);
    expect(w.projectiles).toHaveLength(0);
    expect(w.fighters[0].hp).toBe(1000);
    expect(w.fighters[1].hp).toBe(1000);
  });
  it('施放者在生成帧之前被打断，就不生成飞行道具', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'SP'), IN(5, 'L'));
    run(w, 40);
    expect(w.projectiles).toHaveLength(0);
    expect(w.fighters[0].hp).toBe(952);
  });
});
