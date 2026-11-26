import { afterEach, describe, it, expect } from 'vitest';
import { NullEngine, Scene } from '@babylonjs/core';
import { commonActions, makeRigGlb, swingBy } from '@arena/bake/testing';
import { frameTime, readRig, sampleWorld } from '@arena/bake/gltf';
import { FighterView, loadFighterAsset } from '../src/fighter-view';

let engine: NullEngine | null = null;
afterEach(() => { engine?.dispose(); engine = null; });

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
    expect(v.worldPos('hand_R_tip').subtract(rest).length()).toBeLessThan(1e-4);
  });

  it('不存在的动作组什么都不做', async () => {
    const { scene, asset } = await setup();
    const v = new FighterView(scene, asset, 'p1_');
    expect(() => v.show({ group: 'move_super', frame: 3 })).not.toThrow();
  });
});
