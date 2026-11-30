import { describe, it, expect } from 'vitest';
import { DUMMY_MOVES, makeTestFighter } from '@arena/spec/testing';
import type { MoveDef } from '@arena/spec';
import { IN, N, duel, run, until, hitEvent } from './helpers';
import { separate } from '../src/motion';
import { wallOf } from '../src/fighter';
import { setMode } from '../src/fighter';
import { runMatch, playReplay, type InputSource } from '../src/index';

describe('终审修复', () => {
  it('推挤：两人重叠在墙边时都留在场内，且不重叠', () => {
    const w = duel();
    const wall = wallOf(w.fighters[0]);
    w.fighters[0].x = wall + 550;
    w.fighters[0].facing = 1;
    w.fighters[1].x = wall;
    separate(w);
    const [a, b] = w.fighters;
    expect(Math.abs(a.x)).toBeLessThanOrEqual(wall);
    expect(Math.abs(b.x)).toBeLessThanOrEqual(wall);
    expect(Math.abs(b.x - a.x)).toBe(500);
  });
  it('对空技上升中不能取消，结束后回到地面', () => {
    const aa = { def: { ...DUMMY_MOVES['2SP'].def, cancel: ['super'] } as MoveDef, geo: DUMMY_MOVES['2SP'].geo };
    const w = duel(400, makeTestFighter('p1', { '2SP': aa }));
    w.fighters[0].meter = 1000;
    until(w, hitEvent, IN(2, 'SP'));
    run(w, 1, N);
    run(w, 8, IN(5, 'SP', 'H'));
    expect(w.fighters[0].move).toBe('2SP');
    until(w, ww => ww.fighters[0].mode === 'stand' || ww.fighters[0].mode === 'crouch');
    expect(w.fighters[0].y).toBe(0);
  });
  it('非法输入（小数方向、越界方向）在录制和回放中解释一致', () => {
    let k = 0;
    const src: InputSource = () => { k++; const d = k % 3 === 0 ? 6.5 : k % 3 === 1 ? 22 : 6; return [{ dir: d, buttons: k % 7 === 0 ? 1.5 : 0 }, { dir: 4, buttons: 0 }]; };
    const a = runMatch(makeTestFighter('p1'), makeTestFighter('p2'), src, { maxFrames: 600 });
    const r = playReplay(makeTestFighter('p1'), makeTestFighter('p2'), a.replay);
    expect(r.checkpoints).toEqual(a.replay.checkpoints);
  });
  it('投技窗口内投方被打中：投技作废，被投方不受伤', () => {
    const w = duel(400);
    run(w, 1, IN(5, 'G'));
    until(w, ww => ww.fighters[1].mode === 'thrown');
    setMode(w.fighters[0], 'hitstun', 20);
    run(w, 10, N, N);
    expect(w.fighters[1].hp).toBe(1000);
    expect(w.fighters[1].mode).not.toBe('thrown');
    expect(w.fighters[0].mode).toBe('hitstun');
  });
});
