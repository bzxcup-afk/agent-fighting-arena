import { bodyStats, toBody } from '@arena/spec';
import { describe, it, expect } from 'vitest';
import { createWorld, RULES, type World } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { debugRows, debugShapes } from '../src/debug';

const world = (): World => createWorld(makeTestFighter('a'), makeTestFighter('b'));
const kinds = (w: World, side: 0 | 1) => debugShapes(w).filter(s => s.side === side).map(s => s.kind);

describe('debugShapes', () => {
  it('体型改变推挤框宽度', () => {
    const body = toBody({ height: 1.2 });
    const w = createWorld({ ...makeTestFighter('a'), body, stats: bodyStats(body) }, makeTestFighter('b'));
    const push = debugShapes(w).find(s => s.kind === 'push' && s.side === 0);
    expect(push).toMatchObject({ box: { x0: w.fighters[0].x - 300, x1: w.fighters[0].x + 300 } });
  });

  it('站立时每人一个受击框和一个推挤框', () => {
    const w = world();
    expect(kinds(w, 0).sort()).toEqual(['hurt', 'push']);
    const push = debugShapes(w).find(s => s.kind === 'push' && s.side === 0)!;
    if (!('box' in push)) throw new Error('推挤框应该是矩形');
    expect(push.box.x1 - push.box.x0).toBe(RULES.pushHalf * 2);
  });
  it('倒地时没有受击框', () => {
    const w = world();
    Object.assign(w.fighters[0], { mode: 'knockdown', dur: 40 });
    expect(kinds(w, 0)).not.toContain('hurt');
  });
  it('只有生效帧画攻击圆，并且画在面朝的一侧', () => {
    const w = world();
    const f = w.fighters[0];
    const m = f.def.moves['5L']!;
    Object.assign(f, { mode: 'attack', move: '5L', mf: m.startup });
    expect(kinds(w, 0)).not.toContain('hit');
    f.mf = m.startup + 1;
    const hits = debugShapes(w).filter(s => s.kind === 'hit' && s.side === 0);
    expect(hits.length).toBe(m.hit[0]!.length);
    for (const h of hits) if ('circle' in h) expect(h.circle.x).toBeGreaterThan(f.x);
    f.mf = m.startup + m.active + 1;
    expect(kinds(w, 0)).not.toContain('hit');
  });
  it('出招时画受击延伸圆', () => {
    const w = world();
    const f = w.fighters[1];
    const m = f.def.moves['5H']!;
    const k = m.hurtExt.findIndex(e => e.length > 0);
    Object.assign(f, { mode: 'attack', move: '5H', mf: k + 1 });
    expect(kinds(w, 1)).toContain('ext');
  });
  it('飞行道具画成圆，归属正确', () => {
    const w = world();
    w.projectiles.push({ owner: 1, slot: '5SP', x: 300, y: 1200, vx: -60, r: 150, life: 50, hits: 1, cooldown: 0 });
    const p = debugShapes(w).find(s => s.kind === 'proj')!;
    expect(p.side).toBe(1);
    if ('circle' in p) expect(p.circle).toEqual({ x: 300, y: 1200, r: 150 });
  });
});

describe('debugRows', () => {
  it('一行全局信息加每名玩家一行', () => {
    const w = world();
    const rows = debugRows(w);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('阶段 fight');
    expect(rows[1]).toMatch(/^P1 stand t=0 招式=- mf=0 hp=1000 /);
    expect(rows[2]).toContain('x=1500');
  });
});
