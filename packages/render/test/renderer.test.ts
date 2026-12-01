import { afterEach, describe, it, expect } from 'vitest';
import { Matrix, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { createWorld } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { commonActions, makeRigGlb, swingBy } from '@arena/bake/testing';
import { ArenaRenderer, sparkAt } from '../src/arena-renderer';
import { loadFighterAsset } from '../src/fighter-view';
import { snapPositions } from '../src/loop';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; });

async function setup() {
  engine = new NullEngine({ renderWidth: 1280, renderHeight: 720, textureSize: 512, deterministicLockstep: false, lockstepMaxSteps: 1 });
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const glb = await makeRigGlb({ actions: [...commonActions(4), { name: 'move_5L', frames: 30, rot: { upperArm_R: swingBy(90, 20) } }] });
  const asset = await loadFighterAsset(scene, glb);
  const r = new ArenaRenderer(scene, [asset, asset], { effects: false });
  const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
  return { scene, r, w };
}

function screenX(scene: Scene, r: ArenaRenderer, p: Vector3): number {
  const cam = r.camera;
  const vp = cam.viewport.toGlobal(1280, 720);
  const m = cam.getViewMatrix(true).multiply(cam.getProjectionMatrix(true));
  return Vector3.Project(p, Matrix.Identity(), m, vp).x;
}

describe('ArenaRenderer', () => {
  it('角色放在模拟位置（米），P2 朝左', async () => {
    const { r, w } = await setup();
    r.render(w, null, 0);
    expect(r.views[0].root.position.x).toBeCloseTo(-1.5);
    expect(r.views[1].root.position.x).toBeCloseTo(1.5);
    expect(r.views[0].root.rotation.y).toBe(0);
    expect(r.views[1].root.rotation.y).toBeCloseTo(Math.PI);
  });

  it('P1 在屏幕左半边、P2 在右半边（屏幕右 = 模拟 +x）', async () => {
    const { scene, r, w } = await setup();
    r.reset();
    r.render(w, null, 0);
    const x1 = screenX(scene, r, r.views[0].root.getAbsolutePosition());
    const x2 = screenX(scene, r, r.views[1].root.getAbsolutePosition());
    expect(x1).toBeLessThan(640);
    expect(x2).toBeGreaterThan(640);
  });

  it('飞行道具显示成球，消失后隐藏', async () => {
    const { r, w } = await setup();
    w.projectiles.push({ owner: 0, slot: '5SP', x: 500, y: 1200, vx: 60, r: 150, life: 50, hits: 1, cooldown: 0 });
    r.render(w, null, 0);
    const on = r.projectiles.meshes.filter(m => m.isEnabled());
    expect(on).toHaveLength(1);
    expect(on[0]!.position.x).toBeCloseTo(0.5);
    w.projectiles = [];
    r.render(w, null, 0);
    expect(r.projectiles.meshes.filter(m => m.isEnabled())).toHaveLength(0);
  });

  it('打开调试层时生成线框，关掉后移除', async () => {
    const { r, w } = await setup();
    r.debug = true;
    r.render(w, null, 0);
    expect(r.debugView.mesh).not.toBeNull();
    expect(r.debugView.mesh!.getTotalVertices()).toBeGreaterThan(0);
    r.debug = false;
    r.render(w, null, 0);
    expect(r.debugView.mesh).toBeNull();
  });

  it('插值时调试框跟着角色网格走，不领先一帧', async () => {
    const { r, w } = await setup();
    const prev = snapPositions(w);
    w.fighters[0].x += 400; // 突进一帧的最大位移
    r.debug = true;
    r.render(w, prev, 0.25);
    const hurt = r.debugView.shapes.find(s => s.kind === 'hurt' && s.side === 0)!;
    if (!('box' in hurt)) throw new Error('受击框应该是矩形');
    expect((hurt.box.x0 + hurt.box.x1) / 2).toBeCloseTo(r.views[0].root.position.x * 1000, 3);
    const proj = r.debugView.shapes.filter(s => s.kind === 'proj');
    expect(proj).toHaveLength(0);
  });

  it('火花放在防守方网格的显示位置上', async () => {
    const { r, w } = await setup();
    const prev = snapPositions(w);
    w.fighters[1].x -= 400;
    w.events = [{ type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: false, combo: 1 }];
    r.onStep(w);
    r.render(w, prev, 0.5);
    expect(r.lastSparks).toEqual([{ kind: 'hit', x: 1300, y: 1100 }]);
  });

  it('打击停顿期间镜头横向抖动', async () => {
    const { r, w } = await setup();
    r.reset();
    r.render(w, null, 0);
    const still = r.camera.position.x;
    w.hitstop = 8;
    w.frame = 1;
    r.render(w, null, 0);
    expect(r.camera.position.x).not.toBeCloseTo(still, 4);
  });

  it('onStep 在没有粒子的环境里也不抛异常', async () => {
    const { r, w } = await setup();
    w.events = [{ type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: false, combo: 1 }];
    expect(() => r.onStep(w)).not.toThrow();
  });
});

describe('sparkAt', () => {
  it('命中火花在防守方身上、离地 1100 u', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    expect(sparkAt(w, { type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: false, combo: 1 })).toEqual({ kind: 'hit', x: 1500, y: 1100 });
    expect(sparkAt(w, { type: 'block', attacker: 1, slot: '5L', chip: 0 })).toEqual({ kind: 'block', x: -1500, y: 1100 });
    expect(sparkAt(w, { type: 'throw_tech' })).toBeNull();
  });

  it('投技：举起末尾被投方升到投方头顶之上；飞行结束回到模拟位置；高个子投方举得更高', async () => {
    const { r, w } = await setup();
    const [a, b] = w.fighters;
    a.mode = 'throw'; a.mf = 6; a.facing = 1;
    b.mode = 'thrown'; b.t = 7; b.dur = 7; b.facing = -1;
    r.render(w, null, 0);
    const held = r.views[1].worldPos('head_tip');
    expect(held.y).toBeGreaterThan(r.views[0].worldPos('head_tip').y);
    // 投方变高 1.2 倍：举起点跟着升高
    r.views[0].root.scaling.setAll(1.2);
    r.render(w, null, 0);
    expect(r.views[1].worldPos('head_tip').y).toBeGreaterThan(held.y + 0.1);
    r.views[0].root.scaling.setAll(1);
    // 飞行阶段接近末尾：偏移很小；超过 FLIGHT_FRAMES：完全回到模拟位置
    a.mode = 'recover'; a.t = 17; a.dur = 20;
    b.mode = 'knockdown'; b.kd = 'hard'; b.t = 17; b.dur = 40;
    r.render(w, null, 0);
    expect(Math.abs(r.views[1].root.position.x - b.x / 1000)).toBeLessThan(0.05);
    b.t = 30; a.t = 30;
    r.render(w, null, 0);
    expect(r.views[1].root.position.x).toBeCloseTo(b.x / 1000, 5);
    expect(r.views[1].root.position.y).toBeCloseTo(0, 5);
  });
  it('拖动：同一个 World 渲染两次，姿态相同', async () => {
    const { r, w } = await setup();
    const [a, b] = w.fighters;
    a.mode = 'throw'; a.mf = 6; b.mode = 'thrown'; b.t = 4; b.dur = 7;
    r.render(w, null, 0);
    const p1 = r.views[1].root.position.clone();
    r.render(w, null, 0);
    expect(r.views[1].root.position.equals(p1)).toBe(true);
  });
});
