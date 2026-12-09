import { describe, expect, it } from 'vitest';
import { BTN, createWorld, fighterForRules, physicsOf, RULES, step, type FrameInput } from '@arena/sim';
import { BAL_3 } from '@arena/spec';
import { makeTestFighter } from '@arena/spec/testing';
import { gameInfo, jumpArc } from '../src/movelist';

const A = { ...makeTestFighter('a', {}, BAL_3), balance: 'bal-3' };
const B = { ...makeTestFighter('b', {}, BAL_3), balance: 'bal-3' };
const N: FrameInput = { dir: 5, buttons: 0 };

function played(buttons: number) {
  const w = createWorld(A, B, { startX: 1500, rules: 'rules-0.7' });
  const f = w.fighters[0];
  const x0 = f.x;
  step(w, [{ dir: 9, buttons }, N]);
  for (let i = 0; i < RULES.prejump; i++) step(w, [N, N]);
  const out: { dx: number; y: number }[] = [];
  for (let i = 0; i < 100 && f.air; i++) { out.push({ dx: f.x - x0, y: f.y }); step(w, [N, N]); }
  return out;
}

describe('rules-0.7 的 AI 数据', () => {
  const info = gameInfo(A, B, 0, 10, 'rules-0.7');

  it('跳跃轨迹与模拟器逐帧一致', () => {
    expect(info.jumps.jump.air).toEqual(played(0));
    expect(info.jumps.hop!.air).toEqual(played(BTN.L));
    expect([info.jumps.jump.air.length, info.jumps.jump.peak, info.jumps.hop!.air.length, info.jumps.hop!.peak]).toEqual([34, 1496, 24, 780]);
  });

  it('rules 表是 0.7 的实际数值；有防守信息', () => {
    const P = physicsOf('rules-0.7');
    expect(info.rules).toMatchObject({ gravity: P.gravity, jumpVy: P.jumpVy, jumpVx: P.jumpVx, launchVy: P.launchVy, juggleVy: P.juggleVy });
    expect(info.rulesVersion).toBe('rules-0.7');
    expect(info.defense).not.toBeNull();
  });

  it('双方招式是补帧后的帧数，飞行道具带生成帧', () => {
    const padded = fighterForRules(B, 'rules-0.7').moves['5SP']!;
    expect(info.opponent.moves['5SP']!.startup).toBe(padded.startup);
    expect(info.opponent.moves['5SP']!.recovery).toBe(padded.recovery);
    expect(info.opponent.moves['5SP']!.projectile!.frame).toBe(padded.spawn!.frame);
    expect(info.self.moves['5SP']!.recovery).toBe(fighterForRules(A, 'rules-0.7').moves['5SP']!.recovery);
  });

  it('不带物理参数时 jumpArc 仍是旧轨迹', () => {
    expect(jumpArc(140, { w: 600, h: 1400 }).air.length).toBe(40);
  });
});
