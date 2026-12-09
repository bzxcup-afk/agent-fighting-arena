import { describe, expect, it } from 'vitest';
import { makeTestFighter } from '@arena/spec/testing';
import { RULES } from '../src/rules';
import { isV6, isV7, LATEST_RULES, physicsOf, R06, rulesOf } from '../src/rules06';
import { createWorld } from '../src/world';
import { runMatch, playReplay } from '../src/replay';
import type { World } from '../src/types';
import { IN, run } from './helpers';

const duel7 = (startX = 1500): World => createWorld(makeTestFighter('p1'), makeTestFighter('p2'), { startX, rules: 'rules-0.7' });

/** 起跳帧计为第一个空中帧，落地帧单独计；返回滞空、最高点和落地时的水平位移 */
function jump(w: World, dir: number, hop = false) {
  const f = w.fighters[0];
  const x0 = f.x;
  run(w, 1, hop ? IN(dir, 'L') : IN(dir));
  run(w, RULES.prejump, IN(dir));
  let air = 0;
  let peak = 0;
  while (f.air && air <= 60) { air++; peak = Math.max(peak, f.y); run(w, 1); }
  return { air, peak, dx: f.x - x0 };
}

describe('rules-0.7', () => {
  it('是最新规则；物理表按版本取值', () => {
    expect(LATEST_RULES).toBe('rules-0.8');
    expect(physicsOf('rules-0.7')).toEqual({ gravity: 10, jumpVy: 168, jumpVx: 68, hopVy: 120, launchVy: 143, juggleVy: 100 });
    expect(physicsOf('rules-0.8')).toEqual(physicsOf('rules-0.7'));
    const old = { gravity: RULES.gravity, jumpVy: RULES.jumpVy, jumpVx: RULES.jumpVx, hopVy: R06.hop.vy, launchVy: RULES.launchVy, juggleVy: RULES.juggleVy };
    expect(physicsOf('rules-0.6')).toEqual(old);
    expect(physicsOf('rules-0.5')).toEqual(old);
  });

  it('0.7 继承 0.6 的全部改动', () => {
    expect(isV6({ rules: 'rules-0.7' })).toBe(true);
    expect(isV6({ rules: 'rules-0.6' })).toBe(true);
    expect(isV6({ rules: 'rules-0.5' })).toBe(false);
    expect(isV7({ rules: 'rules-0.7' })).toBe(true);
    expect(isV7({ rules: 'rules-0.6' })).toBe(false);
  });

  it('记录的版本原样重放：0.6 的回放不会落回 0.5', () => {
    expect(rulesOf('rules-0.7')).toBe('rules-0.7');
    expect(rulesOf('rules-0.6')).toBe('rules-0.6');
    expect(rulesOf('rules-0.5')).toBe('rules-0.5');
    expect(rulesOf('rules-0.4')).toBe('rules-0.5');
  });

  it('大跳：滞空 34 帧、最高 1496 u、前跳 2380 u', () => {
    expect(jump(duel7(), 9)).toEqual({ air: 34, peak: 1496, dx: 2380 });
  });

  it('中跳：滞空 24 帧、最高 780 u、前跳 1700 u', () => {
    expect(jump(duel7(), 9, true)).toEqual({ air: 24, peak: 780, dx: 1700 });
  });

  it('浮空、追打保持原滞空帧数', () => {
    const airFrames = (vy: number, g: number) => { let y = 0; let n = 0; while (y + vy > 0) { y += vy; vy -= g; n++; } return n; };
    const p7 = physicsOf('rules-0.7');
    const p6 = physicsOf('rules-0.6');
    expect(airFrames(p7.launchVy, p7.gravity)).toBe(airFrames(p6.launchVy, p6.gravity));
    expect(airFrames(p7.juggleVy, p7.gravity)).toBe(airFrames(p6.juggleVy, p6.gravity));
  });

  it('0.6 的大跳不变；0.7 的回放能重放，且哈希与 0.6 不同', () => {
    const w6 = createWorld(makeTestFighter('p1'), makeTestFighter('p2'), { startX: 1500, rules: 'rules-0.6' });
    expect(jump(w6, 9)).toEqual({ air: 40, peak: 1470, dx: 2050 });
    const a = makeTestFighter('a');
    const b = makeTestFighter('b');
    // P1 每 60 帧起跳一次，P2 不动
    const src = (w: World) => [{ dir: w.frame % 60 < 5 ? 9 : 5, buttons: 0 }, { dir: 5, buttons: 0 }] as const;
    const r7 = runMatch(a, b, src, { maxFrames: 300, rules: 'rules-0.7' }).replay;
    const r6 = runMatch(a, b, src, { maxFrames: 300, rules: 'rules-0.6' }).replay;
    expect(r7.rules).toBe('rules-0.7');
    expect(playReplay(a, b, r7).checkpoints).toEqual(r7.checkpoints);
    expect(r7.checkpoints.at(-1)).not.toBe(r6.checkpoints.at(-1));
  });
});

describe('起始位置', () => {
  it('rules-0.8 起远档 2000，旧规则保持 2500', async () => {
    const { startXsOf } = await import('../src/rules06');
    expect(startXsOf('rules-0.8')).toEqual([1500, 2000]);
    for (const r of ['rules-0.5', 'rules-0.6', 'rules-0.7'] as const) expect(startXsOf(r)).toEqual([1500, 2500]);
  });
});
