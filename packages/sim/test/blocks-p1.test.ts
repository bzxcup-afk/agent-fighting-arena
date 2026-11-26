import { describe, it, expect } from 'vitest';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { IN, N, duel, hitEvent, run, until } from './helpers';
import { hashWorld } from '../src/hash';
import { wallLimit } from '../src/motion';

const withMoves = (id: string, o: Parameters<typeof makeTestFighter>[1]) => makeTestFighter(id, o);

describe('增益 buff', () => {
  it('第一个生效帧获得增益，按有效帧倒计时，到期消失', () => {
    const w = duel(3000, withMoves('p1', { '5SP': EXTRA_MOVES.buff }));
    const f = w.fighters[0];
    const m = f.def.moves['5SP']!;
    run(w, 1, IN(5, 'SP'));
    run(w, m.startup);
    expect(f.buff).toEqual({ kind: 'damage', pct: 120, left: 120 });
    run(w, 10);
    expect(f.buff!.left).toBe(110);
    run(w, 110);
    expect(f.buff).toBeNull();
  });
  it('已有增益时不能再出增益招式', () => {
    const w = duel(3000, withMoves('p1', { '5SP': EXTRA_MOVES.buff }));
    const f = w.fighters[0];
    f.buff = { kind: 'damage', pct: 110, left: 200 };
    run(w, 1, IN(5, 'SP'));
    expect(f.mode).not.toBe('attack');
  });
  it('攻击增益提高造成的伤害，防御增益降低受到的伤害', () => {
    const atk = duel(350);
    atk.fighters[0].buff = { kind: 'damage', pct: 120, left: 300 };
    until(atk, hitEvent, IN(5, 'L'));
    expect(atk.events.find(e => e.type === 'hit')).toMatchObject({ damage: 48 }); // 40 × 120%
    const def = duel(350);
    def.fighters[1].buff = { kind: 'defense', pct: 120, left: 300 };
    until(def, hitEvent, IN(5, 'L'));
    expect(def.events.find(e => e.type === 'hit')).toMatchObject({ damage: 33 }); // 40 ÷ 120%
  });
  it('新的一局开始时清空增益', () => {
    const w = duel();
    w.fighters[0].buff = { kind: 'damage', pct: 120, left: 300 };
    w.fighters[1].hp = 0;
    until(w, x => x.round === 2);
    expect(w.fighters[0].buff).toBeNull();
  });
  it('增益进入哈希；没有新状态时哈希与旧版本一致（金样快照不变）', () => {
    const a = duel();
    const b = duel();
    b.fighters[0].buff = { kind: 'damage', pct: 120, left: 300 };
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });
});

describe('瞬移 teleport', () => {
  it('对手锚点：第一个生效帧落到对手身后 offset 处，推挤解算不会拉回原侧', () => {
    const w = duel(1500, withMoves('p1', { '6SP': EXTRA_MOVES.teleportBehind }));
    const [f, o] = w.fighters;
    const m = f.def.moves['6SP']!;
    run(w, 1, IN(6, 'SP'));
    run(w, m.startup - 1);
    expect(f.x).toBe(-1500);
    run(w, 1);
    expect(f.x).toBe(1500 + 900);
    expect(f.x).toBeGreaterThan(o.x);
    run(w, m.active + m.recovery);
    expect(f.mode).toBe('stand');
    expect(f.facing).toBe(-1);
    expect(o.facing).toBe(1);
  });
  it('自身锚点：offset 为负数时向后瞬移，落点按墙边钳住', () => {
    const w = duel(1500, withMoves('p1', { '6SP': EXTRA_MOVES.teleportBack }));
    const f = w.fighters[0];
    const m = f.def.moves['6SP']!;
    run(w, 1, IN(6, 'SP'));
    run(w, m.startup);
    expect(f.x).toBe(-3000);
    const v = duel(1500, withMoves('p1', { '6SP': EXTRA_MOVES.teleportBack }));
    v.fighters[0].x = -4000;
    run(v, 1, IN(6, 'SP'));
    run(v, m.startup);
    expect(v.fighters[0].x).toBe(-wallLimit);
  });
  it('瞬移没有攻击判定', () => {
    const w = duel(350, withMoves('p1', { '6SP': EXTRA_MOVES.teleportBehind }));
    const m = w.fighters[0].def.moves['6SP']!;
    run(w, 1, IN(6, 'SP'));
    for (let k = 0; k < m.startup + m.active + m.recovery; k++) {
      run(w, 1);
      expect(hitEvent(w)).toBe(false);
    }
  });
});
