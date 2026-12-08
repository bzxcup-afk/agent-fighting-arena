import { afterEach, describe, it, expect } from 'vitest';
import { NullEngine, Scene } from '@babylonjs/core';
import { createWorld, startMove } from '@arena/sim';
import { makeTestFighter, EXTRA_MOVES } from '@arena/spec/testing';
import type { FxFile } from '@arena/spec';
import { commonActions, makeRigGlb } from '@arena/bake/testing';
import { fxCues, movePhase } from '../src/fx';
import { FxView } from '../src/fx-view';
import { Vector3 } from '@babylonjs/core';
import { ArenaRenderer, sparkAt } from '../src/arena-renderer';
import { loadFighterAsset } from '../src/fighter-view';

const FX: FxFile = {
  specVersion: '0.3',
  moves: {
    '5H': {
      emitters: [
        { bone: 'hand_R', on: ['active'], colors: ['#ffffff', '#ff8800'], count: 50, lifetime: 20, speed: 1000, size: 60, shape: 'sphere' },
        { bone: 'hand_R', on: ['hit'], colors: ['#ffff00', '#ff0000'], count: 30, lifetime: 10, speed: 2000, size: 40, shape: 'point' },
      ],
      trail: { bone: 'hand_R', color: '#88ccff', width: 80, length: 10 },
    },
  },
};
const W = () => createWorld(makeTestFighter('a'), makeTestFighter('b', { '6SP': EXTRA_MOVES.teleportBehind }));

describe('movePhase / fxCues', () => {
  it('按招式阶段给出持续发射和拖尾', () => {
    const w = W();
    const f = w.fighters[0];
    const m = f.def.moves['5H']!;
    startMove(f, '5H');
    expect(movePhase(f)).toBe('startup');
    expect(fxCues(w, [FX, null])).toEqual({ streams: [], bursts: [], trails: [] });
    f.mf = m.startup + 1;
    expect(movePhase(f)).toBe('active');
    expect(fxCues(w, [FX, null])).toEqual({ streams: [{ side: 0, slot: '5H', index: 0 }], bursts: [], trails: [{ side: 0, slot: '5H' }] });
    f.mf = m.startup + m.active + 1;
    expect(movePhase(f)).toBe('recovery');
    expect(fxCues(w, [FX, null]).streams).toEqual([]);
  });
  it('lead：生效前 lead 帧就出拖尾，再早不出', () => {
    const FX2: FxFile = { ...FX, moves: { '5H': { ...FX.moves['5H']!, trail: { ...FX.moves['5H']!.trail!, lead: 2 } } } };
    const w = W();
    const f = w.fighters[0];
    startMove(f, '5H');
    const su = f.def.moves['5H']!.startup;
    f.mf = su - 1;
    expect(fxCues(w, [FX2, null]).trails).toEqual([{ side: 0, slot: '5H' }]);
    f.mf = su - 2;
    expect(fxCues(w, [FX2, null]).trails).toEqual([]);
  });
  it('命中事件触发攻方这一招的 hit 发射器；别人的事件不触发', () => {
    const w = W();
    w.events = [{ type: 'hit', attacker: 0, slot: '5H', damage: 100, counter: false, combo: 1 }];
    expect(fxCues(w, [FX, null]).bursts).toEqual([{ side: 0, slot: '5H', index: 1 }]);
    w.events = [{ type: 'hit', attacker: 1, slot: '5H', damage: 100, counter: false, combo: 1 }];
    expect(fxCues(w, [FX, null]).bursts).toEqual([]);
  });
  it('没有 fx.json 时什么都不发', () => {
    const w = W();
    startMove(w.fighters[0], '5H');
    w.fighters[0].mf = w.fighters[0].def.moves['5H']!.startup + 1;
    expect(fxCues(w, [null, null])).toEqual({ streams: [], bursts: [], trails: [] });
  });
});

describe('sparkAt：当身火花', () => {
  it('放在当身方身上', () => {
    const w = W();
    expect(sparkAt(w, { type: 'counter_catch', side: 1, slot: '5SP' })).toEqual({ kind: 'catch', x: 1500, y: 1100 });
  });
});

describe('FxView 刀光', () => {
  it('命中停顿期间不推进刀光，免得色带塌缩', () => {
    const engine = new NullEngine();
    try {
      const scene = new Scene(engine);
      const FXR: FxFile = { specVersion: '0.3', moves: { '5H': { trail: { bone: 'hand_R', to: 'hand_L', color: '#88ccff', width: 80, length: 10 } } } };
      let n = 0;
      const view = { node: () => ({}), worldPos: () => new Vector3(n++, 0, 0) } as never;
      const fv = new FxView(scene, [view, view], [FXR, null]);
      const w = W();
      const f = w.fighters[0];
      startMove(f, '5H');
      f.mf = f.def.moves['5H']!.startup + 1;
      w.frame = 10;
      fv.update(w);
      fv.update(w);
      const ribbon = () => [...(fv as unknown as { trails: Map<string, { ribbon: { count: number } }> }).trails.values()][0]!.ribbon.count;
      expect(ribbon()).toBe(1);
      w.frame = 11;
      fv.update(w);
      expect(ribbon()).toBe(2);
      w.hitstop = 5;
      for (let i = 0; i < 4; i++) { w.frame++; fv.update(w); }
      expect(ribbon()).toBe(2);
      w.hitstop = 0;
      w.frame++;
      fv.update(w);
      expect(ribbon()).toBe(3);
    } finally { engine.dispose(); }
  });
});

describe('ArenaRenderer 带特效配置（NullEngine）', () => {
  let engine: NullEngine | null = null;
  afterEach(() => { engine?.dispose(); engine = null; });
  it('带 fx 与 onDanger 构造、渲染、处理事件都不抛异常，危险信号会回调', async () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const asset = await loadFighterAsset(scene, await makeRigGlb({ actions: commonActions(4) }));
    const dangers: number[] = [];
    const r = new ArenaRenderer(scene, [asset, asset], { effects: false, fx: [FX, null], onDanger: s => dangers.push(s) });
    const w = W();
    r.render(w, null, 0);
    w.events = [{ type: 'danger', side: 1, slot: '2SP' }, { type: 'counter_catch', side: 0, slot: '5SP' }];
    expect(() => r.onStep(w)).not.toThrow();
    expect(dangers).toEqual([1]);
  });
});
