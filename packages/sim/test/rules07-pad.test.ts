import { describe, expect, it } from 'vitest';
import { BAL_3, padProjectiles } from '@arena/spec';
import { makeTestFighter } from '@arena/spec/testing';
import { fighterForRules } from '../src/pad-rules';
import { createWorld } from '../src/world';

const old = { ...makeTestFighter('o', {}, BAL_3), balance: 'bal-3' };

describe('rules-0.7 下旧角色补帧', () => {
  it('0.7 下 bal-3 角色补帧，0.6 下不补', () => {
    expect(fighterForRules(old, 'rules-0.7').moves['5SP']).toEqual(padProjectiles(old).moves['5SP']);
    expect(fighterForRules(old, 'rules-0.6')).toBe(old);
  });

  it('bal-4 角色不补；没记版本的按旧角色补', () => {
    const b4 = { ...old, balance: 'bal-4' };
    expect(fighterForRules(b4, 'rules-0.7')).toBe(b4);
    const anon = { ...old, balance: undefined };
    expect(fighterForRules(anon, 'rules-0.7').moves['5SP']!.pad).toBeDefined();
  });

  it('同一个角色多次调用返回同一个对象；对局里用的是补后的招式', () => {
    expect(fighterForRules(old, 'rules-0.7')).toBe(fighterForRules(old, 'rules-0.7'));
    const w = createWorld(old, old, { startX: 1500, rules: 'rules-0.7' });
    expect(w.fighters[0].def.moves['5SP']!.pad).toBeDefined();
  });
});
