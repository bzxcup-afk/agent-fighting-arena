import { describe, expect, it } from 'vitest';
import { BAL_3, BAL_5, capProjectileSpeed, padProjectiles, type CompiledFighter } from '@arena/spec';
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

describe('rules-0.8 下旧角色按 bal-5 补帧、弹速压到上限', () => {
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

  it('0.8 下：bal-3、bal-4 都补到 bal-5 基准并压速；bal-5 都不动；没记版本按最旧处理', () => {
    const want = (f: CompiledFighter) => proj(capProjectileSpeed(padProjectiles(f, BAL_5), 100));
    for (const b of ['bal-3', 'bal-4', undefined]) {
      const out = proj(fighterForRules(fast(b), 'rules-0.8'));
      expect(out, String(b)).toEqual(want(fast(b)));
      expect(out.pad, String(b)).toBeDefined();
      expect(out.projectile.speed).toBe(100);
    }
    // 0.8 的前摇比 0.7（bal-4 基准）多补 4 帧
    expect(proj(fighterForRules(fast('bal-3'), 'rules-0.8')).startup - proj(fighterForRules(fast('bal-3'), 'rules-0.7')).startup).toBe(4);
    const b5 = fast('bal-5');
    expect(fighterForRules(b5, 'rules-0.8')).toBe(b5);
  });

  it('同一角色不同规则分别缓存', () => {
    const f = fast('bal-3');
    expect(fighterForRules(f, 'rules-0.8')).toBe(fighterForRules(f, 'rules-0.8'));
    expect(fighterForRules(f, 'rules-0.7')).not.toBe(fighterForRules(f, 'rules-0.8'));
  });
});
