import { describe, it, expect } from 'vitest';
import { readRig, sampleWorld, frameTime } from '../src/gltf';
import { qmul, qrot, qangleDeg, qAxisAngle, IDENTITY_Q } from '../src/math';
import { makeRigGlb, swingBy } from './fixtures';

const near = (a: number[], b: number[], eps = 1e-4) => a.every((v, i) => Math.abs(v - b[i]!) < eps);

describe('四元数工具', () => {
  it('绕 Z 轴转 90°：(0,-1,0) → (1,0,0)', () => {
    expect(near(qrot(qAxisAngle([0, 0, 1], 90), [0, -1, 0]), [1, 0, 0])).toBe(true);
  });
  it('两次 45° 合成 90°，夹角正确', () => {
    const q = qmul(qAxisAngle([0, 0, 1], 45), qAxisAngle([0, 0, 1], 45));
    expect(qangleDeg(IDENTITY_Q, q)).toBeCloseTo(90, 4);
  });
});

describe('sampleWorld', () => {
  it('静止姿态：节点世界位置等于骨架头部（glTF 坐标）', async () => {
    const rig = await readRig(await makeRigGlb());
    const rest = sampleWorld(rig, null, 0);
    expect(near(rest.pos.get('hand_R_tip')!, [0, 0.74, 0.18])).toBe(true);
    expect(near(rest.pos.get('upperArm_R')!, [0, 1.42, 0.18])).toBe(true);
  });
  it('上臂向前摆 90°：第 10 帧起指尖在 (0.68, 1.42)', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'move_5L', frames: 28, rot: { upperArm_R: swingBy(90) } }] }));
    const anim = rig.anims.get('move_5L')!;
    expect(near(sampleWorld(rig, anim, frameTime(1)).pos.get('hand_R_tip')!, [0, 0.74, 0.18])).toBe(true);
    expect(near(sampleWorld(rig, anim, frameTime(12)).pos.get('hand_R_tip')!, [0.68, 1.42, 0.18], 1e-3)).toBe(true);
  });
  it('帧间线性插值：第 5.5 帧大约转到一半', async () => {
    const rig = await readRig(await makeRigGlb({ actions: [{ name: 'a', frames: 10, rot: { upperArm_R: swingBy(90) } }] }));
    const r = sampleWorld(rig, rig.anims.get('a')!, frameTime(5.5)).rot.get('upperArm_R')!;
    expect(qangleDeg(IDENTITY_Q, r)).toBeCloseTo(45, 0);
  });
  it('frameTime：第 1 帧是 t=0，60 fps', () => {
    expect(frameTime(1)).toBe(0);
    expect(frameTime(61)).toBeCloseTo(1, 10);
  });
});
