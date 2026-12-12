import { scaleSkeleton, type ScaledBone } from '../src/body-skeleton';
import { STANDARD_BODY } from '@arena/spec';
import { Document, NodeIO, type Node } from '@gltf-transform/core';
import type { AnimMeta } from '../src/anim';
import { qAxisAngle, qslerp, IDENTITY_Q, type Q, type V3 } from '../src/math';
import { toGltf } from '../src/skeleton';

export interface SynthAction {
  name: string;
  frames: number;
  /** 骨骼的局部旋转（相对静止姿态，静止姿态在合成骨架里是单位旋转） */
  rot?: Record<string, (f: number) => Q>;
  /** 骨骼的局部平移偏移（叠加在静止 translation 上） */
  loc?: Record<string, (f: number) => V3>;
}
export interface SynthOpts {
  bones?: ScaledBone[];
  actions?: SynthAction[];
  skipBones?: string[];
  moveBone?: { name: string; by: V3 };
  body?: { alpha?: number; height?: number; width?: number; tris?: number; parent?: string } | null;
  textures?: number;
  /** 额外节点：parent 为骨骼名、'Armature'，或 null（不放进场景） */
  extraNodes?: { name: string; parent: string | null; at?: V3 }[];
  /** 额外网格（盒子），挂在骨骼上 */
  meshes?: { parent: string; size: V3; alpha: number; tris?: number }[];
  /** 蒙皮盒子，weights 对应每个顶点在关节表中的权重 */
  skinned?: {
    joints: string[];
    weights?: number[][];
    jointIndices?: number[];
    normalizedWeights?: boolean;
    omitWeights?: boolean;
    extraSet?: boolean;
    size?: V3;
    alpha?: number;
  }[];
  /** 动画采样帧率（默认 60） */
  fps?: number;
}

export const COMMON = ['idle', 'walk_f', 'walk_b', 'crouch', 'jump', 'dash_f', 'dash_b', 'block_stand', 'block_crouch',
  'hitstun', 'knockdown', 'wakeup', 'throw', 'thrown', 'win'];

/** 向前摆：Blender 里绕 -Y 转，在 glTF 里就是绕 +Z 转 */
export const SWING = (deg: number): Q => qAxisAngle([0, 0, 1], deg);
/** 前 9 帧从静止插值到 deg，之后保持 */
export const swingBy = (deg: number, reachAt = 10) => (f: number): Q => (f >= reachAt ? SWING(deg) : qslerp(IDENTITY_Q, SWING(deg), (f - 1) / (reachAt - 1)));

export const commonActions = (frames = 2): SynthAction[] => COMMON.map(name => ({ name, frames }));

export async function makeRigGlb(o: SynthOpts = {}): Promise<Uint8Array> {
  const doc = new Document();
  const buf = doc.createBuffer();
  const scene = doc.createScene('Scene');
  doc.getRoot().setDefaultScene(scene);
  const root = doc.createNode('Armature');
  scene.addChild(root);
  const bones = o.bones ?? scaleSkeleton(STANDARD_BODY);
  const heads = new Map(bones.map(b => [b.name, toGltf(b.head.map(v => v / 1000))] as const));
  const nodes = new Map<string, Node>();
  for (const b of bones) {
    if (o.skipBones?.includes(b.name)) continue;
    const h = heads.get(b.name)!;
    const ph: V3 = b.parent ? heads.get(b.parent)! : [0, 0, 0];
    let t: V3 = [h[0] - ph[0], h[1] - ph[1], h[2] - ph[2]];
    if (o.moveBone?.name === b.name) t = [t[0] + o.moveBone.by[0], t[1] + o.moveBone.by[1], t[2] + o.moveBone.by[2]];
    const n = doc.createNode(b.name).setTranslation(t);
    (b.parent ? nodes.get(b.parent) ?? root : root).addChild(n);
    nodes.set(b.name, n);
  }
  if (o.body !== null) {
    const { alpha = 1, height = 1.8, width = 0.4, tris = 12, parent = 'pelvis' } = o.body ?? {};
    const y0 = -0.95, y1 = height - 0.95, x0 = -width / 2, x1 = width / 2, z0 = -0.15, z1 = 0.15;
    const p = [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1];
    const box = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2];
    const idx = Array.from({ length: tris * 3 }, (_, k) => box[k % box.length]!);
    const mat = doc.createMaterial('body').setBaseColorFactor([0.6, 0.6, 0.6, alpha]).setAlphaMode(alpha < 1 ? 'BLEND' : 'OPAQUE');
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(p)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
      .setMaterial(mat);
    nodes.get(parent)!.addChild(doc.createNode('body').setMesh(doc.createMesh('body').addPrimitive(prim)));
  }
  for (const e of o.extraNodes ?? []) {
    const n = doc.createNode(e.name).setTranslation(e.at ?? [0, 0, 0]);
    if (e.parent === 'Armature') root.addChild(n);
    else if (e.parent) nodes.get(e.parent)!.addChild(n);
    if (!nodes.has(e.name)) nodes.set(e.name, n);
  }
  for (const [k, m] of (o.meshes ?? []).entries()) {
    const [sx, sy, sz] = m.size;
    const p = [-sx / 2, -sy / 2, -sz / 2, sx / 2, -sy / 2, -sz / 2, sx / 2, sy / 2, -sz / 2, -sx / 2, sy / 2, -sz / 2,
      -sx / 2, -sy / 2, sz / 2, sx / 2, -sy / 2, sz / 2, sx / 2, sy / 2, sz / 2, -sx / 2, sy / 2, sz / 2];
    const box = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2];
    const idx = Array.from({ length: (m.tris ?? 12) * 3 }, (_, i) => box[i % box.length]!);
    const mat = doc.createMaterial(`m${k}`).setBaseColorFactor([0.5, 0.5, 0.5, m.alpha]).setAlphaMode(m.alpha < 1 ? 'BLEND' : 'OPAQUE');
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(p)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
      .setMaterial(mat);
    nodes.get(m.parent)!.addChild(doc.createNode(`mesh${k}`).setMesh(doc.createMesh(`mesh${k}`).addPrimitive(prim)));
  }
  for (const [k, skinOpts] of (o.skinned ?? []).entries()) {
    const [sx, sy, sz] = skinOpts.size ?? [0.3, 0.6, 0.3];
    const p = [-sx / 2, -sy / 2, -sz / 2, sx / 2, -sy / 2, -sz / 2, sx / 2, sy / 2, -sz / 2, -sx / 2, sy / 2, -sz / 2,
      -sx / 2, -sy / 2, sz / 2, sx / 2, -sy / 2, sz / 2, sx / 2, sy / 2, sz / 2, -sx / 2, sy / 2, sz / 2];
    const box = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2];
    const joints = new Uint16Array(8 * 4);
    const weights = new Float32Array(8 * 4);
    for (let v = 0; v < 8; v++) {
      const row = skinOpts.weights?.[v] ?? [1];
      for (let j = 0; j < Math.min(4, skinOpts.joints.length); j++) {
        joints[v * 4 + j] = skinOpts.jointIndices?.[j] ?? j;
        weights[v * 4 + j] = row[j] ?? 0;
      }
    }
    const skin = doc.createSkin('skin' + k);
    for (const name of skinOpts.joints) skin.addJoint(nodes.get(name) ?? doc.createNode(name));
    const alpha = skinOpts.alpha ?? 1;
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(p)).setBuffer(buf))
      .setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(joints).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(box)).setBuffer(buf))
      .setMaterial(doc.createMaterial('s' + k).setBaseColorFactor([0.5, 0.5, 0.5, alpha]).setAlphaMode(alpha < 1 ? 'BLEND' : 'OPAQUE'));
    if (!skinOpts.omitWeights) {
      const data = skinOpts.normalizedWeights ? Uint8Array.from(weights, w => Math.round(w * 255)) : weights;
      prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(data)
        .setNormalized(skinOpts.normalizedWeights ?? false).setBuffer(buf));
    }
    if (skinOpts.extraSet) {
      prim.setAttribute('JOINTS_1', doc.createAccessor().setType('VEC4').setArray(new Uint16Array(32)).setBuffer(buf));
      prim.setAttribute('WEIGHTS_1', doc.createAccessor().setType('VEC4').setArray(new Float32Array(32)).setBuffer(buf));
    }
    const name = 'skinned' + k;
    root.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)).setSkin(skin));
  }
  for (let k = 0; k < (o.textures ?? 0); k++) doc.createTexture(`t${k}`).setMimeType('image/png').setImage(new Uint8Array([0]));
  for (const a of o.actions ?? []) {
    const anim = doc.createAnimation(a.name);
    const input = doc.createAccessor().setType('SCALAR').setArray(Float32Array.from({ length: a.frames }, (_, k) => k / (o.fps ?? 60))).setBuffer(buf);
    const frames = Array.from({ length: a.frames }, (_, k) => k + 1);
    const add = (bone: string, path: 'rotation' | 'translation', values: number[], type: 'VEC4' | 'VEC3') => {
      const out = doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buf);
      const s = doc.createAnimationSampler().setInput(input).setOutput(out).setInterpolation('LINEAR');
      anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(bone)!).setTargetPath(path).setSampler(s));
    };
    if (a.frames === 1 || (!a.rot && !a.loc)) add('pelvis', 'rotation', frames.flatMap(() => [...IDENTITY_Q]), 'VEC4');
    for (const [bone, fn] of Object.entries(a.rot ?? {})) add(bone, 'rotation', frames.flatMap(f => fn(f)), 'VEC4');
    for (const [bone, fn] of Object.entries(a.loc ?? {})) {
      const rest = nodes.get(bone)!.getTranslation();
      add(bone, 'translation', frames.flatMap(f => { const d = fn(f); return [rest[0] + d[0], rest[1] + d[1], rest[2] + d[2]]; }), 'VEC3');
    }
  }
  return new NodeIO().writeBinary(doc);
}

export function metaFor(actions: { name: string; frames: number; markers?: Record<string, number> }[], extra: Partial<AnimMeta> = {}): AnimMeta {
  return {
    fps: 60, skeleton: 'arena-humanoid-1', blender: 'synthetic', defaultBody: false, defaults: [], parts: 1,
    actions: Object.fromEntries(actions.map(a => [a.name, { start: 1, end: a.frames, markers: a.markers ?? {} }])),
    ...extra,
  };
}
