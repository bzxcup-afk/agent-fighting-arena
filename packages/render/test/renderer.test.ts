import { afterEach, describe, it, expect } from 'vitest';
import { Matrix, MeshBuilder, NullEngine, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { NEUTRAL, RULES, step, createWorld, hurtBox, moveOf, startMove, toWorld } from '@arena/sim';
import { makeTestFighter } from '@arena/spec/testing';
import { commonActions, makeRigGlb, swingBy } from '@arena/bake/testing';
import { IMPACT } from '../src/presentation';
import type { FxFile } from '@arena/spec';
import { ArenaRenderer, contactPoint, sparkAt } from '../src/arena-renderer';
import { ProjectileView } from '../src/effects';
import { loadFighterAsset } from '../src/fighter-view';
import { LOOKS } from '../src/look';
import { snapPositions } from '../src/loop';
import { SoundFx, type SoundCue } from '../src/sound';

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
  it('终局独立播放倒地、胜利和推镜，暂停不走帧，重置后可重播', async () => {
    const { r, w } = await setup();
    w.wins[0] = RULES.winsNeeded - 1;
    w.fighters[1].hp = 0;
    step(w, [NEUTRAL, NEUTRAL]);
    expect(w.phase).toBe('matchEnd');
    w.fighters[1].y = 1000;
    const before = JSON.stringify(w);
    r.reset(w);
    r.onStep(w);
    const dist = r.camera.position.z;
    for (let i = 0; i < 30; i++) r.advanceOutro(w);
    r.render(w, null, 1);
    expect(r.camera.position.z).toBeLessThan(dist);
    const y = r.views[1].root.position.y;
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(1);
    r.render(w, null, 1, 0);
    expect(r.views[1].root.position.y).toBe(y);
    expect(r.announcingKO).toBe(true);
    for (let i = 0; i < 90; i++) r.advanceOutro(w);
    r.render(w, null, 1);
    expect(r.outroDone).toBe(true);
    expect(r.announcingKO).toBe(false);
    expect(r.views[1].root.position.y).toBe(0);
    expect(JSON.stringify(w)).toBe(before);
    r.reset(w);
    expect(r.outroDone).toBe(false);
    r.render(w, null, 1);
    expect(r.views[1].root.position.y).toBe(1);
  });

  it('局间用原有停顿播放动作，时间到不推 KO 镜头', async () => {
    const { r, w } = await setup();
    w.timer = 1;
    w.fighters[1].hp--;
    step(w, [NEUTRAL, NEUTRAL]);
    expect(w.phase).toBe('roundEnd');
    w.fighters[1].y = 1000;
    r.reset(w);
    const dist = r.camera.position.z;
    for (let i = 0; i < 35; i++) {
      step(w, [NEUTRAL, NEUTRAL]);
      r.onStep(w);
      r.render(w, null, 1);
    }
    expect(r.camera.position.z).toBeCloseTo(dist);
    expect(r.views[1].root.position.y).toBe(0);
    expect(w.fighters[1].t).toBe(0);
  });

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
    expect(r.lastSparks).toEqual([{ kind: 'hit', x: 1300, y: 1100, power: 0.6 }]); // 伤害 30 → 强度下限 0.6
  });

  it('打击停顿期间镜头横向抖动', async () => {
    const { r, w } = await setup();
    r.reset();
    r.render(w, null, 0);
    const still = r.camera.position.x;
    w.hitstop = 8;
    w.frame = 1;
    w.events = [{ type: 'hit', attacker: 0, slot: '5H', damage: 120, counter: false, combo: 1 }];
    r.onStep(w);
    r.render(w, null, 0);
    expect(r.camera.position.x).not.toBeCloseTo(still, 4);
  });

  it('reset 取消两边角色正在进行的动作混合', async () => {
    const { r, w } = await setup();
    for (const v of r.views) { v.show({ group: 'move_5L', frame: 29 }); v.show({ group: 'idle', frame: 1 }); }
    expect(r.views.every(v => v.blending)).toBe(true);
    r.reset(w);
    expect(r.views.map(v => v.blending)).toEqual([false, false]);
  });

  it('刀光（trail.to）随模拟帧增长，reset 后场景里没有 ribbon_ 网格', async () => {
    const { scene, w } = await setup();
    const fx: FxFile = { specVersion: '0.3', moves: { '5H': { trail: { bone: 'hand_R', to: 'upperArm_R', color: '#88ccff', width: 80, length: 6 } } } };
    const glb = await makeRigGlb({ actions: commonActions(4) });
    const asset = await loadFighterAsset(scene, glb);
    const r = new ArenaRenderer(scene, [asset, asset], { effects: false, fx: [fx, null] });
    startMove(w.fighters[0], '5H');
    w.fighters[0].mf = w.fighters[0].def.moves['5H']!.startup + 1;
    r.render(w, null, 0);
    expect(scene.meshes.filter(m => m.name.startsWith('ribbon_'))).toHaveLength(1);
    const count = () => (r as any).fxView.trails.get('0:5H').ribbon.count as number;
    const c1 = count();
    r.render(w, null, 0);
    r.render(w, null, 0);
    expect(count()).toBe(c1);
    w.frame += 1;
    r.render(w, null, 0);
    expect(count()).toBe(c1 + 1);
    r.reset(w);
    expect(scene.meshes.filter(m => m.name.startsWith('ribbon_'))).toHaveLength(0);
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

  it('有命中细节时火花落在攻击圆与受击框的接触点', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    const [a, b] = w.fighters;
    a.x = 900; a.mode = 'attack'; a.move = '5L';
    const m = moveOf(a)!;
    a.mf = m.startup + 1;
    const e = { type: 'hit' as const, attacker: 0 as const, slot: '5L' as const, damage: 30, counter: false, combo: 1,
      detail: { mf: a.mf, circle: 0, via: 'box' as const, projectile: false } };
    const c = toWorld(a, m.hit[0]![0]!);
    const box = hurtBox(b)!;
    const want = { x: Math.min(Math.max(c.x, box.x0), box.x1), y: Math.min(Math.max(c.y, box.y0), box.y1) };
    expect(contactPoint(w, e)).toEqual(want);
    expect(sparkAt(w, e)).toEqual({ kind: 'hit', ...want });
  });

  it('碰到受击延伸圆（via ext）时用攻击圆圆心', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    const a = w.fighters[0];
    a.mode = 'attack'; a.move = '5L';
    const m = moveOf(a)!;
    a.mf = m.startup + 1;
    const c = toWorld(a, m.hit[0]![0]!);
    expect(contactPoint(w, { type: 'block', attacker: 0, slot: '5L', chip: 0, detail: { mf: a.mf, circle: 0, via: 'ext', projectile: false } }))
      .toEqual({ x: c.x, y: c.y });
  });

  it('飞行道具、投、没有细节、圆号越界时回退到防守方身上', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    const a = w.fighters[0];
    a.mode = 'attack'; a.move = '5L'; a.mf = moveOf(a)!.startup + 1;
    const base = { type: 'hit' as const, attacker: 0 as const, slot: '5L' as const, damage: 30, counter: false, combo: 1 };
    expect(contactPoint(w, { ...base, detail: { mf: a.mf, circle: -1, via: 'box', projectile: true } })).toBeNull();
    expect(contactPoint(w, { ...base, detail: { mf: a.mf, circle: 9, via: 'box', projectile: false } })).toBeNull();
    expect(contactPoint(w, { ...base, slot: 'throw' })).toBeNull();
    expect(sparkAt(w, { ...base, detail: { mf: a.mf, circle: -1, via: 'box', projectile: true } })).toEqual({ kind: 'hit', x: 1500, y: 1100 });
    a.move = '5H'; // 招式已经换了：不按旧槽位查圆
    expect(contactPoint(w, { ...base, detail: { mf: a.mf, circle: 0, via: 'box', projectile: false } })).toBeNull();
  });

  it('反击命中用 counter 火花', () => {
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    expect(sparkAt(w, { type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: true, combo: 1 })!.kind).toBe('counter');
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

  it('命中火花带强度（按伤害）；命中的防守方闪白；投技飞行结束放一次尘土', async () => {
    const { r, w } = await setup();
    w.events.push({ type: 'hit', attacker: 0, slot: '5L', damage: 200, counter: false, combo: 1 });
    r.onStep(w);
    r.render(w, null, 0);
    expect(r.lastSparks[0]).toMatchObject({ kind: 'hit', power: 2 });
    expect(r.views[1].root.getChildMeshes().some(m => m.renderOverlay)).toBe(true);
    w.events = [];
    for (let i = 0; i < 4; i++) { w.frame++; r.onStep(w); r.render(w, null, 0); }
    expect(r.views[1].root.getChildMeshes().every(m => !m.renderOverlay)).toBe(true);
    // 投技：先渲染飞行阶段，再渲染飞行结束的那一帧
    w.events = [];
    const [a, b] = w.fighters;
    a.mode = 'recover'; a.t = 17; a.dur = 20; b.mode = 'knockdown'; b.kd = 'hard'; b.t = 17; b.dur = 40;
    w.frame++; r.onStep(w); r.render(w, null, 0);
    expect(r.lastSparks.some(s => s.kind === 'slam')).toBe(false);
    a.t = 18; b.t = 18;
    w.frame++; r.onStep(w);
    r.render(w, null, 0);
    expect(r.lastSparks.filter(s => s.kind === 'slam')).toHaveLength(1);
    r.render(w, null, 0);
    expect(r.lastSparks.some(s => s.kind === 'slam')).toBe(false);
  });
  it('KO 特写：输家进入 ko 后镜头靠近', async () => {
    const { r, w } = await setup();
    r.reset(w);
    for (let i = 0; i < 40; i++) r.render(w, null, 0);
    const far = r.camera.position.z;
    w.fighters[1].mode = 'ko'; w.fighters[1].t = 30;
    for (let i = 0; i < 60; i++) r.render(w, null, 0);
    expect(r.camera.position.z).toBeLessThan(far * 0.85);
  });

  it('两个角色脚下各有颜色圆环，跟着角色走，颜色不同', async () => {
    const { r, w } = await setup();
    r.render(w, null, 0);
    const [d0, d1] = r.markers.discs;
    expect(d0!.position.x).toBeCloseTo(w.fighters[0].x / 1000, 5);
    expect(d1!.position.x).toBeCloseTo(w.fighters[1].x / 1000, 5);
    expect(d0!.position.y).toBeLessThan(0.05);
    const c = (d: typeof d0) => (d!.material as unknown as { emissiveColor: { r: number; b: number } }).emissiveColor;
    expect(c(d0).r).toBeGreaterThan(c(d0).b);
    expect(c(d1).b).toBeGreaterThan(c(d1).r);
    w.fighters[0].x = -800;
    r.render(w, null, 0);
    expect(d0!.position.x).toBeCloseTo(-0.8, 5);
  });

  it('终审：缺少 chest / head_tip 的角色被投时不抛错（姿态层跳过投技姿态）', async () => {
    engine?.dispose();
    engine = new NullEngine({ renderWidth: 1280, renderHeight: 720, textureSize: 512, deterministicLockstep: false, lockstepMaxSteps: 1 });
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const glb = await makeRigGlb({ actions: commonActions(4), skipBones: ['chest', 'head_tip'] });
    const asset = await loadFighterAsset(scene, glb);
    const r = new ArenaRenderer(scene, [asset, asset], { effects: false });
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    w.fighters[0].mode = 'throw'; w.fighters[0].mf = 6;
    w.fighters[1].mode = 'thrown'; w.fighters[1].t = 4; w.fighters[1].dur = 7;
    expect(() => r.render(w, null, 0)).not.toThrow();
    expect(r.views[1].root.position.x).toBeCloseTo(w.fighters[1].x / 1000, 5);
  });
  it('终审：reset 清掉上一段的瞬时状态，拖动后不会在无关帧放尘土', async () => {
    const { r, w } = await setup();
    const [a, b] = w.fighters;
    a.mode = 'recover'; a.t = 17; a.dur = 20; b.mode = 'knockdown'; b.kd = 'hard'; b.t = 17; b.dur = 40;
    r.render(w, null, 0); // 飞行中
    r.reset(w);
    a.mode = 'stand'; a.t = 0; b.t = 30;
    r.render(w, null, 0);
    expect(r.lastSparks.some(s => s.kind === 'slam')).toBe(false);
  });
  it('终审：投方（P2，先被处理的是被投的 P1）上一帧的姿态不影响本帧的举起点', async () => {
    const { r, w } = await setup();
    const [a, b] = w.fighters; // b 是投方
    b.mode = 'hitstun'; b.dur = 20; b.t = 0; // 投方上一帧在受击，带着倾斜
    r.render(w, null, 0);
    b.mode = 'throw'; b.mf = 6; b.t = 0; b.dur = 0;
    a.mode = 'thrown'; a.t = 7; a.dur = 7;
    r.render(w, null, 0);
    const y1 = r.views[0].worldPos('head_tip').y;
    const f = await setup();
    f.w.fighters[1].mode = 'throw'; f.w.fighters[1].mf = 6;
    f.w.fighters[0].mode = 'thrown'; f.w.fighters[0].t = 7; f.w.fighters[0].dur = 7;
    f.r.render(f.w, null, 0);
    expect(y1).toBeCloseTo(f.r.views[0].worldPos('head_tip').y, 5);
  });
});

describe('飞行道具外观', () => {
  async function two(withProto: [boolean, boolean]) {
    engine = new NullEngine({ renderWidth: 1280, renderHeight: 720, textureSize: 512, deterministicLockstep: false, lockstepMaxSteps: 1 });
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const assets = await Promise.all(withProto.map(async p => loadFighterAsset(scene, await makeRigGlb({
      actions: commonActions(4),
      extraNodes: p ? [{ name: 'projectile_5SP.001', parent: 'hand_R' }, { name: 'projectile_2SP', parent: 'chest' }] : [],
    }))));
    const r = new ArenaRenderer(scene, [assets[0]!, assets[1]!], { effects: false });
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    return { r, w };
  }
  const proj = (owner: 0 | 1, slot: '5SP' | '2SP', x: number, vx: number) =>
    ({ owner, slot, x, y: 1000, vx, r: 140, life: 50, hits: 1, cooldown: 0 });

  it('原型节点在角色身上隐藏；按槽位找到（容忍 Blender 的 .001 后缀）', async () => {
    const { r } = await two([true, false]);
    expect(r.views[0].projectileProto('5SP')!.isEnabled(false)).toBe(false);
    expect(r.views[0].projectileProto('2SP')).toBeDefined();
    expect(r.views[0].projectileProto('6SP')).toBeUndefined();
    expect(r.views[1].projectileProto('5SP')).toBeUndefined();
  });

  it('有原型的一方用克隆，没有的一方用发光球；朝向跟速度', async () => {
    const { r, w } = await two([true, false]);
    w.projectiles.push(proj(0, '5SP', 500, 40), proj(1, '5SP', -200, -40));
    r.render(w, null, 0);
    const c0 = r.projectiles.custom[0]!;
    expect(c0.isEnabled()).toBe(true);
    expect(c0.position.x).toBeCloseTo(0.5);
    expect(c0.position.y).toBeCloseTo(1.0);
    expect(r.projectiles.meshes[0]!.isEnabled()).toBe(false);
    expect(r.projectiles.custom[1] ?? null).toBeNull();
    expect(r.projectiles.meshes[1]!.isEnabled()).toBe(true);
    w.projectiles[0]!.vx = -40;
    r.render(w, null, 0);
    expect(r.projectiles.custom[0]!.rotation.y).toBeCloseTo(Math.PI);
  });

  it('飞行道具消失后克隆隐藏；槽位变了换新克隆', async () => {
    const { r, w } = await two([true, true]);
    w.projectiles.push(proj(0, '5SP', 500, 40));
    r.render(w, null, 0);
    const first = r.projectiles.custom[0]!;
    w.projectiles.length = 0;
    r.render(w, null, 0);
    expect(first.isEnabled()).toBe(false);
    w.projectiles.push(proj(0, '2SP', 0, 40));
    r.render(w, null, 0);
    expect(r.projectiles.custom[0]).not.toBe(first);
    expect(first.isDisposed()).toBe(true);
  });

  it('同一角色多个槽位各用各的原型，且原型都隐藏', async () => {
    const { r, w } = await two([true, true]);
    expect(r.views[0].projectileProto('2SP')!.isEnabled(false)).toBe(false);
    w.projectiles.push(proj(0, '5SP', 100, 40), proj(0, '2SP', 200, 40));
    r.render(w, null, 0);
    const [a, b] = [r.projectiles.custom[0]!, r.projectiles.custom[1]!];
    expect(a).not.toBe(b);
    expect(a.isEnabled() && b.isEnabled()).toBe(true);
    expect(a.position.x).toBeCloseTo(0.1);
    expect(b.position.x).toBeCloseTo(0.2);
  });

  it('终审 F1：真 Mesh 原型挂在有变换的骨骼下，克隆脱离父节点并落在世界坐标', () => {
    engine = new NullEngine({ renderWidth: 1280, renderHeight: 720, textureSize: 512, deterministicLockstep: false, lockstepMaxSteps: 1 });
    const scene = new Scene(engine);
    const bone = new TransformNode('p1_hand_R', scene);
    bone.position.set(0.7, 0.5, -0.3);
    bone.rotation.y = 1;
    bone.scaling.setAll(2);
    const proto = MeshBuilder.CreateBox('projectile_5SP', { size: 0.2 }, scene);
    proto.parent = bone;
    proto.position.set(0.1, 0.2, 0.3);
    proto.setEnabled(false);
    const pv = new ProjectileView(scene);
    const w = createWorld(makeTestFighter('a'), makeTestFighter('b'));
    w.projectiles.push(proj(0, '5SP', -406, 40));
    w.projectiles[0]!.y = 1065;
    pv.update(w, [() => proto, () => undefined]);
    const c = pv.custom[0]!;
    expect(c.parent).toBeNull();
    const pos = c.getAbsolutePosition();
    expect([pos.x, pos.y, pos.z]).toEqual([expect.closeTo(-0.406, 5), expect.closeTo(1.065, 5), expect.closeTo(0, 5)]);
    expect(c.absoluteScaling.x).toBeCloseTo(2); // 保留原型在世界里的缩放
  });
});

const BASE_EXPOSURE = LOOKS.pbr.exposure;

describe('分档打击反馈', () => {
  const overlayOn = (r: ArenaRenderer, side: 0 | 1) => r.views[side].root.getChildMeshes().some(m => m.renderOverlay);
  it('轻击只闪受击方 2 帧，不闪屏', async () => {
    const { r, w } = await setup();
    w.events.push({ type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: false, combo: 1 });
    r.onStep(w); r.render(w, null, 0);
    expect(overlayOn(r, 1)).toBe(true);
    expect(r.tone.exposure).toBe(BASE_EXPOSURE);
    w.events = [];
    for (let i = 0; i < 120; ++i) { r.onStep(w); r.render(w, null, 0, 0); }
    expect(overlayOn(r, 1)).toBe(true);
    w.frame++; r.onStep(w);
    expect(overlayOn(r, 1)).toBe(true);
    w.frame++; r.onStep(w);
    expect(overlayOn(r, 1)).toBe(false);
  });
  it('触发后第一次 render 看到的是满幅（峰值不被同一帧吃掉）', async () => {
    const { r, w } = await setup();
    w.events.push({ type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: true, combo: 1 });
    r.onStep(w);
    r.render(w, null, 0);
    expect(r.tone.exposure).toBeCloseTo(BASE_EXPOSURE + IMPACT.counter.screen, 5);
  });
  it('反击闪屏，reset 后回到 PBR 基础曝光', async () => {
    const { r, w } = await setup();
    w.events.push({ type: 'hit', attacker: 0, slot: '5L', damage: 30, counter: true, combo: 1 });
    r.onStep(w); r.render(w, null, 0);
    expect(r.tone.exposure).toBeGreaterThan(BASE_EXPOSURE);
    expect(overlayOn(r, 1)).toBe(true);
    r.reset(w);
    expect(r.tone.exposure).toBe(BASE_EXPOSURE);
    expect(overlayOn(r, 1)).toBe(false);
  });
  it('reset 之后的无关帧不残留任何曝光变化（含暗屏）', async () => {
    const { r, w } = await setup();
    w.events.push({ type: 'hit', attacker: 0, slot: 'super', damage: 200, counter: false, combo: 1 });
    r.onStep(w); r.render(w, null, 0);
    r.tone.dim(60, 0.5);
    expect(r.tone.exposure).not.toBe(BASE_EXPOSURE);
    r.reset(w);
    w.events.length = 0;
    for (let i = 0; i < 10; i++) { r.render(w, null, 0); expect(r.scene.imageProcessingConfiguration.exposure).toBe(BASE_EXPOSURE); }
  });
});

describe('大招演出', () => {
  const startSuper = (w: ReturnType<typeof createWorld>) => {
    const a = w.fighters[0]; a.mode = 'attack'; a.move = 'super'; a.mf = 1;
  };
  it('暂停（只 render 不 onStep）时大招暗屏、高亮、镜头推近都保持', async () => {
    const { r, w } = await setup();
    r.reset(w);
    r.render(w, null, 0);
    const dist0 = r.camera.position.z;
    startSuper(w);
    r.onStep(w);
    for (let i = 0; i < 100; i++) r.render(w, null, 0);
    expect(r.tone.exposure).toBeLessThan(BASE_EXPOSURE);
    expect(r.views[0].isGlowing).toBe(true);
    expect(r.camera.position.z).toBeLessThan(dist0);
  });
  it('大招按动作帧推进，停顿不吃蓄势，释放后四步解除压暗', async () => {
    const { r, w } = await setup();
    r.reset(w);
    startSuper(w);
    const sf = moveOf(w.fighters[0])!.startup;
    r.onStep(w);
    for (let i = 0; i < sf; i++) { w.frame++; r.onStep(w); r.render(w, null, 0); }
    expect(r.tone.exposure).toBeLessThan(BASE_EXPOSURE);
    for (let i = 1; i <= 4; i++) { w.fighters[0].mf = sf + i; w.frame++; r.onStep(w); }
    expect(r.tone.exposure).toBe(BASE_EXPOSURE);
    expect(r.views[0].isGlowing).toBe(false);
  });
  it('起手：暗屏、发动方高亮、镜头推近并偏向发动方', async () => {
    const { r, w } = await setup();
    r.reset(w);
    r.render(w, null, 0);
    const dist0 = r.camera.position.z;
    const x0 = r.camera.position.x;
    startSuper(w);
    r.onStep(w);
    for (let i = 0; i < 3; i++) r.render(w, null, 0); // 测试招式的大招前摇 > 3，演出还没结束
    expect(r.tone.exposure).toBeLessThan(BASE_EXPOSURE);
    expect(r.views[0].root.getChildMeshes().some(m => m.renderOverlay)).toBe(true);
    expect(r.views[1].root.getChildMeshes().some(m => m.renderOverlay)).toBe(false);
    expect(r.camera.position.z).toBeLessThan(dist0);
    expect(r.camera.position.x).toBeLessThan(x0); // P1 在左边
  });
  it('演出结束或 reset 后全部恢复', async () => {
    const { r, w } = await setup();
    startSuper(w);
    r.onStep(w);
    r.render(w, null, 0);
    expect(r.tone.exposure).toBeLessThan(BASE_EXPOSURE); // 演出确实触发了，下面的归零才有意义
    expect(r.views[0].root.getChildMeshes().some(m => m.renderOverlay)).toBe(true);
    r.reset(w);
    expect(r.tone.exposure).toBe(BASE_EXPOSURE);
    expect(r.views[0].root.getChildMeshes().some(m => m.renderOverlay)).toBe(false);
    w.fighters[0].mode = 'stand';
    r.onStep(w);
    for (let i = 0; i < 40; i++) r.render(w, null, 0);
    expect(r.tone.exposure).toBe(BASE_EXPOSURE);
  });
  it('reset 后镜头推近也清掉：回到正常取景距离', async () => {
    const { r, w } = await setup();
    r.reset(w);
    r.render(w, null, 0);
    const dist0 = r.camera.position.z;
    startSuper(w);
    r.onStep(w);
    r.render(w, null, 0);
    expect(r.camera.position.z).toBeLessThan(dist0);
    r.reset(w);
    w.fighters[0].mf = 2;
    // 只渲染 2 帧（少于演出帧数）：残留的推近会立刻让镜头偏离取景位置
    for (let i = 0; i < 2; i++) r.render(w, null, 0);
    expect(r.camera.position.z).toBeCloseTo(dist0, 6);
    expect(r.camera.position.x).toBeCloseTo(0, 6);
  });
});

describe('音效', () => {
  it('onStep 按事件出声；render 和 reset 不出声', async () => {
    const { scene, w } = await setup();
    const asset = await loadFighterAsset(scene, await makeRigGlb({ actions: commonActions(4) }));
    const heard: SoundCue[] = [];
    const r = new ArenaRenderer(scene, [asset, asset], { effects: false, sound: new SoundFx(c => heard.push(c)) });
    r.reset(w);
    w.events = [{ type: 'block', attacker: 0, slot: '5L', chip: 0 }];
    r.onStep(w);
    expect(heard).toEqual(['block']);
    for (let i = 0; i < 100; i++) r.render(w, null, 0);
    r.reset(w);
    expect(heard).toEqual(['block']);
  });
  it('比赛结束后模拟不再前进（帧号不变）时反复 onStep：KO 声音和危险提示只出一次，帧号变了才处理新事件', async () => {
    const { scene, w } = await setup();
    const asset = await loadFighterAsset(scene, await makeRigGlb({ actions: commonActions(4) }));
    const heard: SoundCue[] = [];
    const danger: number[] = [];
    const r = new ArenaRenderer(scene, [asset, asset], { effects: false, sound: new SoundFx(c => heard.push(c)), onDanger: s => danger.push(s) });
    r.reset(w);
    w.frame = 500;
    w.events = [{ type: 'round_end', reason: 'ko', winner: 0 }, { type: 'danger', side: 1 } as never];
    for (let i = 0; i < 60; i++) r.onStep(w); // 人机对局：KO 之后主循环仍每步调用 onStep，World 停在最后一帧
    expect(heard).toEqual(['ko']);
    expect(danger).toEqual([1]);
    w.frame = 501;
    w.events = [{ type: 'block', attacker: 0, slot: '5L', chip: 0 }];
    r.onStep(w);
    expect(heard).toEqual(['ko', 'block']);
    r.reset(w); // 拖动 / 重开之后同一帧号也要能重新处理
    r.onStep(w);
    expect(heard).toEqual(['ko', 'block', 'block']);
  });
});

describe('v0.9 模拟步与显示帧', () => {
  it('30/60/120Hz 同一时刻镜头位置相同，暂停不继续收束', async () => {
    const { r, w } = await setup();
    const distances = [];
    for (const hz of [30, 60, 120]) {
      r.reset(w);
      startMove(w.fighters[0], 'super');
      r.onStep(w);
      for (let i = 0; i < hz / 10; i++) r.render(w, null, 1, 1/hz);
      distances.push(r.camera.position.z);
      for (let i = 0; i < 10; i++) r.render(w, null, 1, 0);
      expect(r.camera.position.z).toBe(distances.at(-1));
    }
    expect(distances[0]).toBeCloseTo(distances[1]!, 6);
    expect(distances[1]).toBeCloseTo(distances[2]!, 6);
  });

  it('受击缓存随新命中替换、离开硬直或重开清空，12 步内不重复曝光', async () => {
    const {r,w} = await setup();
    const f = w.fighters[1];
    f.mode = 'hitstun'; f.dur = 60;
    w.events = [{type:'hit',attacker:0,slot:'5H',counter:false,damage:90,combo:1}];
    r.onStep(w);
    expect(r.reactions[1]?.tier).toBe('heavy');
    w.events = [];
    for (let i=0;i<8;i++) { w.frame++; r.onStep(w); }
    w.frame++;
    w.events = [{type:'hit',attacker:0,slot:'5H',counter:true,damage:95,combo:2}];
    r.onStep(w);
    expect(r.tone.exposure).toBe(BASE_EXPOSURE);
    expect(r.reactions[1]?.tier).toBe('counter');
    w.events = []; f.mode = 'stand'; w.frame++; r.onStep(w);
    expect(r.reactions[1]).toBeUndefined();
    r.reset(w);
    expect(r.reactions).toHaveLength(0);
  });

  it('减少动态时无强闪、震动、推近，静默预演不回调', async () => {
    const {scene,w} = await setup();
    const asset = await loadFighterAsset(scene, await makeRigGlb({actions:commonActions(4)}));
    const heard: SoundCue[] = [];
    const r = new ArenaRenderer(scene,[asset,asset],{effects:false,reducedMotion:true,
      sound:new SoundFx(c=>heard.push(c)),onDanger:()=>{throw Error('silent');}});
    r.reset(w);
    const base = r.camera.position.clone();
    startMove(w.fighters[0],'super');
    w.events = [{type:'danger',side:0,slot:'super'},{type:'hit',attacker:0,slot:'super',counter:true,combo:1,damage:220}];
    r.onStep(w,true);
    r.render(w,null,1);
    expect(heard).toEqual([]);
    expect(r.camera.position.equals(base)).toBe(true);
    expect(r.tone.exposure).toBe(BASE_EXPOSURE);
    expect(r.views[1].root.getChildMeshes().every(m=>!m.renderOverlay)).toBe(true);
  });
});
