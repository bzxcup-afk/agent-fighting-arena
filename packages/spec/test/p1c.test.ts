import { describe, it, expect } from 'vitest';
import { BAL_0 } from '../src/balance';
import { validateFighter } from '../src/validate';
import { makeTestPack } from '../src/testing';

describe('帧表 parts', () => {
  it('测试角色带全 0 的 parts，并通过校验', () => {
    const { moves, frames } = makeTestPack();
    expect(frames.moves['5L']!.parts).toEqual(frames.moves['5L']!.hit.map(cs => cs.map(() => 0)));
    expect(validateFighter(moves, frames, BAL_0).errors).toEqual([]);
  });
  it('没有 parts 的旧帧表照样通过', () => {
    const { moves, frames } = makeTestPack();
    for (const b of Object.values(frames.moves)) delete b!.parts;
    expect(validateFighter(moves, frames, BAL_0).ok).toBe(true);
  });
  it('形状不一致或部位下标越界时报错', () => {
    const { moves, frames } = makeTestPack();
    frames.moves['5L']!.parts = [[0]];
    expect(validateFighter(moves, frames).errors).toContainEqual(expect.objectContaining({ path: 'frames.json#moves.5L.parts' }));
    const q = makeTestPack();
    q.frames.moves['5H']!.parts = q.frames.moves['5H']!.hit.map(cs => cs.map(() => 3));
    expect(validateFighter(q.moves, q.frames).errors).toContainEqual(expect.objectContaining({ path: 'frames.json#moves.5H.parts' }));
  });
});

import { validateFx } from '../src/fx';

const em = { bone: 'hand_R_tip', on: 'active', colors: ['#ffffff', '#ff8800'], count: 60, lifetime: 20, speed: 1500, size: 60, shape: 'sphere' };

describe('fx.json', () => {
  const { moves } = makeTestPack();
  it('合法特效通过', () => {
    const r = validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [em], trail: { bone: 'hand_R_tip', color: '#88ccff', width: 80, length: 10 } } } }, moves);
    expect(r.errors).toEqual([]);
    expect(r.fx!.moves['5L']!.emitters).toHaveLength(1);
  });
  it('每招最多 3 个发射器，粒子数 ≤ 200', () => {
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [em, em, em, em] } } }, moves).ok).toBe(false);
    const r = validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...em, count: 201 }] } } }, moves);
    expect(r.errors[0]!.path).toBe('fx.json#moves.5L.emitters.0.count');
  });
  it('槽位必须是角色真的有的招式', () => {
    const { moves: few } = makeTestPack({ '6SP': null });
    expect(validateFx({ specVersion: '0.3', moves: { '6SP': { emitters: [em] } } }, few).errors).toContainEqual(expect.objectContaining({ path: 'fx.json#moves.6SP' }));
  });
  it('给出骨骼表时检查骨骼名', () => {
    const bones = new Set(['hand_R', 'hand_R_tip']);
    const r = validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...em, bone: 'tail' }], trail: { bone: 'claw', color: '#ffffff', width: 50, length: 5 } } } }, moves, bones);
    expect(r.errors.map(e => e.path)).toEqual(['fx.json#moves.5L.emitters.0.bone', 'fx.json#moves.5L.trail.bone']);
  });
  it('拖尾 to / lead 可选；to 也要是骨骼；lead 只能 0–2', () => {
    const bones = new Set(['hand_R', 'hand_R_tip', 'foreArm_R']);
    const ok = validateFx({ specVersion: '0.3', moves: { '5L': { trail: { bone: 'hand_R_tip', to: 'foreArm_R', lead: 2, color: '#88ccff', width: 80, length: 10 } } } }, moves, bones);
    expect(ok.ok).toBe(true);
    const bad = validateFx({ specVersion: '0.3', moves: { '5L': { trail: { bone: 'hand_R_tip', to: 'claw', color: '#88ccff', width: 80, length: 10 } } } }, moves, bones);
    expect(bad.errors.map(e => e.path)).toEqual(['fx.json#moves.5L.trail.to']);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { trail: { bone: 'hand_R_tip', lead: 3, color: '#88ccff', width: 80, length: 10 } } } }, moves).ok).toBe(false);
  });
  it('颜色必须是 #rrggbb，2–3 个', () => {
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...em, colors: ['red', '#ffffff'] }] } } }, moves).ok).toBe(false);
    expect(validateFx({ specVersion: '0.3', moves: { '5L': { emitters: [{ ...em, colors: ['#ffffff'] }] } } }, moves).ok).toBe(false);
  });
});
