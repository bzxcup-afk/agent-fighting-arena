import { afterEach, describe, it, expect } from 'vitest';
import { BaseTexture, NullEngine, PBRMaterial, Scene } from '@babylonjs/core';
import { commonActions, makeRigGlb, swingBy } from '@arena/bake/testing';
import { frameTime, readRig, sampleWorld } from '@arena/bake/gltf';
import { DEFAULT_LOOK, setLook } from '../src/look';
import { BLEND_FRAMES, FighterView, loadFighterAsset, METAL_CAP, projectileSlotOf } from '../src/fighter-view';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; setLook(DEFAULT_LOOK); });

async function setup() {
  engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const glb = await makeRigGlb({ actions: [...commonActions(4), { name: 'move_5L', frames: 30, rot: { upperArm_R: swingBy(90, 20) } }] });
  const asset = await loadFighterAsset(scene, glb);
  const rig = await readRig(glb);
  return { scene, asset, rig };
}

describe('FighterView', () => {
  it('每个动作一个组，记录帧数', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    expect(v.lengths['move_5L']).toBe(30);
    expect(v.lengths['idle']).toBe(4);
  });

  it('终审 F5：飞行道具原型默认隐藏，hideProjectiles:false 时（预览）保持可见', async () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const asset = await loadFighterAsset(scene, await makeRigGlb({ actions: commonActions(4), extraNodes: [{ name: 'projectile_5SP', parent: 'hand_R' }] }));
    const hidden = new FighterView(scene, asset, 'p1_');
    const shown = new FighterView(scene, asset, 'p2_', { hideProjectiles: false });
    expect(hidden.projectileProto('5SP')!.isEnabled(false)).toBe(false);
    expect(shown.projectileProto('5SP')).toBeDefined();
    expect(shown.projectileProto('5SP')!.isEnabled(false)).toBe(true);
  });

  it('逐帧定位的骨骼位置等于烘焙器采样的位置（画面与判定对齐）', async () => {
    const { scene, asset, rig } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.place(0, 0, 1);
    for (const k of [1, 5, 12, 20, 30]) {
      v.show({ group: 'move_5L', frame: k - 1 });
      const p = v.worldPos('hand_R_tip');
      const b = sampleWorld(rig, rig.anims.get('move_5L')!, frameTime(k)).pos.get('hand_R_tip')!;
      expect(Math.abs(p.x - b[0]), `第 ${k} 帧 x`).toBeLessThan(1e-3);
      expect(Math.abs(p.y - b[1]), `第 ${k} 帧 y`).toBeLessThan(1e-3);
    }
    // 摆到 90° 时手伸向前方（+X）
    v.show({ group: 'move_5L', frame: 29 });
    expect(v.worldPos('hand_R_tip').x).toBeGreaterThan(0.5);
  });

  it('朝左（facing = −1）时前方变成 −X，位置按模拟单位换算', async () => {
    const { scene, asset, rig } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.show({ group: 'move_5L', frame: 29 });
    v.place(1000, 200, -1);
    const b = sampleWorld(rig, rig.anims.get('move_5L')!, frameTime(30)).pos.get('hand_R_tip')!;
    const p = v.worldPos('hand_R_tip');
    expect(p.x).toBeCloseTo(1 - b[0], 3);
    expect(p.y).toBeCloseTo(0.2 + b[1], 3);
  });

  it('同一个资源实例化两次，两个角色互不影响', async () => {
    const { scene, asset } = await setup();
    const a = new FighterView(scene, asset, 'p1_');
    const c = new FighterView(scene, asset, 'p2_');
    a.place(0, 0, 1); c.place(0, 0, 1);
    a.show({ group: 'move_5L', frame: 29 });
    c.show({ group: 'move_5L', frame: 0 });
    expect(a.worldPos('hand_R_tip').x - c.worldPos('hand_R_tip').x).toBeGreaterThan(0.4);
  });

  it('切换动作时，上一个动作摆过的骨骼回到静止姿态', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.place(0, 0, 1);
    v.show({ group: 'idle', frame: 0 });
    const rest = v.worldPos('hand_R_tip').clone();
    v.show({ group: 'move_5L', frame: 29 });
    v.show({ group: 'idle', frame: 0 }); // idle 只动骨盆，不动手臂
    v.cancelBlend(); // 这里测的是复位本身，不是过渡
    v.show({ group: 'idle', frame: 0 });
    expect(v.worldPos('hand_R_tip').subtract(rest).length()).toBeLessThan(1e-4);
  });

  it('不存在的动作组什么都不做', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    expect(() => v.show({ group: 'move_super', frame: 3 })).not.toThrow();
  });

  it('姿态层：位移与倾斜叠加在动画上；归零后完全复位；不改动画骨骼', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.place(1000, 0, 1);
    v.show({ group: 'idle', frame: 0 });
    const rest = v.worldPos('head');
    v.setPose({ dx: 0.5, dy: 0.2, tilt: 0 });
    const moved = v.worldPos('head');
    expect(moved.x - rest.x).toBeCloseTo(0.5, 4);
    expect(moved.y - rest.y).toBeCloseTo(0.2, 4);
    v.setPose({ dx: 0, dy: 0, tilt: Math.PI / 2 }); // 向后仰 90°：头跑到胸的后方（面朝 +x 时是 -x）
    const chest = v.worldPos('chest');
    const head = v.worldPos('head');
    expect(head.x).toBeLessThan(chest.x - 0.1);
    expect(Math.abs(head.y - chest.y)).toBeLessThan(0.05);
    v.setPose({ dx: 0, dy: 0, tilt: 0 });
    const back = v.worldPos('head');
    expect(back.x).toBeCloseTo(rest.x, 4);
    expect(back.y).toBeCloseTo(rest.y, 4);
  });
  it('姿态层：面朝 -x 时倾斜方向相对面朝方向，位移 dx 是世界方向', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.place(1000, 0, -1);
    v.show({ group: 'idle', frame: 0 });
    v.setPose({ dx: 0, dy: 0, tilt: Math.PI / 2 });
    expect(v.worldPos('head').x).toBeGreaterThan(v.worldPos('chest').x + 0.1); // 面朝 -x，后仰 = 头向 +x
    v.setPose({ dx: 0.3, dy: 0, tilt: 0 });
    const x0 = (v.setPose({ dx: 0, dy: 0, tilt: 0 }), v.worldPos('head').x);
    v.setPose({ dx: 0.3, dy: 0, tilt: 0 });
    expect(v.worldPos('head').x - x0).toBeCloseTo(0.3, 4);
  });
  it('缺少 pivot 骨骼或没有对应动画：不抛错', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    expect(() => v.setPose({ dx: 0, dy: 0, tilt: 0.3 }, 'no_such_bone')).not.toThrow();
    expect(() => v.show({ group: 'no_such_clip', frame: 3 })).not.toThrow();
  });

  it('受击闪白优先于大招高亮；闪白结束回到暖色；clearFlash 全清', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    const meshes = v.root.getChildMeshes();
    expect(meshes.length).toBeGreaterThan(0);
    v.highlight(10);
    v.flash(3);
    for (const m of meshes) {
      expect(m.renderOverlay).toBe(true);
      expect(m.overlayColor.r).toBeCloseTo(1); expect(m.overlayColor.g).toBeCloseTo(1); expect(m.overlayColor.b).toBeCloseTo(1);
      expect(m.overlayAlpha).toBeGreaterThan(0);
    }
    for (let i = 0; i < 3; i++) v.tickFlash();
    for (const m of meshes) {
      expect(m.renderOverlay).toBe(true);
      expect(m.overlayColor.r).toBeCloseTo(1); expect(m.overlayColor.g).toBeCloseTo(0.72); expect(m.overlayColor.b).toBeCloseTo(0.3);
      expect(m.overlayAlpha).toBeCloseTo(0.3);
    }
    v.clearFlash();
    for (const m of meshes) expect(m.renderOverlay).toBe(false);
  });

  it('tickFlash 只倒数闪白，tickGlow 只倒数高亮', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.highlight(2);
    for (let i = 0; i < 5; i++) v.tickFlash();
    expect(v.isGlowing).toBe(true);
    v.tickGlow();
    expect(v.isGlowing).toBe(true);
    v.tickGlow();
    expect(v.isGlowing).toBe(false);
    for (const m of v.root.getChildMeshes()) expect(m.renderOverlay).toBe(false);
  });
});

describe('金属度上限', () => {
  it('classic 压低纯金属、保留低金属度，且不影响同资源的 pbr 视图', async () => {
    const { scene, asset } = await setup();
    const source = asset.meshes.find(m => m.getTotalVertices() > 0)!;
    const metal = new PBRMaterial('test-metal', scene);
    metal.metallic = 1;
    source.material = metal;
    const materialOf = (view: FighterView) =>
      view.root.getChildMeshes().find(m => m.getTotalVertices() > 0)!.material as PBRMaterial;
    setLook('classic');
    expect(materialOf(new FighterView(scene, asset, 'classic_')).metallic).toBe(0.75);
    setLook('pbr');
    scene.environmentTexture = new BaseTexture(scene); // pbr 有环境反射时才放开金属度
    expect(materialOf(new FighterView(scene, asset, 'pbr_')).metallic).toBe(1);
    expect(metal.metallic).toBe(1);
    scene.environmentTexture = null;
    metal.metallic = 0.3;
    setLook('toon');
    const toon = new FighterView(scene, asset, 'toon_');
    expect(materialOf(toon).metallic).toBe(0.3);
    expect(toon.root.getChildMeshes().filter(m => m.getTotalVertices() > 0).every(m => m.renderOutline)).toBe(true);
  });
  it('classic 将高金属度的材质压到 METAL_CAP，避免没有环境图时发黑', async () => {
    setLook('classic');
    const engine = new NullEngine();
    try {
      const scene = new Scene(engine);
      const view = new FighterView(scene, await loadFighterAsset(scene, await makeRigGlb()), 'p1_');
      const mats = view.root.getChildMeshes().map(m => m.material).filter((m): m is PBRMaterial => m instanceof PBRMaterial);
      expect(mats.length).toBeGreaterThan(0);
      for (const m of mats) expect(m.metallic ?? 1).toBeLessThanOrEqual(METAL_CAP);
    } finally { engine.dispose(); }
  });
});

describe('环境贴图缺失时的金属度回退', () => {
  it('pbr 但设备建不起环境贴图：金属度退回 classic 上限，不发黑', async () => {
    const { scene, asset } = await setup();
    const source = asset.meshes.find(m => m.getTotalVertices() > 0)!;
    const metal = new PBRMaterial('fallback-metal', scene);
    metal.metallic = 1;
    source.material = metal;
    setLook('pbr');
    expect(scene.environmentTexture).toBeNull();
    const v = new FighterView(scene, asset, 'fb_');
    const mat = v.root.getChildMeshes().find(m => m.getTotalVertices() > 0)!.material as PBRMaterial;
    expect(mat.metallic).toBe(METAL_CAP);
  });
});

describe('动作过渡混合', () => {
  const armX = (v: FighterView) => v.worldPos('hand_R').x;

  it('从招式收招切到 idle：前几步在两者之间，BLEND_FRAMES 步后等于 idle', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.show({ group: 'idle', frame: 0 });
    const idleX = armX(v);
    v.show({ group: 'move_5L', frame: 29 });
    const moveX = armX(v);
    v.show({ group: 'idle', frame: 1 });
    const x1 = armX(v);
    expect(Math.abs(x1 - idleX)).toBeGreaterThan(1e-3);
    expect((x1 - idleX) * (moveX - idleX)).toBeGreaterThan(0);
    for (let k = 2; k <= BLEND_FRAMES + 1; k++) v.show({ group: 'idle', frame: k % 4 });
    v.show({ group: 'idle', frame: 0 });
    expect(armX(v)).toBeCloseTo(idleX, 4);
    expect(v.blending).toBe(false);
  });

  it('切进招式不混合（出招要干脆，判定对齐）', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.show({ group: 'move_5L', frame: 29 });
    const want = armX(v);
    v.show({ group: 'idle', frame: 0 });
    v.show({ group: 'move_5L', frame: 29 });
    expect(armX(v)).toBeCloseTo(want, 5);
  });

  it('同一帧重复显示（暂停）混合不推进；cancelBlend 立刻到位', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    v.show({ group: 'idle', frame: 0 });
    const idleX = armX(v);
    v.show({ group: 'move_5L', frame: 29 });
    v.show({ group: 'idle', frame: 1 });
    const x1 = armX(v);
    for (let i = 0; i < 20; i++) v.show({ group: 'idle', frame: 1 });
    expect(armX(v)).toBeCloseTo(x1, 6);
    v.cancelBlend();
    v.show({ group: 'idle', frame: 0 });
    expect(armX(v)).toBeCloseTo(idleX, 4);
  });
});

describe('角色纹章', () => {
  it('只为配置的角色创建，跟随动作帧切换，暂停、闪白及释放互不干扰', async () => {
    const { scene, asset } = await setup();
    const plain = new FighterView(scene, asset, 'plain_');
    expect(scene.getMeshByName('plain_pose_sigil')).toBeNull();
    const colors = { color: '#70eeff', accent: '#ffdf89' };
    const v = new FighterView(scene, asset, 'test_', { sigils: {
      specVersion: '0.3', guardSigil: colors,
      moves: { '5L': { sigil: { ...colors, pattern: 'crescent', radius: 850, peak: 10 } } },
    } });
    const mesh = scene.getMeshByName('test_pose_sigil')!;
    expect(mesh.isEnabled()).toBe(false);
    expect(v.root.getChildMeshes()).not.toContain(mesh);
    const hit = { group: 'move_5L', frame: 9 };
    v.show(hit);
    v.show(hit);
    v.highlight(2);
    expect(mesh.isEnabled()).toBe(true);
    expect(mesh.renderOverlay).toBeFalsy();
    expect(mesh.scaling.x).toBeCloseTo(.85);
    v.show({ ...hit, frame: 28 });
    expect(mesh.isEnabled()).toBe(false);
    v.show({ group: 'block_stand', frame: 2 });
    expect(mesh.isEnabled()).toBe(true);
    const height = mesh.position.y;
    v.show({ group: 'block_crouch', frame: 2 });
    expect(mesh.position.y).toBeLessThan(height);
    v.show({ group: 'idle', frame: 0 });
    expect(mesh.isEnabled()).toBe(false);
    v.dispose();
    expect(mesh.isDisposed()).toBe(true);
    plain.dispose();
  });
});

describe('projectileSlotOf', () => {
  it('GLB 节点名 projectile_<槽位> → 槽位；Blender 重名后缀 .001 也认', () => {
    expect(projectileSlotOf('projectile_5SP')).toBe('5SP');
    expect(projectileSlotOf('projectile_j.H')).toBe('j.H');
    expect(projectileSlotOf('projectile_super.001')).toBe('super');
  });
  it('多材质原型被 glTF 拆出的子网格（_primitive<N>）不是原型，不能被当成原型隐藏', () => {
    expect(projectileSlotOf('projectile_5SP_primitive0')).toBeNull();
    expect(projectileSlotOf('projectile_super_primitive2')).toBeNull();
  });
  it('不是槽位名的不认', () => {
    expect(projectileSlotOf('projectile_fan')).toBeNull();
    expect(projectileSlotOf('hand_R')).toBeNull();
  });
});
