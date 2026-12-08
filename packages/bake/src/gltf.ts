import { NodeIO, type Animation, type Document, type Node } from '@gltf-transform/core';
import { IDENTITY_Q, qmul, qrot, qslerp, type Q, type V3 } from './math';

export interface Rig {
  doc: Document;
  /** 场景里可达的节点（按名字，取第一个）；不在场景里的节点不会出现 */
  nodes: Map<string, Node>;
  /** 场景里出现不止一次的节点名 */
  duplicates: string[];
  anims: Map<string, Animation>;
  roots: Node[];
}
export interface WorldPose { pos: Map<string, V3>; rot: Map<string, Q> }

type Path = 'translation' | 'rotation' | 'scale';
interface Track { times: ArrayLike<number>; values: ArrayLike<number>; interp: string; size: number }

export async function readRig(bytes: Uint8Array): Promise<Rig> {
  const doc = await new NodeIO().readBinary(bytes);
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const roots = scene ? scene.listChildren() : [];
  const nodes = new Map<string, Node>();
  const duplicates = new Set<string>();
  const visit = (n: Node) => {
    if (nodes.has(n.getName())) duplicates.add(n.getName());
    else nodes.set(n.getName(), n);
    n.listChildren().forEach(visit);
  };
  roots.forEach(visit);
  const anims = new Map(root.listAnimations().map(a => [a.getName(), a] as const));
  return { doc, nodes, duplicates: [...duplicates], anims, roots };
}

/** 动作帧 f（从 1 开始）对应的采样时间 */
export const frameTime = (f: number, fps = 60): number => (f - 1) / fps;

function sampleTrack(tr: Track, t: number): number[] {
  const { times, values, interp, size } = tr;
  const cubic = interp === 'CUBICSPLINE';
  const stride = cubic ? size * 3 : size;
  const off = cubic ? size : 0;
  const at = (k: number) => Array.from({ length: size }, (_, c) => values[k * stride + off + c]!);
  const n = times.length;
  if (t <= times[0]!) return at(0);
  if (t >= times[n - 1]!) return at(n - 1);
  let k = 0;
  while (times[k + 1]! < t) k++;
  if (interp === 'STEP') return at(k);
  const u = (t - times[k]!) / (times[k + 1]! - times[k]!);
  const a = at(k);
  const b = at(k + 1);
  return size === 4 ? qslerp(a as Q, b as Q, u) : a.map((v, c) => v + (b[c]! - v) * u);
}

const trackCache = new WeakMap<Animation, Map<Node, Partial<Record<Path, Track>>>>();
function tracksOf(anim: Animation): Map<Node, Partial<Record<Path, Track>>> {
  const hit = trackCache.get(anim);
  if (hit) return hit;
  const out = new Map<Node, Partial<Record<Path, Track>>>();
  for (const ch of anim.listChannels()) {
    const node = ch.getTargetNode();
    const path = ch.getTargetPath() as Path | 'weights';
    const s = ch.getSampler();
    if (!node || !s || path === 'weights') continue;
    const entry = out.get(node) ?? {};
    entry[path] = {
      times: s.getInput()!.getArray()!, values: s.getOutput()!.getArray()!,
      interp: s.getInterpolation(), size: path === 'rotation' ? 4 : 3,
    };
    out.set(node, entry);
  }
  trackCache.set(anim, out);
  return out;
}

/** 在时间 t 求所有节点的世界位置和世界旋转；anim 为 null 时得到静止姿态 */
export function sampleWorld(rig: Rig, anim: Animation | null, t: number): WorldPose {
  const tracks = anim ? tracksOf(anim) : new Map<Node, Partial<Record<Path, Track>>>();
  const pos = new Map<string, V3>();
  const rot = new Map<string, Q>();
  const visit = (n: Node, pp: V3, pr: Q, ps: V3) => {
    const tr = tracks.get(n);
    const lt = (tr?.translation ? sampleTrack(tr.translation, t) : n.getTranslation()) as V3;
    const lr = (tr?.rotation ? sampleTrack(tr.rotation, t) : n.getRotation()) as Q;
    const ls = (tr?.scale ? sampleTrack(tr.scale, t) : n.getScale()) as V3;
    const d = qrot(pr, [lt[0] * ps[0], lt[1] * ps[1], lt[2] * ps[2]]);
    const p: V3 = [pp[0] + d[0], pp[1] + d[1], pp[2] + d[2]];
    const r = qmul(pr, lr);
    pos.set(n.getName(), p);
    rot.set(n.getName(), r);
    for (const c of n.listChildren()) visit(c, p, r, [ps[0] * ls[0], ps[1] * ls[1], ps[2] * ls[2]]);
  };
  for (const r of rig.roots) visit(r, [0, 0, 0], IDENTITY_Q, [1, 1, 1]);
  return { pos, rot };
}

/** 读出 glb 中所有具名材质的名称 */
export function glbMaterialNames(rig: Rig): Set<string> {
  return new Set(rig.doc.getRoot().listMaterials().map(m => m.getName()).filter(n => n.length > 0));
}

/** 同步从 GLB 字节流的 JSON chunk 读取具名材质的名称 */
export function glbMaterialNamesFromBytes(bytes: Uint8Array): Set<string> {
  if (bytes.byteLength < 20) return new Set();
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(16, true) !== 0x4e4f534a) return new Set();
  const jsonLen = dv.getUint32(12, true);
  if (20 + jsonLen > bytes.byteLength) return new Set();
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen))) as { materials?: { name?: unknown }[] };
  const names = new Set<string>();
  for (const m of json.materials ?? []) {
    if (typeof m?.name === 'string' && m.name.length > 0) names.add(m.name);
  }
  return names;
}
