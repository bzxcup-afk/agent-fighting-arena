import { Color4, MeshBuilder, Vector3, type LinesMesh, type Material, type Scene } from '@babylonjs/core';
import type { World } from '@arena/sim';
import { debugShapes, type DebugShape } from './debug';

const COLORS: Record<DebugShape['kind'], Color4> = {
  hurt: new Color4(0.2, 1, 0.3, 1),
  push: new Color4(1, 1, 0.2, 1),
  ext: new Color4(0.2, 0.9, 1, 1),
  hit: new Color4(1, 0.2, 0.2, 1),
  proj: new Color4(1, 0.4, 1, 1),
};
const Z = 0.5; // 画在角色前面（镜头在 +Z）
const SEG = 24;

export class DebugView {
  mesh: LinesMesh | null = null;
  private mat: Material | null = null;
  constructor(private readonly scene: Scene) {}

  update(w: World | null): void {
    this.mesh?.dispose(false, false, true);
    this.mesh = null;
    if (!w) return;
    const lines: Vector3[][] = [];
    const colors: Color4[][] = [];
    for (const s of debugShapes(w)) {
      let pts: Vector3[];
      if ('box' in s) {
        const { x0, x1, y0, y1 } = s.box;
        pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => new Vector3(x! / 1000, y! / 1000, Z));
      } else {
        const { x, y, r } = s.circle;
        pts = Array.from({ length: SEG + 1 }, (_, k) => {
          const a = (k / SEG) * Math.PI * 2;
          return new Vector3((x + r * Math.cos(a)) / 1000, (y + r * Math.sin(a)) / 1000, Z);
        });
      }
      lines.push(pts);
      colors.push(pts.map(() => COLORS[s.kind]));
    }
    if (!lines.length) return;
    this.mesh = MeshBuilder.CreateLineSystem(
      'debugLines',
      { lines, colors, useVertexAlpha: false, material: this.mat ?? undefined },
      this.scene,
    );
    this.mat ??= this.mesh.material;
    this.mesh.renderingGroupId = 1;
    this.mesh.isPickable = false;
  }

  dispose(): void {
    this.mesh?.dispose(false, false, true);
    this.mesh = null;
    this.mat?.dispose(false, false, true);
    this.mat = null;
  }
}
