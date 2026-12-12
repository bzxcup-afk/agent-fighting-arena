import { expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BAL_3, ACTIVE_BALANCE, validateFighter, movesFileSchema, moveCost } from '@arena/spec';
import { readRig, frameTime, sampleWorld } from '../../src/gltf';
import { checkVisual } from '../../src/visual';
import { bakeFrames, bakeMove } from '../../src/moves';
import { findBlender, runBlender } from '../../src/blender';
import { RUN_BUILD } from '../../src/build';
import { animMetaSchema } from '../../src/anim';

const json = (dir: string, file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8'));

it('六个标准角色在相同环境双构建，除 GLB 哈希外逐值相同', async () => {
  const base = mkdtempSync(join(tmpdir(), 'arena-v2-'));
  for (const name of ['brass-ram', 'iron-tide', 'paper-crane', 'spar-counter', 'spar-pressure', 'spar-zoner']) {
    const dir = resolve('fighters', name);
    const moves = json(dir, 'moves.json');
    const bal = ['paper-crane', 'spar-zoner'].includes(name) ? BAL_3 : ACTIVE_BALANCE;
    const results = [];
    for (const v of [1, 2]) {
      // runBlender 同步执行，每次构建之间给 Vitest 处理进度回调。
      await setImmediate();
      const out = join(base, name + '-' + v);
      const old = process.env.ARENA_SKELETON;
      try {
        process.env.ARENA_SKELETON = 'arena-humanoid-' + v;
        const run = runBlender(findBlender()!, ['--python', RUN_BUILD, '--', dir, out]);
        expect(run.status, run.stderr + run.stdout).toBe(0);
      } finally {
        if (old === undefined) delete process.env.ARENA_SKELETON;
        else process.env.ARENA_SKELETON = old;
      }
      const rig = await readRig(readFileSync(join(out, 'fighter.glb')));
      const meta = animMetaSchema.parse(json(out, 'anim.json'));
      expect(meta.skeleton).toBe('arena-humanoid-' + v);
      expect(checkVisual(rig, meta), name).toEqual([]);
      // 两个不同的 GLB 必然有不同的内容哈希。此处只比较模拟数据。
      const { frames, errors } = bakeFrames(movesFileSchema.parse(moves), rig, meta, '0'.repeat(64));
      expect(errors, name).toEqual([]);
      expect(validateFighter(moves, frames, bal).errors, name).toEqual([]);
      results.push(frames);
    }
    expect(results[1], name).toEqual(results[0]);
  }
});

it('样板导出后仍满足肩部、跖球和前进锁定约束', async () => {
  const out = mkdtempSync(join(tmpdir(), 'arena-motion-'));
  const run = runBlender(findBlender()!, ['--python', join(import.meta.dirname, '../fixtures/p1b/p1b_motion.py'), '--', out]);
  expect(run.status, run.stderr + run.stdout).toBe(0);
  const rig = await readRig(readFileSync(join(out, 'fighter.glb')));
  const meta = animMetaSchema.parse(json(out, 'anim.json'));
  expect(checkVisual(rig, meta)).toEqual([]);
  const at = (name: string, f: number, bone: string) =>
    sampleWorld(rig, rig.anims.get(name)!, frameTime(f)).pos.get(bone)!;
  for (const side of ['L', 'R']) {
    for (const [action, count] of [['jump', 4], ['landing', 3]] as const) {
      const [x, y] = at(action, 1, 'toe_' + side);
      expect(y).toBeCloseTo(.02, 3);
      for (let f = 2; f <= count; f++) {
        const p = at(action, f, 'toe_' + side);
        expect(Math.hypot(p[0] - x, p[1] - y)).toBeLessThan(.02);
      }
    }
    for (const cycle of [0, 30]) {
      const start = (side === 'L' ? 1 : 16) + cycle;
      const world = (f: number) => at('walk_f', (f - 1) % 30 + 1, 'foot_' + side)[0] + f * .04;
      for (let f = start; f <= start + 15; f++) expect(Math.abs(world(f) - world(start))).toBeLessThan(.02);
    }
  }
  // 在内存中给两段动画套用相同的 5L 定义，避免导出正式角色。
  const def = movesFileSchema.parse(json(resolve('fighters/brass-ram'), 'moves.json')).moves['5L']!;
  const results = ['demo_chain', 'demo_shoulder'].map(name => {
    const anims = new Map(rig.anims).set('move_5L', rig.anims.get(name)!);
    const actions = { ...meta.actions, move_5L: meta.actions[name]! };
    const move = bakeMove('5L', def, { ...rig, anims }, { ...meta, actions }, [])!;
    expect(move.startup).toBe(9);
    return { reach: move.lEff, cost: moveCost('5L', def, move) };
  });
  expect(results[1]!.reach).toBeGreaterThan(results[0]!.reach);
  expect(results[1]!.cost).toBeGreaterThan(results[0]!.cost);
  for (const name of ['demo_chain', 'demo_shoulder']) {
    const reach = (f: number) => at(name, f, 'hand_R_tip')[0];
    for (let f = 1; f < 10; f++) expect(reach(10)).toBeGreaterThan(reach(f));
    expect(reach(12)).toBeCloseTo(reach(10), 4);
  }
});

it('第二批样板的支撑点、有效帧及三套站姿的移动和防御', async () => {
  const out = mkdtempSync(join(tmpdir(), 'arena-styles-'));
  const run = runBlender(findBlender()!, ['--python', join(import.meta.dirname, '../fixtures/p1b/p1b_styles.py'), '--', out]);
  expect(run.status, run.stderr + run.stdout).toBe(0);
  const rig = await readRig(readFileSync(join(out, 'fighter.glb')));
  const meta = animMetaSchema.parse(json(out, 'anim.json'));
  expect(checkVisual(rig, meta)).toEqual([]);
  const at = (name: string, f: number, bone: string) =>
    sampleWorld(rig, rig.anims.get(name)!, frameTime(f)).pos.get(bone)!;
  for (const [name, start, end, tip, sides] of [
    ['demo_pivot', 18, 21, 'foot_R_tip', 'L'], ['demo_drive', 14, 16, 'hand_R_tip', 'LR'],
  ] as const) {
    const action = meta.actions[name]!;
    expect(action.markers).toMatchObject({ active_start: start, active_end: end });
    const reach = (f: number) => at(name, f, tip)[0];
    for (let f = 1; f < start; f++) expect(reach(f), name + f).toBeLessThan(reach(start));
    expect(reach(end)).toBeCloseTo(reach(start), 3);
    for (const side of sides) {
      const bone = 'toe_' + side;
      const p = at(name, 1, bone);
      for (let f = 2; f <= action.end; f++) {
        const q = at(name, f, bone);
        expect(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])).toBeLessThan(.02);
      }
    }
  }
  expect(at('demo_pivot', 18, 'foot_L')[1]).toBeGreaterThan(.12);
  expect(at('demo_drive', 14, 'foot_R')[1]).toBeGreaterThan(.12);
  for (const prefix of ['', 'kicker_', 'sway_']) {
    const lead = prefix === 'kicker_' ? 'R' : 'L';
    for (const mode of ['idle', 'walk_f', 'walk_b', 'block_stand', 'block_crouch']) {
      const name = prefix + mode;
      const length = meta.actions[name]!.end;
      const step = mode === 'walk_f' ? .04 : mode === 'walk_b' ? -.032 : 0;
      for (const side of ['L', 'R']) {
        const split = Math.floor(length / 2);
        const begin = step && side !== lead ? split : 0;
        const end = step && side === lead ? split : length;
        const pos = (i: number) => at(name, i % length + 1, 'foot_' + side);
        const p = pos(begin);
        for (let i = begin; i <= end; i++) {
          const q = pos(i);
          expect(Math.hypot(q[0] - p[0] + (i - begin) * step, q[1] - .1), name).toBeLessThan(.02);
        }
      }
    }
    const height = (mode: string) => at(prefix + mode, 1, 'pelvis')[1];
    expect(height('block_crouch')).toBeLessThan(height('block_stand') - .15);
  }
});
