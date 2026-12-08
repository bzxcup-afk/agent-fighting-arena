import { describe, expect, it } from 'vitest';
import { BTN, createWorld, hurtBox, RULES, step, toWorld, touchVia, type FrameInput, type RulesId } from '@arena/sim';
import { bodyStats, STANDARD_BODY, type CompiledMove } from '@arena/spec';
import { EXTRA_MOVES, makeTestFighter } from '@arena/spec/testing';
import { evadeOf, gameInfo, jumpArc, zoneOf } from '../src/movelist';

const A = makeTestFighter('a');
const B = makeTestFighter('b');
const N: FrameInput = { dir: 5, buttons: 0 };
const forwardJump: FrameInput = { dir: 9, buttons: 0 };

function playedArc(rules: RulesId, hold: boolean) {
  const world = createWorld(A, B, { startX: 1500, rules });
  const f = world.fighters[0];
  const origin = f.x;
  step(world, [forwardJump, N]);
  for (let i = 0; i < RULES.prejump; i++) step(world, [hold ? forwardJump : N, N]);
  const frames: { dx: number; y: number }[] = [];
  for (let i = 0; i < 100 && f.air; i++) {
    frames.push({ dx: f.x - origin, y: f.y });
    step(world, [N, N]);
  }
  expect(f.air).toBe(false);
  return frames;
}

describe('S3 AI 数据', () => {
  it('两种跳跃的每一帧轨迹与模拟一致，0.5 松开仍是大跳', () => {
    const hurt = { w: 600, h: 1400 };
    const hop = jumpArc(98, hurt);
    const jump = jumpArc(RULES.jumpVy, hurt);
    expect([hop.air.length, hop.peak, jump.air.length, jump.peak]).toEqual([28, 735, 40, 1470]);
    expect(jump.prejump).toBe(RULES.prejump);
    expect(jump.air).toEqual(playedArc('rules-0.6', true));
    expect(jump.air).toEqual(playedArc('rules-0.5', false));
    expect(hop.air).toEqual(playedArc('rules-0.6', false));
  });

  it('初始化数据带规则版本和自己的空中受击框', () => {
    const short = { ...A, body: { ...STANDARD_BODY, height: 850 } };
    const g5 = gameInfo(short, B, 0, 10);
    const g6 = gameInfo(short, B, 0, 10, 'rules-0.6');
    expect(g5.rulesVersion).toBe('rules-0.5');
    expect(g5.jumps.hop).toBeNull();
    expect(g6.rulesVersion).toBe('rules-0.6');
    expect(g6.jumps.hop!.peak).toBe(735);
    expect(g6.jumps.jump.hurt).toEqual(bodyStats(short.body).hurt.air);
  });

  it.each(['2SP', '6SP'] as const)('%s 生效帧攻击圆与实际模拟一致，包括停顿与余数分配', slot => {
    const base = A.moves[slot]!;
    let move = base;
    if (base.block === 'rush') {
      // 把突进跨在前摇和生效帧上，且距离不能被帧数整除。
      move = { ...base, rush: { distance: 1001, fromFrame: base.startup - 2, toFrame: base.startup + 3 } };
    }
    const fighter = { ...A, moves: { ...A.moves, [slot]: move } };
    const side = slot === '2SP' ? 0 : 1;
    const world = createWorld(side === 0 ? fighter : B, side === 0 ? B : fighter, { startX: 1500 });
    const f = world.fighters[side];
    const origin = f.x;
    const face = f.facing;
    const attack: FrameInput = { dir: slot === '2SP' ? 2 : 4, buttons: BTN.SP };
    step(world, side === 0 ? [attack, N] : [N, attack]);
    expect(f.move).toBe(slot);

    const actual = new Map<number, ReturnType<typeof toWorld>[]>();
    let paused = false;
    while (f.mode === 'attack' && world.frame < 200) {
      const circles = move.hit[f.mf - move.startup - 1];
      if (circles) {
        actual.set(f.mf, circles.map(c => toWorld(f, c)).map(c => ({ ...c, x: (c.x - origin) * face })));
        if (!paused) {
          world.hitstop = 1;
          paused = true;
        }
      }
      step(world, [N, N]);
    }
    expect([...actual.keys()]).toHaveLength(move.active);
    expect(zoneOf(move)).toEqual([...actual].map(([frame, circles]) => ({ frame, circles })));
  });

  it('飞行道具和不出攻击圆的积木不生成 zone', () => {
    const utility = makeTestFighter('utility', { '2SP': EXTRA_MOVES.cgrab, '6SP': EXTRA_MOVES.teleportBehind, super: EXTRA_MOVES.buff });
    for (const slot of ['5SP', '6SP', '2SP', 'super'] as const) expect(zoneOf(utility.moves[slot]!)).toEqual([]);
  });

  it('按受攻击方体型计算躲法，0.5 的飞行道具不能用中跳躲', () => {
    const short = { ...A, body: { ...STANDARD_BODY, height: 850 } };
    const g = gameInfo(short, B, 0, 10, 'rules-0.6');
    expect(g.self.moves['5SP']!.projectile!.evade).toEqual({ hitsStanding: true, crouch: false, hop: false, jump: true });
    expect(g.opponent.moves['5SP']!.projectile!.evade).toEqual({ hitsStanding: true, crouch: true, hop: false, jump: true });
    const low = { ...B, moves: { ...B.moves, '5SP': projectileAt(500) } };
    expect(gameInfo(A, low, 1, 10, 'rules-0.6').opponent.moves['5SP']!.projectile!.evade!.hop).toBe(true);
    expect(gameInfo(A, low, 1, 10).opponent.moves['5SP']!.projectile!.evade!.hop).toBe(false);
  });

  it('飞行道具与受击框相切时仍然命中，完全在地底时打不到', () => {
    const standard = bodyStats(STANDARD_BODY);
    const peaks = { hop: 735, jump: 1470 };
    const world = createWorld(A, B);
    const f = world.fighters[1];
    const box = hurtBox(f)!;
    expect(touchVia({ x: f.x, y: box.y1 + 150, r: 150 }, f)).toBe('box');
    expect(evadeOf(projectileAt(box.y1 + 150), standard, peaks)!.hitsStanding).toBe(true);
    f.mode = 'crouch';
    expect(touchVia({ x: f.x, y: standard.hurt.crouch.h + 150, r: 150 }, f)).toBe('box');
    expect(evadeOf(projectileAt(standard.hurt.crouch.h + 150), standard, peaks)!.crouch).toBe(false);
    expect(evadeOf(projectileAt(peaks.hop - 150), standard, peaks)!.hop).toBe(false);
    expect(evadeOf(projectileAt(-151), standard, peaks)).toEqual({ hitsStanding: false, crouch: true, hop: true, jump: true });
  });
});

function projectileAt(y: number): CompiledMove {
  const m = B.moves['5SP']!;
  return { ...m, spawn: { ...m.spawn!, y } };
}
