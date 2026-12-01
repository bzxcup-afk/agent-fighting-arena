// packages/ai-runtime/test/observe-throw.test.ts
import { describe, it, expect } from 'vitest';
import { createWorld, step, type World } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { fighterObs, ObsHistory, REACTION_DELAY } from '../src/index';

const IN = (dir = 5, ...b: ('L' | 'H' | 'SP' | 'G')[]) => ({ dir, buttons: b.reduce((m, k) => m | { L: 1, H: 2, SP: 4, G: 8 }[k], 0) });
const N = IN();

/** P1 在 450 u 处投 P2；逐帧记录 P2 的真实状态与观测到的自己 */
function throwTrace(p2: ReturnType<typeof IN> | ((w: World) => ReturnType<typeof IN>) = N, frames = 30) {
  const w = createWorld(makeTestFighter('a'), makeTestFighter('b'), { startX: 450 });
  const h = new ObsHistory(REACTION_DELAY);
  h.push(w);
  const rows: { real: string; shown: string; move: unknown; phase: unknown; opp: string }[] = [];
  for (let i = 0; i < frames; i++) {
    step(w, [i === 0 ? IN(5, 'G') : N, typeof p2 === 'function' ? p2(w) : p2]);
    h.push(w);
    const o = h.observe(w, 1);
    rows.push({ real: w.fighters[1].mode, shown: o.self.mode, move: o.self.move, phase: o.self.phase, opp: h.observe(w, 0).self.mode });
  }
  return { w, h, rows };
}

describe('读招拆投：被抓时自己的状态按观测延迟给出', () => {
  it('被投（thrown）的每一帧，自己看到的 mode 都不是 thrown；窗口里至少有 5 帧', () => {
    const { rows } = throwTrace();
    const thrown = rows.filter(r => r.real === 'thrown');
    expect(thrown.length).toBeGreaterThanOrEqual(5);
    for (const r of thrown) expect(r.shown).not.toBe('thrown');
  });
  it('看到的状态自洽：mode 是 attack 时才有招式，否则 move 为 null', () => {
    const { rows } = throwTrace();
    for (const r of rows.filter(x => x.real === 'thrown')) {
      if (r.shown === 'attack') expect(r.move).not.toBeNull();
      else expect(r.move).toBeNull();
    }
  });
  it('投成立后的硬倒地（knockdown）按真实状态给出：窗口已经关了，信息不再有用', () => {
    const { rows } = throwTrace();
    const kd = rows.filter(r => r.real === 'knockdown');
    expect(kd.length).toBeGreaterThan(0);
    for (const r of kd) expect(r.shown).toBe('knockdown');
  });
  it('其他状态不受影响：对投、受击、防御的 mode 与真实状态一致；对手（投方）的 mode 不变', () => {
    const { rows } = throwTrace();
    for (const r of rows.filter(x => x.real !== 'thrown')) expect(r.shown).toBe(r.real);
    expect(rows.some(r => r.opp === 'throw')).toBe(true); // P1 自己看自己：当前帧
  });
  it('回合刚开始、没有历史时被投：不泄漏 thrown，回落成 stand', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'), { startX: 450 });
    const h = new ObsHistory(REACTION_DELAY); // 一帧都没 push
    w.fighters[1].mode = 'thrown'; w.fighters[1].t = 2; w.fighters[1].dur = 7;
    const o = h.observe(w, 1);
    expect(o.self).toMatchObject({ mode: 'stand', move: null, phase: null, phaseFrame: 0, crouching: false });
  });
  it('终审：被抓时若 D 帧前在出招（或出投），看到的是那时的招式、阶段和阶段内帧号（与快照逐项一致）', () => {
    for (const [mode, move, phase] of [['attack', '5L', 'startup'], ['throw', 'throw', 'startup']] as const) {
      const w = createWorld(makeTestFighter('a'), makeTestFighter('b'), { startX: 450 });
      const h = new ObsHistory(REACTION_DELAY);
      const f = w.fighters[1];
      const snaps: ReturnType<typeof fighterObs>[] = [];
      for (let k = 0; k <= REACTION_DELAY; k++) { // 连续 D+1 帧在出招 / 出投：第 k 帧 mf = 1 + k
        Object.assign(f, { mode, move: mode === 'attack' ? '5L' : null, mf: 1 + k, t: k });
        h.push(w);
        snaps.push(fighterObs(f));
      }
      Object.assign(f, { mode: 'thrown', move: null, mf: 0, t: 3, dur: 7 }); // 此刻被抓
      const past = snaps[0]!; // D 帧之前
      expect(past).toMatchObject({ mode, move, phase });
      const o = h.observe(w, 1).self;
      expect({ mode: o.mode, move: o.move, phase: o.phase, phaseFrame: o.phaseFrame, crouching: o.crouching })
        .toEqual({ mode: past.mode, move: past.move, phase: past.phase, phaseFrame: past.phaseFrame, crouching: past.crouching });
    }
  });
  it('拆投仍然成立：P2 先预判按一次 G（自己出投），被抓后窗口内再按一次 G，就拆掉；不按就吃投', () => {
    const run = (second: number): boolean => {
      const w = createWorld(makeTestFighter('a'), makeTestFighter('b'), { startX: 400 });
      let teched = false;
      for (let i = 0; i < 25; i++) {
        step(w, [i === 0 ? IN(5, 'G') : N, i === 2 || i === second ? IN(5, 'G') : N]);
        if (w.events.some(e => e.type === 'throw_tech')) teched = true;
      }
      return teched;
    };
    expect(run(-1)).toBe(false); // 只预判按一次 G（出投，被抓）拆不掉：那一下 G 已经被自己的出投消耗了
    const winners = Array.from({ length: 14 }, (_, k) => k + 3).filter(run);
    expect(winners.length).toBeGreaterThan(0); // 窗口内补按的那一下能拆
    expect(Math.max(...winners)).toBeLessThanOrEqual(12); // 窗口只有 7 帧：补按得太晚就拆不掉
    expect(throwTrace(N, 20).w.fighters[1].hp).toBeLessThan(1000);
  });
});
