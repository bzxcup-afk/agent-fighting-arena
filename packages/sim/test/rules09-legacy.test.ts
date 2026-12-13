import { describe, expect, it } from 'vitest';
import { BAL_5, BAL_6, sourceFrame } from '@arena/spec';
import { DUMMY_MOVES, makeTestFighter } from '@arena/spec/testing';
import type { MoveDef } from '@arena/spec';
import { correctionOf, fighterForRules } from '../src/pad-rules';
import { createWorld } from '../src/world';

const up = { def: { ...DUMMY_MOVES['2SP'].def, invuln: { kind: 'all', frames: 22 }, antiAir: { rise: 500 } } as MoveDef, geo: { ...DUMMY_MOVES['2SP'].geo, extraStartup: 14 } };
const old = () => ({ ...makeTestFighter('old', { '2SP': up }, BAL_5), balance: 'bal-5' });

describe('rules-0.9 旧角色补正', () => {
  it('bal-5 角色被补正，rules-0.8 不受影响', () => {
    const f = old();
    expect(fighterForRules(f, 'rules-0.9').moves['2SP']!.invuln!.frames).toBeLessThan(22);
    expect(fighterForRules(f, 'rules-0.8').moves['2SP']!.invuln!.frames).toBe(22);
    expect(correctionOf(f, 'rules-0.9')!.changes.length).toBeGreaterThan(0);
    expect(correctionOf(f, 'rules-0.8')).toBeNull();
  });
  it('同一对象缓存；bal-6 作品原样', () => {
    const f = old();
    expect(fighterForRules(f, 'rules-0.9')).toBe(fighterForRules(f, 'rules-0.9'));
    const n = { ...makeTestFighter('new', {}, BAL_6), balance: 'bal-6' };
    expect(fighterForRules(n, 'rules-0.9')).toBe(n);
  });
  it('模拟和渲染帧换算用同一份补后的招式', () => {
    const f = old();
    const w = createWorld(f, makeTestFighter('p2'), { rules: 'rules-0.9' });
    const m = w.fighters[0].def.moves['2SP']!;
    expect(m.recovery).toBe(fighterForRules(f, 'rules-0.9').moves['2SP']!.recovery);
    // 补的收招定格在生效段最后一帧；补帧段之后回到原动画的收招第一帧
    expect(sourceFrame(m, m.startup + m.active + m.pad!.recovery + 1)).toBe(m.startup + m.active + 1 - m.pad!.startup);
  });
});
