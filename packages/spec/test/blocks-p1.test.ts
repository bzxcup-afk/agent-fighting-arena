import { describe, it, expect } from 'vitest';
import { moveDefSchema } from '../src/schema';
import { NON_STRIKING } from '../src/types';

const strike = { attackParts: [{ from: 'foreArm_R', to: 'hand_R', radius: 120 }], damage: 100, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 400, juggle: 1 };
const ok = (v: unknown) => moveDefSchema.safeParse(v);
const pathOf = (v: unknown) => { const r = ok(v); return r.success ? null : r.error.issues[0]!.path.join('.'); };

describe('P1 积木 Schema', () => {
  it('非打击积木列表', () => {
    expect(NON_STRIKING).toEqual(['command_grab', 'teleport', 'buff']);
  });
  it('当身：完整的打击字段 + 窗口', () => {
    expect(ok({ block: 'counter', ...strike, counter: { from: 2, to: 10 } }).success).toBe(true);
    expect(ok({ block: 'counter', ...strike }).success).toBe(false);
  });
  it('瞬移可以只写积木参数，打击字段由默认值补齐', () => {
    const r = ok({ block: 'teleport', teleport: { anchor: 'opponent', offset: 900 } });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toMatchObject({ attackParts: [], damage: 0, hitstun: 1, blockstun: 1, guard: 'mid', knockdown: 'none', pushback: 0, juggle: 0 });
  });
  it('瞬移写了伤害、攻击部位或取消：拒绝并给出路径', () => {
    expect(pathOf({ block: 'teleport', damage: 100, teleport: { anchor: 'self', offset: -1500 } })).toBe('damage');
    expect(pathOf({ block: 'teleport', attackParts: strike.attackParts, teleport: { anchor: 'self', offset: -1500 } })).toBe('attackParts');
    expect(ok({ block: 'teleport', cancel: ['super'], teleport: { anchor: 'self', offset: -1500 } }).success).toBe(false);
  });
  it('瞬移参数范围', () => {
    expect(ok({ block: 'teleport', teleport: { anchor: 'self', offset: 3001 } }).success).toBe(false);
    expect(ok({ block: 'teleport', teleport: { anchor: 'behind', offset: 900 } }).success).toBe(false);
  });
  it('增益：种类、倍率 101–120、持续 ≤ 300', () => {
    expect(ok({ block: 'buff', buff: { kind: 'damage', pct: 115, duration: 240 } }).success).toBe(true);
    expect(pathOf({ block: 'buff', buff: { kind: 'damage', pct: 121, duration: 240 } })).toBe('buff.pct');
    expect(pathOf({ block: 'buff', buff: { kind: 'defense', pct: 110, duration: 301 } })).toBe('buff.duration');
    expect(ok({ block: 'buff', buff: { kind: 'speed', pct: 110, duration: 100 } }).success).toBe(false);
  });
  it('指令投：必须写伤害，距离 500–1200，不能带攻击部位', () => {
    expect(ok({ block: 'command_grab', damage: 150, grab: { range: 900 } }).success).toBe(true);
    expect(pathOf({ block: 'command_grab', grab: { range: 900 } })).toBe('damage');
    expect(pathOf({ block: 'command_grab', damage: 150, grab: { range: 1300 } })).toBe('grab.range');
    expect(ok({ block: 'command_grab', damage: 150, grab: { range: 900 }, attackParts: strike.attackParts }).success).toBe(false);
  });
});
