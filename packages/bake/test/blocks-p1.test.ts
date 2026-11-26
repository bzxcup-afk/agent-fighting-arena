import { describe, it, expect } from 'vitest';
import type { MoveDef, ValidationError } from '@arena/spec';
import { readRig } from '../src/gltf';
import { bakeMove } from '../src/moves';
import { makeRigGlb, metaFor, swingBy } from './fixtures';

const UTIL = { attackParts: [], hitstun: 1, blockstun: 1, guard: 'mid' as const, knockdown: 'none' as const, pushback: 0, juggle: 0 };
const rig = async (name: string) => readRig(await makeRigGlb({ actions: [{ name, frames: 40, rot: { upperArm_R: swingBy(90) } }] }));
const meta = (name: string) => metaFor([{ name, frames: 40, markers: { active_start: 20, active_end: 22 } }]);

describe('bakeMove：P1 积木', () => {
  it('指令投：没有攻击圆和受击延伸，lEff = 投技距离', async () => {
    const def = { block: 'command_grab', ...UTIL, damage: 150, grab: { range: 900 } } as MoveDef;
    const errors: ValidationError[] = [];
    const b = bakeMove('2SP', def, await rig('move_2SP'), meta('move_2SP'), errors)!;
    expect(errors).toEqual([]);
    expect([b.startup, b.active, b.recovery]).toEqual([19, 3, 18]);
    expect(b.hit).toEqual([[], [], []]);
    expect(b.hurtExt.every(h => h.length === 0)).toBe(true);
    expect(b.lEff).toBe(900);
    expect(b.windup).toEqual({ angleDeg: 0, travel: 0 });
  });
  it('瞬移、增益：lEff = 0，不报缺少攻击部位', async () => {
    for (const def of [
      { block: 'teleport', ...UTIL, damage: 0, teleport: { anchor: 'opponent', offset: 900 } },
      { block: 'buff', ...UTIL, damage: 0, buff: { kind: 'defense', pct: 110, duration: 200 } },
    ] as MoveDef[]) {
      const errors: ValidationError[] = [];
      const b = bakeMove('6SP', def, await rig('move_6SP'), meta('move_6SP'), errors)!;
      expect(errors, def.block).toEqual([]);
      expect(b.lEff, def.block).toBe(0);
    }
  });
  it('当身按打击积木烘焙：有攻击圆和受击延伸', async () => {
    const def = { block: 'counter', attackParts: [{ from: 'hand_R', to: 'hand_R_tip', radius: 100 }], damage: 100, hitstun: 20, blockstun: 14, guard: 'mid', knockdown: 'soft', pushback: 400, juggle: 1, counter: { from: 2, to: 10 } } as MoveDef;
    const b = bakeMove('5SP', def, await rig('move_5SP'), meta('move_5SP'), [])!;
    expect(b.hit[0]!.length).toBeGreaterThan(0);
    expect(b.hurtExt[b.startup]!.length).toBeGreaterThan(0);
    expect(b.lEff).toBeGreaterThan(0);
  });
});
