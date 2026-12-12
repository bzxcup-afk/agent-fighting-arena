import { describe, expect, it } from 'vitest';
import { DUMMY_MOVES, makeTestFighter } from '@arena/spec/testing';
import type { CompiledFighter } from '@arena/spec';
import { createWorld } from '../src/world';
import { hashWorld } from '../src/hash';
import type { SimExperiment } from '../src/types';
import { IN, N, run } from './helpers';

const L5 = DUMMY_MOVES['5L'];
const longPoke = (): CompiledFighter => makeTestFighter('p1', { '5L': { def: L5.def, geo: { ...L5.geo, reach: 1450 } } });

/** P2 的 5H 在 1400 挥空，P1 用 5L 打它的收招（rules-0.6 起算挥空打康）。invuln：给 P1 的 5L 加无敌 */
function whiffPunish(exp?: SimExperiment, invuln = false) {
  const w = createWorld(longPoke(), makeTestFighter('p2'), { startX: 700, rules: 'rules-0.8', ...(exp ? { exp } : {}) });
  const [p1, p2] = w.fighters;
  if (invuln) p1.def = { ...p1.def, moves: { ...p1.def.moves, '5L': { ...p1.def.moves['5L']!, invuln: { kind: 'all', frames: 1 } } } };
  const h = p2.def.moves['5H']!;
  const l = p1.def.moves['5L']!;
  run(w, 1, N, IN(5, 'H'));
  run(w, h.startup + h.active);
  run(w, 1, IN(5, 'L'));
  run(w, l.startup);
  return { hit: w.events.find(e => e.type === 'hit')!, w };
}

describe('rules-0.9 候选对照开关', () => {
  it('不传开关时与原规则逐帧一致', () => {
    const a = whiffPunish();
    const b = whiffPunish(undefined);
    expect(a.hit).toEqual(b.hit);
    expect(hashWorld(a.w)).toBe(hashWorld(b.w));
    expect(a.w.exp).toBeUndefined();
  });

  it('counterPct 改变打康倍率', () => {
    const base = whiffPunish().hit;
    const b = whiffPunish({ counterPct: 110 }).hit;
    expect(base).toMatchObject({ counter: true, whiff: true });
    expect(b).toMatchObject({ counter: true, whiff: true });
    expect(b.type === 'hit' && base.type === 'hit' && b.damage < base.damage).toBe(true);
  });

  it('invulnNoCounter：带无敌的招式命中不算打康，不带无敌的照旧', () => {
    const plain = whiffPunish({ invulnNoCounter: true }).hit;
    const inv = whiffPunish({ invulnNoCounter: true }, true).hit;
    const invOld = whiffPunish(undefined, true).hit;
    expect(plain).toMatchObject({ counter: true });
    expect(invOld).toMatchObject({ counter: true });
    expect(inv).toMatchObject({ counter: false });
    expect(inv).not.toHaveProperty('whiff');
  });

  it('开关进入状态哈希，试验对局不会和正式对局的检查点混淆', () => {
    const a = whiffPunish().w;
    const b = whiffPunish({ counterPct: 120 }).w;
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });
});
