import { describe, it, expect } from 'vitest';
import { IN, duel, run, until, hitEvent } from './helpers';

describe('回合', () => {
  it('KO：赢一局，暂停后开始下一局，血量和位置重置、能量保留', () => {
    const w = duel(400);
    w.fighters[1].hp = 30;
    until(w, hitEvent, IN(5, 'L'));
    expect(w.events).toContainEqual({ type: 'round_end', winner: 0, reason: 'ko' });
    expect(w.wins).toEqual([1, 0]);
    expect(w.phase).toBe('roundEnd');
    until(w, ww => ww.phase === 'fight');
    expect(w.round).toBe(2);
    expect(w.fighters.map(f => f.hp)).toEqual([1000, 1000]);
    expect(w.fighters.map(f => f.x)).toEqual([-400, 400]);
    expect(w.fighters[0].meter).toBe(40);
  });
  it('时间到：血多的一方赢', () => {
    const w = duel();
    w.timer = 3;
    w.fighters[1].hp = 900;
    run(w, 3);
    expect(w.events).toContainEqual({ type: 'round_end', winner: 0, reason: 'time' });
  });
  it('同帧双 KO 判平局', () => {
    const w = duel(400);
    w.fighters[0].hp = 40;
    w.fighters[1].hp = 40;
    until(w, ww => ww.events.some(e => e.type === 'round_end'), IN(5, 'L'), IN(5, 'L'));
    expect(w.draws).toBe(1);
    expect(w.wins).toEqual([0, 0]);
  });
  it('先赢两局者获胜，比赛结束后不再推进', () => {
    const w = duel(400);
    w.wins = [1, 0];
    w.fighters[1].hp = 30;
    until(w, hitEvent, IN(5, 'L'));
    expect(w.phase).toBe('matchEnd');
    expect(w.result).toEqual({ winner: 0 });
    const x = w.fighters[0].x;
    run(w, 30, IN(6));
    expect(w.fighters[0].x).toBe(x);
  });
  it('打满 5 局仍平分时，比赛判平', () => {
    const w = duel(400);
    w.round = 5;
    w.wins = [1, 1];
    w.fighters[0].hp = 40;
    w.fighters[1].hp = 40;
    until(w, ww => ww.phase === 'matchEnd', IN(5, 'L'), IN(5, 'L'));
    expect(w.result).toEqual({ winner: null });
  });
});
