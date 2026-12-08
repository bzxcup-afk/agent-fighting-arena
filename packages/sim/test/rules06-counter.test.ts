import { describe, expect, it } from 'vitest';
import { DUMMY_MOVES, makeTestFighter } from '@arena/spec/testing';
import { duel, duel6, IN, N, run } from './helpers';

const L5 = DUMMY_MOVES['5L'];
const longPoke = makeTestFighter('p1', { '5L': { def: L5.def, geo: { ...L5.geo, reach: 1450 } } });

/** P2 的 5H 在 1400 挥空，P1 用够得到的 5L 打它的收招。 */
function whiffPunish(create: typeof duel, contact = false) {
  const w = create(700, longPoke);
  const [p1, p2] = w.fighters;
  const h = p2.def.moves['5H']!;
  const l = p1.def.moves['5L']!;
  expect(l.startup + 1).toBeLessThan(h.recovery);
  run(w, 1, N, IN(5, 'H'));
  run(w, h.startup + h.active);
  expect(p2).toMatchObject({ mode: 'attack', mf: h.startup + h.active + 1, contact: false });
  // contact = true 模拟这一招已经打中或被防，只看收招 counter 是否限于挥空
  if (contact) p2.contact = true;
  run(w, 1, IN(5, 'L'));
  run(w, l.startup);
  expect(p1).toMatchObject({ mode: 'attack', mf: l.startup + 1, contact: true });
  const hit = w.events.find(e => e.type === 'hit');
  expect(hit).toMatchObject({ attacker: 0, slot: '5L' });
  return hit!;
}

describe('rules-0.6 收招反击', () => {
  it('收招中被打在 rules-0.6 算 counter，rules-0.5 保持普通命中', () => {
    const oldHit = whiffPunish(duel);
    const newHit = whiffPunish(duel6);
    expect(oldHit.counter).toBe(false);
    expect(newHit.counter).toBe(true);
    expect(newHit).toMatchObject({ whiff: true });
    expect(oldHit).not.toHaveProperty('whiff');
    expect(newHit.damage).toBeGreaterThan(oldHit.damage);
  });

  it('招式已打中或被防，收招中被打不算 counter', () => {
    const hit = whiffPunish(duel6, true);
    expect(hit.counter).toBe(false);
    expect(hit).not.toHaveProperty('whiff');
  });
});
