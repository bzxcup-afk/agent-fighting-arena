import { describe, expect, it } from 'vitest';
import { BAL_3, capProjectileSpeed, padProjectiles, type CompiledFighter } from '@arena/spec';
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

describe('rules-0.8 下旧角色弹速压到上限', () => {
  const fast = (b: string | undefined): CompiledFighter => {
    const m = old.moves['5SP']!;
    if (m.block !== 'projectile') throw new Error('x');
    return { ...old, balance: b, moves: { ...old.moves, '5SP': { ...m, projectile: { ...m.projectile, speed: 140, lifetime: 100 } } } };
  };
  const proj = (f: CompiledFighter) => { const m = f.moves['5SP']!; if (m.block !== 'projectile') throw new Error('x'); return m; };

  it('0.7 不压弹速（0.7 回放不变），0.8 压', () => {
    expect(proj(fighterForRules(fast('bal-3'), 'rules-0.7')).projectile.speed).toBe(140);
    expect(proj(fighterForRules(fast('bal-3'), 'rules-0.8')).projectile).toMatchObject({ speed: 100, lifetime: 140 });
  });

  it('0.8 下：bal-3 补帧又压速；bal-4 只压速不补帧；bal-5 都不动；没记版本按最旧处理', () => {
    const b3 = fighterForRules(fast('bal-3'), 'rules-0.8');
    expect(proj(b3).pad).toBeDefined();
    const b4 = fighterForRules(fast('bal-4'), 'rules-0.8');
    expect(proj(b4).pad).toBeUndefined();
    expect(proj(b4).projectile.speed).toBe(100);
    const b5 = fast('bal-5');
    expect(fighterForRules(b5, 'rules-0.8')).toBe(b5);
    expect(proj(fighterForRules(fast(undefined), 'rules-0.8'))).toEqual(proj(capProjectileSpeed(padProjectiles(fast(undefined)), 100)));
  });

  it('同一角色不同规则分别缓存', () => {
    const f = fast('bal-3');
    expect(fighterForRules(f, 'rules-0.8')).toBe(fighterForRules(f, 'rules-0.8'));
    expect(fighterForRules(f, 'rules-0.7')).not.toBe(fighterForRules(f, 'rules-0.8'));
  });
});
