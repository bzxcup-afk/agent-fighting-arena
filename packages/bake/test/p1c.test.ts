import { describe, it, expect } from 'vitest';
import type { MoveDef } from '@arena/spec';
import { readRig } from '../src/gltf';
import { bakeMove } from '../src/moves';
import { makeRigGlb, metaFor, swingBy } from './fixtures';

const twoParts: MoveDef = {
  block: 'strike',
  attackParts: [{ from: 'upperArm_R', to: 'foreArm_R', radius: 100 }, { from: 'hand_R', to: 'hand_R_tip', radius: 100 }],
  damage: 60, hitstun: 18, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1,
};

describe('烘焙 parts', () => {
  it('每个攻击圆记下它来自第几个部位', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5H', frames: 30, rot: { upperArm_R: swingBy(90) } }] }));
    const b = bakeMove('5H', twoParts, rig, metaFor([{ name: 'move_5H', frames: 30, markers: { active_start: 14, active_end: 15 } }]), [])!;
    expect(b.parts).toHaveLength(b.hit.length);
    b.parts!.forEach((ps, k) => expect(ps).toHaveLength(b.hit[k]!.length));
    expect(b.parts![0]![0]).toBe(0);
    expect(b.parts![0]!.at(-1)).toBe(1);
    expect(b.parts![0]).toEqual([...b.parts![0]!].sort((x, y) => x - y));
  });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';
import { buildFighter } from '../src/build';

const tmp = mkdtempSync(join(tmpdir(), 'arena-fx-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('构建前校验 fx.json', () => {
  it('骨骼名写错：不启动 Blender，直接报 fx.json 错误', async () => {
    const dir = join(tmp, 'f');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'build.py'), '# empty\n');
    writeFileSync(join(dir, 'moves.json'), JSON.stringify({ specVersion: '0.3', moves: { '5L': { block: 'strike', attackParts: [{ from: 'hand_R', to: 'hand_R_tip', radius: 100 }], damage: 30, hitstun: 15, blockstun: 10, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1 } } }));
    writeFileSync(join(dir, 'fx.json'), JSON.stringify({ specVersion: '0.3', moves: { '5L': { emitters: [{ bone: 'tail', on: 'hit', colors: ['#ffffff', '#000000'], count: 10, lifetime: 10, speed: 100, size: 50, shape: 'point' }] } } }));
    const r = await buildFighter(dir, { blender: join(tmp, 'no-blender.exe'), outDir: join(tmp, 'out') });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('fx.json#moves.5L.emitters.0.bone');
  });
});
