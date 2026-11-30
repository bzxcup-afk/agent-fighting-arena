import { describe, it, expect } from 'vitest';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { IN, N, duel, hitEvent, run, until } from './helpers';
import { hashWorld } from '../src/hash';
import { wallOf } from '../src/fighter';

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
    expect(v.fighters[0].x).toBe(-wallOf(v.fighters[0]));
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

import { startMove } from '../src/fighter';

describe('当身 counter', () => {
  const setup = () => duel(350, withMoves('p1', { '5SP': EXTRA_MOVES.counter }));
  it('窗口内被近身打击碰到：这一击作废，当身方随后打出反击', () => {
    const w = setup();
    // P1 出当身（窗口 2..10），P2 同帧出 5L（第 9 帧生效）
    run(w, 1, IN(5, 'SP'), IN(5, 'L'));
    let caught = false;
    for (let k = 0; k < 20 && !caught; k++) {
      run(w, 1);
      if (w.events.some(e => e.type === 'counter_catch')) caught = true;
      expect(w.events.some(e => e.type === 'hit' && e.attacker === 1)).toBe(false);
    }
    expect(caught).toBe(true);
    expect(w.events.find(e => e.type === 'counter_catch')).toMatchObject({ side: 0, slot: '5SP' });
    expect(w.hitstop).toBeGreaterThan(0);
    until(w, x => x.events.some(e => e.type === 'hit'));
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ attacker: 0, slot: '5SP' });
  });
  it('窗口落空：反击段不出判定，整招结束回到中立', () => {
    const w = setup();
    const m = w.fighters[0].def.moves['5SP']!;
    run(w, 1, IN(5, 'SP'));
    for (let k = 0; k < m.startup + m.active + m.recovery; k++) {
      run(w, 1);
      expect(hitEvent(w)).toBe(false);
    }
    expect(w.fighters[0].mode).toBe('stand');
  });
  it('被当住的一方不能借"已接触"取消成必杀', () => {
    const w = setup();
    run(w, 1, IN(5, 'SP'), IN(5, 'L'));
    until(w, x => x.events.some(e => e.type === 'counter_catch'));
    const p2 = w.fighters[1];
    expect(p2.parried).toBe(true);
    // 让 P1 退出当身、跳过冻结，只观察 P2 这一帧的 act：没有修复时，P2 会在这一帧取消成 6SP
    Object.assign(w.fighters[0], { mode: 'stand', move: null, mf: 0, caught: false });
    w.hitstop = 0;
    run(w, 1, N, IN(4, 'SP')); // P2 朝左：屏幕 4 = 相对 6
    expect(p2.move).toBe('5L');
  });
  it('当身不接飞行道具', () => {
    const w = setup();
    const f = w.fighters[0];
    startMove(f, '5SP');
    f.mf = 3;
    w.projectiles.push({ owner: 1, slot: '5SP', x: f.x + 300, y: 1200, vx: -60, r: 150, life: 50, hits: 1, cooldown: 0 });
    run(w, 1);
    expect(w.events.some(e => e.type === 'counter_catch')).toBe(false);
    expect(w.events.some(e => e.type === 'hit' && e.attacker === 1)).toBe(true);
  });
  it('投技克当身', () => {
    const w = setup();
    run(w, 1, IN(5, 'SP'), IN(5, 'G'));
    until(w, x => x.fighters[0].mode === 'thrown');
  });
});

describe('指令投 command_grab', () => {
  const cg = (startX = 350) => duel(startX, withMoves('p1', { '2SP': EXTRA_MOVES.cgrab }));
  it('起手发出危险信号；生效段内抓到站立的对手：造成伤害、硬倒地、不能拆', () => {
    const w = cg();
    run(w, 1, IN(2, 'SP'));
    expect(w.events).toContainEqual({ type: 'danger', side: 0, slot: '2SP' });
    until(w, hitEvent); // 指令投不经过防御判定，也没有拆投窗口
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ attacker: 0, slot: '2SP', damage: 150 });
    expect(w.fighters[1].mode).toBe('knockdown');
    expect(w.fighters[1].kd).toBe('hard');
    expect(w.events.some(e => e.type === 'throw_tech')).toBe(false);
  });
  it('距离不够时落空，没有伤害', () => {
    const w = cg(1500);
    const m = w.fighters[0].def.moves['2SP']!;
    run(w, 1, IN(2, 'SP'));
    for (let k = 0; k < m.startup + m.active + m.recovery; k++) {
      run(w, 1);
      expect(hitEvent(w)).toBe(false);
    }
  });
  it('抓不到空中的对手', () => {
    const w = cg();
    const [f, o] = w.fighters;
    startMove(f, '2SP');
    f.mf = f.def.moves['2SP']!.startup;
    Object.assign(o, { mode: 'air', air: true, y: 500, vy: 0 });
    run(w, 1);
    expect(hitEvent(w)).toBe(false);
  });
  it('前摇中被打中就作废', () => {
    const w = cg();
    run(w, 1, IN(2, 'SP'), IN(5, 'L'));
    until(w, hitEvent);
    expect(w.events.find(e => e.type === 'hit')).toMatchObject({ attacker: 1 });
    run(w, 40);
    expect(w.fighters[1].mode).not.toBe('knockdown');
  });
  it('双方同帧都成立投：按拆投处理，双方弹开', () => {
    const w = duel(350, withMoves('p1', { '2SP': EXTRA_MOVES.cgrab }), withMoves('p2', { '2SP': EXTRA_MOVES.cgrab }));
    run(w, 1, IN(2, 'SP'), IN(2, 'SP'));
    until(w, x => x.events.some(e => e.type === 'throw_tech'));
  });
});
