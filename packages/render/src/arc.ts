import { Color3, Mesh, MeshBuilder, StandardMaterial, Vector3, type Scene } from '@babylonjs/core';
import type { Side } from '@arena/sim';
import type { Slot } from '@arena/spec';

export type V3 = [number, number, number];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(v: V3): V3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  return len > 1e-8 ? [v[0] / len, v[1] / len, v[2] / len] : [0, 1, 0];
}

/** 计算电弧随机种子；reduced 为 true 时不随帧变化 */
export function arcSeed(side: Side, slot: Slot, frame: number, reduced: boolean): number {
  const bucket = reduced ? 0 : Math.floor(frame / 2);
  let h = 2166136261 ^ (side + 1);
  for (let i = 0; i < slot.length; i++) {
    h = Math.imul(h ^ slot.charCodeAt(i), 16777619);
  }
  h = Math.imul(h ^ bucket, 16777619);
  return h >>> 0;
}

/** 生成电弧折线路径（第 0 条为主线，其余为分叉） */
export function buildArcPaths(
  from: V3,
  to: V3,
  opts: { jitter: number; branches: number },
  seed: number,
): V3[][] {
  const rand = mulberry32(seed);
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const dist = Math.hypot(dx, dy, dz);
  const segments = 8;

  if (dist < 1e-6) {
    const main: V3[] = [
      [from[0], from[1], from[2]],
      [to[0], to[1], to[2]],
    ];
    const branches = Array.from({ length: opts.branches }, () => [
      [from[0], from[1], from[2]] as V3,
      [to[0], to[1], to[2]] as V3,
    ]);
    return [main, ...branches];
  }

  const dir: V3 = [dx / dist, dy / dist, dz / dist];
  const ref: V3 = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize(cross(dir, ref));
  const v = normalize(cross(dir, u));
  const maxOff = opts.jitter * dist;

  const main: V3[] = [[from[0], from[1], from[2]]];
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    const env = Math.sin(Math.PI * t);
    const radius = rand() * maxOff * env;
    const theta = rand() * Math.PI * 2;
    const ou = Math.cos(theta) * radius;
    const ov = Math.sin(theta) * radius;
    main.push([
      from[0] + dx * t + u[0] * ou + v[0] * ov,
      from[1] + dy * t + u[1] * ou + v[1] * ov,
      from[2] + dz * t + u[2] * ou + v[2] * ov,
    ]);
  }
  main.push([to[0], to[1], to[2]]);

  const paths: V3[][] = [main];
  for (let b = 0; b < opts.branches; b++) {
    const startIdx = 1 + Math.floor(rand() * (segments - 2));
    const origin = main[startIdx]!;
    const branchLen = dist * (0.22 + rand() * 0.23);
    const sideAngle = rand() * Math.PI * 2;
    const sideMix = 0.45 + rand() * 0.35;
    const bDir = normalize([
      dir[0] * (1 - sideMix * 0.5) + (u[0] * Math.cos(sideAngle) + v[0] * Math.sin(sideAngle)) * sideMix,
      dir[1] * (1 - sideMix * 0.5) + (u[1] * Math.cos(sideAngle) + v[1] * Math.sin(sideAngle)) * sideMix,
      dir[2] * (1 - sideMix * 0.5) + (u[2] * Math.cos(sideAngle) + v[2] * Math.sin(sideAngle)) * sideMix,
    ]);
    const branch: V3[] = [[origin[0], origin[1], origin[2]]];
    const bSegs = 3;
    for (let k = 1; k <= bSegs; k++) {
      const bt = k / bSegs;
      const bOff = (k < bSegs ? 1 : 0.6) * maxOff * 0.45 * rand();
      const ba = rand() * Math.PI * 2;
      branch.push([
        origin[0] + bDir[0] * branchLen * bt + (u[0] * Math.cos(ba) + v[0] * Math.sin(ba)) * bOff,
        origin[1] + bDir[1] * branchLen * bt + (u[1] * Math.cos(ba) + v[1] * Math.sin(ba)) * bOff,
        origin[2] + bDir[2] * branchLen * bt + (u[2] * Math.cos(ba) + v[2] * Math.sin(ba)) * bOff,
      ]);
    }
    paths.push(branch);
  }
  return paths;
}

/** 渲染电弧折线（自发光双面细条带；无 document 时不建网格） */
export class ArcView {
  private readonly meshes = new Map<string, Mesh[]>();
  private readonly mats = new Map<string, StandardMaterial>();
  /** 每条条带建立时的路径点数（双面条带的顶点数会翻倍，不能直接拿顶点数比） */
  private readonly points = new WeakMap<Mesh, number>();

  constructor(private readonly scene: Scene) {}

  private material(hex: string): StandardMaterial {
    let mat = this.mats.get(hex);
    if (mat) return mat;
    mat = new StandardMaterial(`arcMat_${hex}`, this.scene);
    mat.emissiveColor = Color3.FromHexString(hex);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    this.mats.set(hex, mat);
    return mat;
  }

  /** 新建或原地更新一条电弧条带；instance 给出时只改顶点，不新建网格 */
  private buildStrip(name: string, pts: V3[], widthM: number, mat: StandardMaterial, instance?: Mesh): Mesh {
    const half = widthM / 2;
    const left: Vector3[] = [];
    const right: Vector3[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[Math.max(0, i - 1)]!;
      const p1 = pts[Math.min(pts.length - 1, i + 1)]!;
      const tan = normalize([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
      const camRef: V3 = Math.abs(tan[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const side = normalize(cross(tan, camRef));
      const p = pts[i]!;
      left.push(new Vector3(p[0] + side[0] * half, p[1] + side[1] * half, p[2] + side[2] * half));
      right.push(new Vector3(p[0] - side[0] * half, p[1] - side[1] * half, p[2] - side[2] * half));
    }
    if (instance) return MeshBuilder.CreateRibbon(name, { pathArray: [left, right], instance });
    const mesh = MeshBuilder.CreateRibbon(name, { pathArray: [left, right], sideOrientation: Mesh.DOUBLESIDE, updatable: true }, this.scene);
    mesh.isPickable = false;
    mesh.material = mat;
    this.points.set(mesh, pts.length);
    return mesh;
  }

  sync(items: { key: string; paths: V3[][]; widthM: number; color: string }[]): void {
    if (typeof document === 'undefined') return;
    const activeKeys = new Set(items.map(x => x.key));
    for (const [key, list] of this.meshes) {
      if (!activeKeys.has(key)) {
        for (const m of list) m.dispose();
        this.meshes.delete(key);
      }
    }
    for (const item of items) {
      const old = this.meshes.get(item.key);
      const mat = this.material(item.color);
      // 路径条数、每条点数都没变时原地更新顶点，避免每个显示帧销毁重建网格
      const reusable = !!old && old.length === item.paths.length && old.every((m, i) => m.material === mat
        && this.points.get(m) === item.paths[i]!.length);
      if (old && !reusable) for (const m of old) m.dispose();
      const list = item.paths.map((pts, idx) =>
        this.buildStrip(`arc_${item.key}_${idx}`, pts, idx === 0 ? item.widthM : item.widthM * 0.6, mat, reusable ? old![idx] : undefined),
      );
      this.meshes.set(item.key, list);
    }
  }

  clear(): void {
    for (const list of this.meshes.values()) for (const m of list) m.dispose();
    this.meshes.clear();
  }

  dispose(): void {
    this.clear();
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
  }
}
