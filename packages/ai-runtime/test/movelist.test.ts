import { describe, it, expect } from 'vitest';
import { RULES } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { fighterInfo, gameInfo, moveInfo, SLOT_INPUT } from '../src/movelist';

const F = makeTestFighter('a');

describe('moveInfo', () => {
  it('打击技：帧数、射程、帧数优势、输入', () => {
    const m = F.moves['5H']!;
    const i = moveInfo(m);
    expect(i).toMatchObject({ slot: '5H', block: 'strike', startup: m.startup, active: m.active, recovery: m.recovery, damage: 100, guard: 'mid', reach: m.lEff, travel: 0, rise: 0, projectile: null, meterCost: 0 });
    expect(i.total).toBe(m.startup + m.active + m.recovery);
    expect(i.onBlock).toBe(m.blockstun - m.active - m.recovery);
    expect(i.onHit).toBe(m.hitstun - m.active - m.recovery);
    expect(i.input).toEqual({ dir: 5, buttons: ['H'] });
    const c = m.hit[0]![0]!;
    expect(i.reachY).toEqual([c.y - c.r, c.y + c.r]);
  });
  it('飞行道具：参数与生成高度', () => {
    const i = moveInfo(F.moves['5SP']!);
    expect(i.projectile).toEqual({ speed: 60, radius: 150, lifetime: 90, y: 1200, frame: F.moves['5SP']!.spawn!.frame, evade: null });
    expect(i.reachY).toEqual([1200 - 150, 1200 + 150]);
    expect(i.zone).toEqual([]);
  });
  it('突进和超必杀', () => {
    expect(moveInfo(F.moves['6SP']!).travel).toBe(1500);
    const s = moveInfo(F.moves.super!);
    expect(s.meterCost).toBe(RULES.meter.max);
    expect(s.invuln).toEqual({ kind: 'all', frames: 10 });
    expect(s.input).toEqual({ dir: 5, buttons: ['SP', 'H'] });
  });
  it('对空技给出上升高度和 2SP 输入', () => {
    const i = moveInfo(F.moves['2SP']!);
    expect(i.rise).toBe(800);
    expect(i.input).toEqual(SLOT_INPUT['2SP']);
  });
});

describe('gameInfo', () => {
  it('包含双方招式表、侧别、延迟和规则拷贝', () => {
    const g = gameInfo(F, makeTestFighter('b'), 1, 10);
    expect(g.side).toBe(1);
    expect(g.delay).toBe(10);
    expect(Object.keys(g.self.moves)).toEqual(Object.keys(fighterInfo(F).moves));
    expect(g.opponent.id).toBe('b');
    expect((g.rules as typeof RULES).throw.range).toBe(RULES.throw.range);
    expect(() => JSON.stringify(g)).not.toThrow();
  });
});

import { EXTRA_MOVES } from '@arena/spec/testing';
import { fighterObs } from '../src/observe';
import { createWorld } from '@arena/sim';

describe('P1 积木的招式表与观测', () => {
  const G = makeTestFighter('g', { '5SP': EXTRA_MOVES.counter, '6SP': EXTRA_MOVES.teleportBehind, '2SP': EXTRA_MOVES.cgrab, super: EXTRA_MOVES.buff });
  it('当身窗口、投技距离、瞬移与增益参数', () => {
    expect(moveInfo(G.moves['5SP']!)).toMatchObject({ block: 'counter', counterWindow: [2, 10], grabRange: 0, teleport: null, buff: null });
    expect(moveInfo(G.moves['2SP']!)).toMatchObject({ block: 'command_grab', grabRange: 900, reach: 900 });
    expect(moveInfo(G.moves['6SP']!).teleport).toEqual({ anchor: 'opponent', offset: 900 });
    expect(moveInfo(G.moves.super!).buff).toEqual({ kind: 'damage', pct: 120, duration: 120 });
  });
  it('观测里能看到自己的增益', () => {
    const w = createWorld(G, G);
    w.fighters[0].buff = { kind: 'damage', pct: 120, left: 50 };
    expect(fighterObs(w.fighters[0]).buff).toEqual({ kind: 'damage', pct: 120, left: 50 });
    expect(fighterObs(w.fighters[1]).buff).toBeNull();
  });
});
