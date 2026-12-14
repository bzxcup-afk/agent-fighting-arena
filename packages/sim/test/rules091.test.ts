import { describe, expect, it } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { IN, N, blockEvent, hitEvent, run, until } from './helpers';
import { createWorld } from '../src/world';
import { hashWorld } from '../src/hash';
import { setMode } from '../src/fighter';
import { COMPATIBLE_RULES } from '../src/replay';
import { tuningOf } from '../src/tuning';
import { isV9, isV91, LATEST_RULES, R06, R09, R091, rulesOf, RULE_IDS, startXsOf } from '../src/rules06';
import type { RulesId } from '../src/rules06';
import type { World } from '../src/types';

const duelR = (rules: RulesId, startX = 1500): World => createWorld(makeTestFighter('p1'), makeTestFighter('p2'), { startX, rules });

/** 让 P2 软倒地 1 帧后原地起身，跑到起身最后一帧之前；last 是起身最后一帧 P2 的输入 */
function riseWith(w: World, last = N): void {
  const f = w.fighters[1];
  setMode(f, 'knockdown', 1);
  f.kd = 'soft';
  run(w, 1);
  expect(f.mode).toBe('rise');
  run(w, R06.rise - 1);
  expect(f.mode).toBe('rise');
  run(w, 1, N, last);
}

describe('rules-0.9.1 版本', () => {
  it('是最新规则，保留 0.9 的全部改动', () => {
    expect(LATEST_RULES).toBe('rules-0.9.1');
    expect(RULE_IDS).toContain('rules-0.9.1');
    expect(COMPATIBLE_RULES).toContain('rules-0.9.1');
    expect(rulesOf('rules-0.9.1')).toBe('rules-0.9.1');
    expect(isV9({ rules: 'rules-0.9.1' })).toBe(true);
    expect(isV91({ rules: 'rules-0.9.1' })).toBe(true);
    expect(isV91({ rules: 'rules-0.9' })).toBe(false);
    expect(tuningOf('rules-0.9.1')).toEqual(R09);
    expect(startXsOf('rules-0.9.1')).toEqual([1500, 2000]);
  });
  it('0.9 与 0.9.1 的同一局面哈希不同', () => {
    expect(hashWorld(duelR('rules-0.9'))).not.toBe(hashWorld(duelR('rules-0.9.1')));
  });
});

describe('rules-0.9.1 起身保护', () => {
  it('起身期间按的 H：0.9 起身当帧就出招，0.9.1 作废并进入保护', () => {
    const old = duelR('rules-0.9');
    riseWith(old, IN(5, 'H'));
    expect(old.fighters[1].mode).toBe('attack');

    const w = duelR('rules-0.9.1');
    riseWith(w, IN(5, 'H'));
    const f = w.fighters[1];
    expect(f.mode).toBe('stand');
    expect(f.wakeLeft).toBe(R091.wakeGuard);
  });
  it('保护期内 L / H / G 不生效，期满后恢复', () => {
    const w = duelR('rules-0.9.1');
    riseWith(w);
    const f = w.fighters[1];
    for (let i = 0; i < R091.wakeGuard; i++) {
      run(w, 1, N, i % 2 ? N : IN(5, 'H'));
      expect(f.mode).not.toBe('attack');
      expect(f.mode).not.toBe('throw');
    }
    expect(f.wakeLeft ?? 0).toBe(0);
    run(w, 1, N, IN(5, 'L'));
    expect(f.mode).toBe('attack');
    expect(f.move).toBe('5L');
  });
  it('SP 照常缓冲：起身最后一帧按 2SP，起身当帧出无敌技反打', () => {
    const w = duelR('rules-0.9.1');
    riseWith(w, IN(2, 'SP'));
    expect(w.fighters[1].mode).toBe('attack');
    expect(w.fighters[1].move).toBe('2SP');
  });
  it('SP+H 同按的超杀照常', () => {
    const w = duelR('rules-0.9.1');
    w.fighters[1].meter = 1000;
    riseWith(w, IN(5, 'SP', 'H'));
    expect(w.fighters[1].move).toBe('super');
  });
  it('保护期内不用按后：站着防住中段、被下段打中；按着下防住下段', () => {
    const mid = duelR('rules-0.9.1', 300);
    mid.fighters[1].wakeLeft = 30; // 只测防御姿势，给足保护帧
    until(mid, x => hitEvent(x) || blockEvent(x), IN(5, 'L'), N, 30);
    expect(blockEvent(mid)).toBe(true);

    const low = duelR('rules-0.9.1', 300);
    low.fighters[1].wakeLeft = 30; // 只测防御姿势，给足保护帧
    until(low, x => hitEvent(x) || blockEvent(x), IN(2, 'L'), N, 30);
    expect(hitEvent(low)).toBe(true);

    const crouch = duelR('rules-0.9.1', 300);
    crouch.fighters[1].wakeLeft = 30; // 只测防御姿势，给足保护帧
    until(crouch, x => hitEvent(x) || blockEvent(x), IN(2, 'L'), IN(2), 30);
    expect(blockEvent(crouch)).toBe(true);
  });
  it('0.9 不变：不按方向站着会被中段打中', () => {
    const w = duelR('rules-0.9', 300);
    until(w, x => hitEvent(x) || blockEvent(x), IN(5, 'L'), N, 30);
    expect(hitEvent(w)).toBe(true);
  });
  it('滚动结束同样进入保护', () => {
    const w = duelR('rules-0.9.1');
    const f = w.fighters[1];
    setMode(f, 'knockdown', 1);
    f.kd = 'soft';
    run(w, 1, N, IN(6, 'L')); // P2 朝左，后 = 屏幕 6
    expect(f.mode).toBe('roll');
    until(w, x => x.fighters[1].mode !== 'roll', N, N, 60);
    expect(f.wakeLeft).toBe(R091.wakeGuard);
  });
});
