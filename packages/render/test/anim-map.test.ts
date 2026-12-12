import { describe, it, expect } from 'vitest';
import { createWorld, RULES, type Fighter, type Mode } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { jumpFrame, pickAnim, type ClipLengths } from '../src/anim-map';

const LENS: ClipLengths = {
  idle: 40, walk_f: 30, walk_b: 30, crouch: 6, jump: 50, dash_f: 12, dash_b: 12, block_stand: 4, block_crouch: 4,
  hitstun: 10, knockdown: 30, wakeup: 20, throw: 30, thrown: 30, win: 60, move_5L: 22, 'move_j.H': 30,
};

function fighter(patch: Partial<Fighter>): Fighter {
  const f = createWorld(makeTestFighter('a'), makeTestFighter('b')).fighters[0];
  return Object.assign(f, patch);
}
const pick = (patch: Partial<Fighter>, lens = LENS) => pickAnim(fighter(patch), lens);

describe('pickAnim', () => {
  it('招式按 mf − 1 定位到 move_<槽位>', () => {
    expect(pick({ mode: 'attack', move: '5L', mf: 1 })).toEqual({ group: 'move_5L', frame: 0 });
    expect(pick({ mode: 'attack', move: '5L', mf: 9 })).toEqual({ group: 'move_5L', frame: 8 });
    expect(pick({ mode: 'attack', move: 'j.H', mf: 3 })).toEqual({ group: 'move_j.H', frame: 2 });
  });
  it('招式帧超过动作长度时停在最后一帧', () => {
    expect(pick({ mode: 'attack', move: '5L', mf: 99 })).toEqual({ group: 'move_5L', frame: 21 });
  });
  it('站立与走路循环播放', () => {
    expect(pick({ mode: 'stand', t: 45 })).toEqual({ group: 'idle', frame: 5 });
    expect(pick({ mode: 'walk_f', t: 31 })).toEqual({ group: 'walk_f', frame: 1 });
    expect(pick({ mode: 'walk_b', t: 3 })).toEqual({ group: 'walk_b', frame: 3 });
  });
  it('下蹲播完过渡后保持', () => {
    expect(pick({ mode: 'crouch', t: 2 })).toEqual({ group: 'crouch', frame: 2 });
    expect(pick({ mode: 'crouch', t: 200 })).toEqual({ group: 'crouch', frame: 5 });
  });
  it('起跳和空中共用 jump，空中接着起跳的帧号往后走', () => {
    expect(pick({ mode: 'prejump', t: 0 })).toEqual({ group: 'jump', frame: 0 });
    expect(pick({ mode: 'prejump', t: 2 })).toEqual({ group: 'jump', frame: 2 });
    expect(pick({ mode: 'air', t: 0 }).frame).toBe(RULES.prejump);
    expect(pick({ mode: 'air', t: 10 }).frame).toBe(RULES.prejump + 10);
  });
  it('jump 的最高点落在动作中点，且大小跳共用动作长度', () => {
    const f = fighter({ mode: 'air', hop: false });
    const n = LENS.jump!;
    expect(jumpFrame(f, RULES.prejump + 19, n)).toBe(Math.floor(n / 2));
    expect(jumpFrame(f, RULES.prejump + 39, n)).toBe(n - 1);
    f.hop = true;
    f.rules = 'rules-0.6';
    expect(jumpFrame(f, RULES.prejump + 13, n)).toBe(Math.floor(n / 2));
    expect(jumpFrame(f, RULES.prejump + 27, n)).toBe(n - 1);
  });
  it('rules-0.8 的小跳使用本赛季速度，空招和倒地不播放落地缓冲', () => {
    const lens = { ...LENS, landing: 3, jump: 32 };
    const air = { mode: 'air', rules: 'rules-0.8', hop: true } as const;
    expect(pick({ ...air, t: 11 }, lens).frame).toBe(16);
    expect(pick({ ...air, t: 23 }, lens).frame).toBe(31);
    expect(pick({ ...air, hop: false, t: 16 }, lens).frame).toBe(16);
    expect(pick({ ...air, hop: false, t: 33 }, lens).frame).toBe(31);
    expect(pick({ mode: 'attack', move: 'j.H', mf: 5 }, lens)).toEqual({ group: 'move_j.H', frame: 4 });
    expect(pick({ mode: 'knockdown', rules: 'rules-0.8', t: 0 }, lens).group).toBe('knockdown');
  });
  it('有 landing 时按落地硬直播放，旧动作缺失时回退 idle', () => {
    expect(pick({ mode: 'landing', t: 0, dur: 3 }, { ...LENS, landing: 3 })).toEqual({ group: 'landing', frame: 0 });
    expect(pick({ mode: 'landing', t: 2, dur: 3 }, { ...LENS, landing: 3 })).toEqual({ group: 'landing', frame: 2 });
    expect(pick({ mode: 'landing', t: 2 })).toEqual({ group: 'idle', frame: 2 });
  });
  it('冲刺和受击硬直按持续时间缩放', () => {
    expect(pick({ mode: 'dash_f', t: 9, dur: 18 })).toEqual({ group: 'dash_f', frame: 6 });
    expect(pick({ mode: 'hitstun', t: 0, dur: 20 })).toEqual({ group: 'hitstun', frame: 0 });
    expect(pick({ mode: 'hitstun', t: 19, dur: 20 })).toEqual({ group: 'hitstun', frame: 9 });
  });
  it('防御硬直区分站防和蹲防', () => {
    expect(pick({ mode: 'blockstun', t: 1, crouching: false }).group).toBe('block_stand');
    expect(pick({ mode: 'blockstun', t: 1, crouching: true }).group).toBe('block_crouch');
  });
  it('倒地的最后一段播起身', () => {
    expect(pick({ mode: 'knockdown', t: 5, dur: 40 })).toEqual({ group: 'knockdown', frame: 5 });
    expect(pick({ mode: 'knockdown', t: 20, dur: 40 })).toEqual({ group: 'wakeup', frame: 0 });
    expect(pick({ mode: 'knockdown', t: 39, dur: 40 })).toEqual({ group: 'wakeup', frame: 19 });
  });
  it('投技、被投、投后收招', () => {
    expect(pick({ mode: 'throw', mf: 4 })).toEqual({ group: 'throw', frame: 3 });
    expect(pick({ mode: 'recover', t: 0 })).toEqual({ group: 'throw', frame: RULES.throw.startup + RULES.throw.active });
    expect(pick({ mode: 'thrown', t: 3 })).toEqual({ group: 'thrown', frame: 3 });
  });
  it('每一种模式都能选到存在的动作', () => {
    const modes: Mode[] = ['stand', 'crouch', 'walk_f', 'walk_b', 'prejump', 'air', 'landing', 'dash_f', 'dash_b',
      'attack', 'throw', 'thrown', 'tech', 'recover', 'hitstun', 'blockstun', 'launched', 'knockdown', 'ko', 'win'];
    for (const mode of modes) {
      const p = pick({ mode, move: mode === 'attack' ? '5L' : null, mf: 1, t: 3, dur: 10 });
      expect(LENS[p.group], mode).toBeDefined();
      expect(p.frame, mode).toBeGreaterThanOrEqual(0);
      expect(p.frame, mode).toBeLessThan(LENS[p.group]!);
    }
  });
  it('缺失的动作退回 idle 第 0 帧', () => {
    expect(pick({ mode: 'attack', move: 'super', mf: 3 })).toEqual({ group: 'idle', frame: 0 });
    expect(pick({ mode: 'win', t: 3 }, { idle: 40 })).toEqual({ group: 'idle', frame: 0 });
  });
  it('投摔 / 铲倒期间倒地动画先定格受击姿势，姿态层转完才倒下', () => {
    const f = fighter({ mode: 'knockdown', t: 5, dur: 70 }); // dur 够长，t=28 时还没到起身段
    expect(pickAnim(f, LENS, { holdFirst: 18 })).toEqual({ group: 'knockdown', frame: 0 });
    f.t = 18;
    expect(pickAnim(f, LENS, { holdFirst: 18 })).toEqual({ group: 'knockdown', frame: 0 });
    f.t = 28;
    expect(pickAnim(f, LENS, { holdFirst: 18 })).toEqual({ group: 'knockdown', frame: 10 });
    expect(pickAnim(f, LENS)).toEqual({ group: 'knockdown', frame: 28 }); // 不传参数：行为不变
  });
  it('rules-0.6：倒地全程 knockdown，rise 按比例播 wakeup，roll 没有专用动作时用 dash_b/dash_f', () => {
    expect(pick({ rules: 'rules-0.6', mode: 'knockdown', t: 25, dur: 30 }).group).toBe('knockdown');
    // 0.5 倒地最后 20 帧播 wakeup，对照不变
    expect(pick({ mode: 'knockdown', t: 25, dur: 30 }).group).toBe('wakeup');
    expect(pick({ rules: 'rules-0.6', mode: 'rise', t: 6, dur: 12 })).toEqual({ group: 'wakeup', frame: 10 });
    expect(pick({ rules: 'rules-0.6', mode: 'roll', t: 3, dur: 24, rollDir: -1, facing: 1 }).group).toBe('dash_b');
    expect(pick({ rules: 'rules-0.6', mode: 'roll', t: 3, dur: 24, rollDir: 1, facing: 1 }).group).toBe('dash_f');
    expect(pick({ rules: 'rules-0.6', mode: 'roll', t: 3, dur: 24, rollDir: -1, facing: 1 }, { ...LENS, roll: 24 }).group).toBe('roll');
  });
  it('补帧的招式：补的前摇、收招定格，其余按原动画帧播放', () => {
    const f = fighter({ mode: 'attack', move: '5L', mf: 1 });
    const m = f.def.moves['5L']!;
    // 手造一个补了 2 帧前摇、3 帧收招的 5L（只测帧号换算）
    f.def = { ...f.def, moves: { ...f.def.moves, '5L': { ...m, startup: m.startup + 2, recovery: m.recovery + 3, pad: { startup: 2, recovery: 3 } } } };
    const at = (mf: number) => pickAnim(Object.assign(f, { mf }), LENS).frame;
    const s0 = m.startup;
    expect(at(s0)).toBe(s0 - 1);
    expect(at(s0 + 2)).toBe(s0 - 1);
    expect(at(s0 + 3)).toBe(s0);
    const a1 = s0 + 2 + m.active;
    expect(at(a1 + 3)).toBe(s0 + m.active - 1);
    expect(at(a1 + 4)).toBe(s0 + m.active);
  });
  it('rules-0.7 的倒地按 0.6 起的方式播放', () => {
    const p = pickAnim(fighter({ mode: 'knockdown', t: 25, dur: 30, rules: 'rules-0.7' }), LENS);
    expect(p).toEqual(pickAnim(fighter({ mode: 'knockdown', t: 25, dur: 30, rules: 'rules-0.6' }), LENS));
  });
});
