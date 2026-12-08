import { describe, it, expect } from 'vitest';
import { IN, N, duel, duel6, run } from './helpers';
import { R06 } from '../src';
import { setMode } from '../src/fighter';
import { invulnerableTo } from '../src/combat';
import { wallOf } from '../src/fighter';

/** 把 P2 直接放进倒地状态（kind 软/硬），剩余 dur 帧 */
function down(w: ReturnType<typeof duel6>, kind: 'soft' | 'hard', dur: number) {
  const f = w.fighters[1];
  setMode(f, 'knockdown', dur);
  f.kd = kind;
}

describe('rules-0.6 倒地与起身', () => {
  it('0.5 不变：倒地结束直接回中立', () => {
    const w = duel();
    setMode(w.fighters[1], 'knockdown', 5); w.fighters[1].kd = 'soft';
    run(w, 5);
    expect(['stand', 'crouch']).toContain(w.fighters[1].mode);
  });
  it('原地起：倒地结束进入 rise，12 帧完全无敌，结束回中立并有 10 帧投保护', () => {
    const w = duel6();
    down(w, 'soft', 3);
    run(w, 3);
    const f = w.fighters[1];
    expect(f.mode).toBe('rise');
    expect(invulnerableTo(f, false, false)).toBe(true);
    expect(invulnerableTo(f, false, true)).toBe(true);
    run(w, R06.rise);
    expect(f.mode).toBe('stand');
    expect(f.throwProt).toBeGreaterThan(0);
  });
  it('软倒地按住后 + L（P2 朝左，后 = 屏幕 6）：后滚 1200，前 16 帧无敌，后 8 帧不无敌', () => {
    const w = duel6(1500);
    down(w, 'soft', 1);
    const x0 = w.fighters[1].x;
    run(w, 1, N, IN(6, 'L'));
    const f = w.fighters[1];
    expect(f.mode).toBe('roll');
    run(w, R06.roll.invuln - 1, N, IN(6));
    expect(invulnerableTo(f, false, false)).toBe(true);
    run(w, 1, N, N);
    expect(invulnerableTo(f, false, false)).toBe(false);
    expect(Math.abs(f.x - x0)).toBe(Math.min(R06.roll.back, wallOf(f) - x0));
    run(w, R06.roll.frames, N, N);
    expect(f.mode).toBe('stand');
    expect(f.throwProt).toBe(0);
  });
  it('硬倒地按方向 + L 也只能原地起', () => {
    const w = duel6();
    down(w, 'hard', 1);
    run(w, 1, N, IN(4, 'L'));
    expect(w.fighters[1].mode).toBe('rise');
  });
  it('前滚穿过对手：滚完双方不重叠，朝向修正', () => {
    const w = duel6(300); // P1 在 -300，P2 在 +300；P2 前滚 1000 到 -700，越过 P1
    down(w, 'soft', 1);
    run(w, 1, N, IN(4, 'L')); // P2 朝左，前 = 屏幕 4
    run(w, R06.roll.frames + 2, N, N);
    const [p1, p2] = w.fighters;
    expect(p2.x).toBeLessThan(p1.x);
    expect(Math.abs(p2.x - p1.x)).toBeGreaterThanOrEqual(500);
    expect(p2.facing).toBe(1);
  });
  it('前滚穿身后，结束当帧就能朝向对手出招', () => {
    const w = duel6(300);
    const [opponent, roller] = w.fighters;
    down(w, 'soft', 1);
    run(w, 1, N, IN(4, 'L'));
    run(w, R06.roll.frames - 1);
    run(w, 1, N, IN(5, 'L'));
    expect(roller.x).toBeLessThan(opponent.x);
    expect(roller.move).toBe('5L');
    expect(roller.facing).toBe(1);
  });
  it('倒地期间对手换到另一侧：朝向跟着对手，按住远离对手的方向仍是后滚', () => {
    const w = duel6();
    const [opp, f] = w.fighters;
    f.x = -500; opp.x = 500; // P2 原本朝左；对手跳到了它右边
    expect(f.facing).toBe(-1);
    down(w, 'soft', 3);
    run(w, 1, N, IN(4, 'L')); // 屏幕 4 = 远离对手；L 在倒地最后几帧按下，缓冲到起身
    run(w, 2, N, IN(4));
    expect(f.facing).toBe(1);
    expect(f.mode).toBe('roll');
    expect(f.rollDir).toBe(-1);
    run(w, R06.roll.invuln, N, N);
    expect(f.x).toBe(-500 - R06.roll.back);
  });
  it('0.5 不变：倒地期间不转身', () => {
    const w = duel();
    const [opp, f] = w.fighters;
    f.x = -500; opp.x = 500;
    setMode(f, 'knockdown', 5); f.kd = 'soft';
    run(w, 2);
    expect(f.facing).toBe(-1);
  });
  it('角落后滚滚不出墙', () => {
    const w = duel6();
    w.fighters[1].x = 4600;
    down(w, 'soft', 1);
    run(w, 1, N, IN(6, 'L'));
    run(w, R06.roll.frames, N, N);
    expect(w.fighters[1].x).toBe(wallOf(w.fighters[1]));
  });
  it('只按住方向不按 L：原地起（按住后照常是起身防御的习惯，不读成后滚）', () => {
    for (const dir of [4, 6]) {
      const w = duel6();
      down(w, 'soft', 3);
      run(w, 3, N, IN(dir));
      expect(w.fighters[1].mode, String(dir)).toBe('rise');
    }
  });
  it('L 在倒地中提前按下、超出输入缓冲就不算', () => {
    const w = duel6();
    down(w, 'soft', 10);
    run(w, 1, N, IN(6, 'L'));
    run(w, 9, N, IN(6));
    expect(w.fighters[1].mode).toBe('rise');
  });
  it('滚动吃掉 L：滚完不会冒出一次 5L', () => {
    const w = duel6(1500);
    const f = w.fighters[1];
    down(w, 'soft', 1);
    run(w, 1, N, IN(6, 'L'));
    expect(f.mode).toBe('roll');
    run(w, R06.roll.frames, N, N);
    expect(f.mode).toBe('stand');
    expect(f.move).toBeNull();
  });
  it('只按 L 不按方向：原地起', () => {
    const w = duel6();
    down(w, 'soft', 1);
    run(w, 1, N, IN(5, 'L'));
    expect(w.fighters[1].mode).toBe('rise');
  });
  it('倒地帧数：0.6 软倒地 30 帧', () => {
    const w = duel6(300);
    const f = w.fighters[1];
    // 用 5H 之类的软倒地招不一定存在；直接验证 land() 走版本帧数
    setMode(f, 'launched'); f.air = true; f.y = 1; f.vy = -10;
    run(w, 1);
    expect(f.mode).toBe('knockdown');
    expect(f.dur).toBe(R06.knockdown.soft);
  });
});
