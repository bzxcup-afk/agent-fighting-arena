import { describe, it, expect } from 'vitest';
import { NEUTRAL, RULES } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { HudTracker } from '../src/hud';
import { LocalMatch } from '../src/match';

const NAMES: [string, string] = ['甲', '乙'];
const N = [NEUTRAL, NEUTRAL] as const;
const newMatch = () => new LocalMatch(makeTestFighter('a'), makeTestFighter('b'));

describe('HudTracker', () => {
  it('开局显示满血、空槽、整秒计时和局数横幅', () => {
    const m = newMatch();
    m.tick(N);
    const h = m.hud.model(m.w, NAMES);
    expect(h.hp).toEqual([1, 1]);
    expect(h.meter).toEqual([0, 0]);
    expect(h.timer).toBe(RULES.roundFrames / 60);
    expect(h.banner).toBe('第 1 局');
  });
  it('开局 60 帧后局数横幅消失', () => {
    const m = newMatch();
    for (let i = 0; i < 61; i++) m.tick(N);
    expect(m.hud.model(m.w, NAMES).banner).toBeNull();
  });
  it('血量按比例显示，不低于 0', () => {
    const m = newMatch();
    m.w.fighters[0].hp = 250;
    m.w.fighters[1].hp = -40;
    const h = m.hud.model(m.w, NAMES);
    expect(h.hp).toEqual([0.25, 0]);
  });
  it('KO 后显示 K.O.，并记一局胜场', () => {
    const m = newMatch();
    m.w.fighters[1].hp = 0;
    m.tick(N);
    const h = m.hud.model(m.w, NAMES);
    expect(h.banner).toBe('K.O.');
    expect(h.wins).toEqual([1, 0]);
  });
  it('连段数 ≥ 2 时显示在攻击方，60 帧后消失', () => {
    const m = newMatch();
    const t = new HudTracker();
    m.w.events = [{ type: 'hit', attacker: 1, slot: '5L', damage: 30, counter: false, combo: 3 }];
    t.observe(m.w);
    expect(t.model(m.w, NAMES).combo).toEqual([0, 3]);
    m.w.frame += 61;
    expect(t.model(m.w, NAMES).combo).toEqual([0, 0]);
  });
  it('单发命中不显示连段', () => {
    const m = newMatch();
    const t = new HudTracker();
    m.w.events = [{ type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: false, combo: 1 }];
    t.observe(m.w);
    expect(t.model(m.w, NAMES).combo).toEqual([0, 0]);
  });
});

describe('LocalMatch', () => {
  it('一路超时平局到最大局数后对局结束，横幅提示重开', () => {
    const m = newMatch();
    let guard = 0;
    while (!m.over && guard++ < RULES.maxRounds * (RULES.roundFrames + RULES.roundEndPause + 10)) m.tick(N);
    expect(m.over).toBe(true);
    expect(m.w.draws).toBe(RULES.maxRounds);
    expect(m.hud.model(m.w, NAMES).banner).toBe('平局 — 按 Enter 再来一局');
  });
  it('一方拿满胜场时横幅写出获胜者', () => {
    const m = newMatch();
    for (let r = 0; r < RULES.winsNeeded; r++) {
      m.w.fighters[1].hp = 0;
      m.tick(N);
      while (m.w.phase === 'roundEnd') m.tick(N);
    }
    expect(m.over).toBe(true);
    expect(m.hud.model(m.w, NAMES).banner).toBe('甲 获胜 — 按 Enter 再来一局');
  });
  it('restart 回到第 1 局，胜场和横幅状态清零', () => {
    const m = newMatch();
    m.w.fighters[1].hp = 0;
    m.tick(N);
    m.restart();
    expect(m.w.round).toBe(1);
    expect(m.w.wins).toEqual([0, 0]);
    expect(m.w.phase).toBe('fight');
    m.tick(N);
    expect(m.hud.model(m.w, NAMES).banner).toBe('第 1 局');
  });
});
