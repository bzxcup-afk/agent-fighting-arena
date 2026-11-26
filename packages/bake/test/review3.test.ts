import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import type { MoveDef, ValidationError } from '@arena/spec';
import { buildFighter } from '../src/build';
import { readRig } from '../src/gltf';
import { bakeMove } from '../src/moves';
import { IDENTITY_Q } from '../src/math';
import { makeRigGlb, metaFor, SWING } from './fixtures';

const tmp = mkdtempSync(join(tmpdir(), 'arena-r3-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const NO_BLENDER = join(tmp, 'no-such-blender.exe');
const MOVES = JSON.stringify({ specVersion: '0.3', moves: { '5L': { block: 'strike', attackParts: [{ from: 'hand_R', to: 'hand_R_tip', radius: 100 }], damage: 30, hitstun: 15, blockstun: 10, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1 } } });
function fighterDir(name: string): string {
  const dir = join(tmp, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'build.py'), '# empty\n');
  writeFileSync(join(dir, 'moves.json'), MOVES);
  return dir;
}

describe('第三轮评审 1：输出目录不能波及源码', () => {
  it('outDir 等于角色目录时拒绝构建，源码不被删除', async () => {
    const dir = fighterDir('same');
    const r = await buildFighter(dir, { blender: NO_BLENDER, outDir: dir });
    expect(r.errors[0]!.path).toBe('outDir');
    expect(existsSync(join(dir, 'build.py'))).toBe(true);
    expect(existsSync(join(dir, 'moves.json'))).toBe(true);
  });
  it('outDir 是角色目录的上级目录时拒绝构建', async () => {
    const dir = fighterDir('child');
    const r = await buildFighter(dir, { blender: NO_BLENDER, outDir: tmp });
    expect(r.errors[0]!.path).toBe('outDir');
    expect(existsSync(join(dir, 'build.py'))).toBe(true);
  });
  it('只清理已知构建产物，输出目录里的其他文件保留', async () => {
    const dir = fighterDir('known');
    const out = join(tmp, 'known-out');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'keep.txt'), 'mine');
    writeFileSync(join(out, 'frames.json'), 'stale');
    await buildFighter(dir, { blender: NO_BLENDER, outDir: out });
    expect(existsSync(join(out, 'keep.txt'))).toBe(true);
    expect(existsSync(join(out, 'frames.json'))).toBe(false);
  });
});

describe('第三轮评审 5：Blender 启动失败要保留诊断信息', () => {
  it('可执行文件不存在时报 blender 错误，并带上启动错误', async () => {
    const r = await buildFighter(fighterDir('nobin'), { blender: NO_BLENDER, outDir: join(tmp, 'nobin-out') });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('blender');
    expect(String(r.errors[0]!.actual)).toMatch(/ENOENT|退出码/);
  });
});

const jab: MoveDef = { block: 'strike', attackParts: [{ from: 'hand_R', to: 'hand_R_tip', radius: 100 }], damage: 40, hitstun: 16, blockstun: 12, guard: 'mid', knockdown: 'none', pushback: 300, juggle: 1 };

describe('第三轮评审 2：前摇中途的蓄力也要算', () => {
  it('第 10 帧摆到 90°、第 20 帧回到原位：转角仍约 90°', async () => {
    const rot = (f: number) => (f <= 10 ? SWING((90 * (f - 1)) / 9) : f >= 20 ? IDENTITY_Q : SWING((90 * (20 - f)) / 10));
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5L', frames: 40, rot: { upperArm_R: rot } }] }));
    const b = bakeMove('5L', jab, rig, metaFor([{ name: 'move_5L', frames: 40, markers: { active_start: 21, active_end: 23 } }]), [])!;
    expect(b.startup).toBe(20);
    expect(b.windup.angleDeg).toBeGreaterThan(85);
    expect(b.windup.travel).toBeGreaterThan(900);
  });
});

describe('第三轮评审 3：飞行道具从根骨 pelvis 生成', () => {
  it('不抛异常，正常烘焙出生成点', async () => {
    const proj = { block: 'projectile', attackParts: [], damage: 60, hitstun: 18, blockstun: 14, guard: 'mid', knockdown: 'none', pushback: 400, juggle: 1,
      projectile: { speed: 60, radius: 150, lifetime: 90, hits: 1, from: 'pelvis' } } as MoveDef;
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5SP', frames: 28 }] }));
    const errors: ValidationError[] = [];
    let b: ReturnType<typeof bakeMove> = null;
    expect(() => { b = bakeMove('5SP', proj, rig, metaFor([{ name: 'move_5SP', frames: 28, markers: { active_start: 12, active_end: 13, spawn: 12 } }]), errors); }).not.toThrow();
    expect(errors).toEqual([]);
    expect(b!.spawn).toEqual({ frame: 12, x: 0, y: 950 });
  });
});

describe('第三轮评审 3b：生成挂点写错时错误定位到 projectile.from', () => {
  it('不存在的生成挂点报 moves.json#moves.5SP.projectile.from', async () => {
    const proj = { block: 'projectile', attackParts: [], damage: 60, hitstun: 18, blockstun: 14, guard: 'mid', knockdown: 'none', pushback: 400, juggle: 1,
      projectile: { speed: 60, radius: 150, lifetime: 90, hits: 1, from: 'claw' } } as MoveDef;
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5SP', frames: 28 }] }));
    const errors: ValidationError[] = [];
    expect(bakeMove('5SP', proj, rig, metaFor([{ name: 'move_5SP', frames: 28, markers: { active_start: 12, active_end: 13, spawn: 12 } }]), errors)).toBeNull();
    expect(errors[0]).toMatchObject({ path: 'moves.json#moves.5SP.projectile.from', actual: 'claw' });
  });
});
