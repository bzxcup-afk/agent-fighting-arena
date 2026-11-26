import type { CompiledFighter } from '@arena/spec';
import { setMode } from './fighter';
import { newInputState } from './input';
import { RULES } from './rules';
import type { Fighter, World } from './types';

export interface WorldOptions { startX?: number }

export const newFighter = (def: CompiledFighter): Fighter => ({
  def, x: 0, y: 0, vx: 0, vy: 0, facing: 1, air: false, airAtk: false, hp: RULES.hp, meter: 0,
  mode: 'stand', t: 0, dur: 0, crouching: false, move: null, mf: 0, contact: false, airDir: 0,
  combo: 0, comboStart: 0, juggle: 0, kd: 'soft', caught: false, parried: false, buff: null, inp: newInputState(),
});

function place(f: Fighter, x: number, facing: 1 | -1): void {
  f.x = x; f.y = 0; f.vx = 0; f.vy = 0; f.facing = facing; f.air = false; f.airAtk = false;
  f.hp = RULES.hp;
  setMode(f, 'stand');
  f.combo = 0; f.comboStart = 0; f.juggle = 0;
  f.buff = null;
  f.inp = newInputState();
}

export function startRound(w: World, n: number): void {
  w.round = n;
  w.timer = RULES.roundFrames;
  w.phase = 'fight';
  w.projectiles = [];
  w.hitstop = 0;
  place(w.fighters[0], -w.startX, 1);
  place(w.fighters[1], w.startX, -1);
}

export function createWorld(p1: CompiledFighter, p2: CompiledFighter, opts: WorldOptions = {}): World {
  const w: World = {
    frame: 0, af: 0, hitstop: 0, startX: opts.startX ?? RULES.startX,
    fighters: [newFighter(p1), newFighter(p2)], projectiles: [],
    round: 0, timer: 0, wins: [0, 0], draws: 0, phase: 'fight', pauseLeft: 0, result: null, events: [],
  };
  startRound(w, 1);
  return w;
}

/** 深拷贝世界（回放快照用）；角色定义只读，共享引用 */
export function cloneWorld(w: World): World {
  const defs = [w.fighters[0].def, w.fighters[1].def] as const;
  const bare = { ...w, fighters: w.fighters.map(f => ({ ...f, def: null })) };
  const c = structuredClone(bare) as unknown as World;
  c.fighters[0].def = defs[0];
  c.fighters[1].def = defs[1];
  return c;
}
