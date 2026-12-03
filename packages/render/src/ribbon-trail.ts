import { Mesh, StandardMaterial, VertexData, type Color3, type Scene, type Vector3 } from '@babylonjs/core';

/** 两点刀光：记最近 samples 对 (a, b) 世界坐标，连成一条带子，越旧越透明 */
export class RibbonTrail {
  readonly mesh: Mesh;
  private readonly pts: [Vector3, Vector3][] = [];

  constructor(name: string, scene: Scene, private readonly samples: number, color: Color3) {
    this.mesh = new Mesh(name, scene);
    const n = Math.max(2, samples);
    const vd = new VertexData();
    vd.positions = new Array(n * 2 * 3).fill(0);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) { const a = 2 * i; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    vd.indices = idx;
    const cols: number[] = [];
    for (let i = 0; i < n; i++) { const al = 0.85 * (1 - i / (n - 1)); cols.push(color.r, color.g, color.b, al, color.r, color.g, color.b, al); }
    vd.colors = cols;
    vd.applyToMesh(this.mesh, true);
    this.mesh.hasVertexAlpha = true;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    const mat = new StandardMaterial(`${name}_mat`, scene);
    mat.disableLighting = true;
    mat.emissiveColor = color;
    mat.backFaceCulling = false;
    this.mesh.material = mat;
  }

  get count(): number { return this.pts.length; }

  push(a: Vector3, b: Vector3): void {
    this.pts.unshift([a.clone(), b.clone()]);
    if (this.pts.length > this.samples) this.pts.pop();
    const pos = this.mesh.getVerticesData('position')!;
    const n = pos.length / 6;
    for (let i = 0; i < n; i++) {
      const [p, q] = this.pts[Math.min(i, this.pts.length - 1)]!;
      pos[6 * i] = p.x; pos[6 * i + 1] = p.y; pos[6 * i + 2] = p.z;
      pos[6 * i + 3] = q.x; pos[6 * i + 4] = q.y; pos[6 * i + 5] = q.z;
    }
    this.mesh.updateVerticesData('position', pos);
  }

  dispose(): void { this.mesh.material?.dispose(); this.mesh.dispose(); }
}
