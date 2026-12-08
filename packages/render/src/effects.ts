import {
  Color3, Color4, DynamicTexture, MeshBuilder, ParticleSystem, StandardMaterial, TransformNode, Vector3,
  type Mesh, type Scene,
} from '@babylonjs/core';
import type { World as SimWorld } from '@arena/sim';

const SIDE_COLOR = [new Color3(1, 0.55, 0.15), new Color3(0.2, 0.75, 1)] as const;
export type SparkKind = 'hit' | 'counter' | 'block' | 'catch' | 'teleport' | 'slam';

export function dotTexture(scene: Scene): DynamicTexture {
  const t = new DynamicTexture('sparkTex', 64, scene, false);
  const ctx = t.getContext();
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  t.hasAlpha = true;
  t.update();
  return t;
}

/** 沿 Y 轴拉长的亮条贴图（配合 BILLBOARDMODE_STRETCHED 沿速度方向拉长） */
export function streakTexture(scene: Scene): DynamicTexture {
  const t = new DynamicTexture('streakTex', 64, scene, false);
  const ctx = t.getContext();
  ctx.save();
  ctx.translate(32, 32);
  ctx.scale(0.45, 1);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-32, -32, 64, 64);
  ctx.restore();
  t.hasAlpha = true;
  t.update();
  return t;
}

/** 软烟团贴图：多团柔和径向渐变叠加 */
export function smokeTexture(scene: Scene): DynamicTexture {
  const t = new DynamicTexture('smokeTex', 64, scene, false);
  const ctx = t.getContext();
  const puffs: [number, number, number, number][] = [
    [32, 32, 28, 0.85],
    [23, 28, 19, 0.55],
    [41, 30, 18, 0.55],
    [31, 41, 19, 0.48],
  ];
  for (const [cx, cy, r, a] of puffs) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.55, `rgba(255,255,255,${a * 0.45})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  t.hasAlpha = true;
  t.update();
  return t;
}

/** 命中 / 防御火花。没有 document（Node 测试）时不创建粒子 */
export class Sparks {
  private readonly systems = new Map<SparkKind, ParticleSystem>();

  constructor(scene: Scene) {
    if (typeof document === 'undefined') return;
    const tex = dotTexture(scene);
    const make = (kind: SparkKind, c1: Color4, c2: Color4): ParticleSystem => {
      const ps = new ParticleSystem(`spark_${kind}`, 200, scene);
      ps.particleTexture = tex;
      ps.emitter = Vector3.Zero();
      ps.color1 = c1; ps.color2 = c2; ps.colorDead = new Color4(0, 0, 0, 0);
      ps.minSize = 0.04; ps.maxSize = 0.14;
      ps.minLifeTime = 0.12; ps.maxLifeTime = 0.3;
      ps.minEmitPower = 2; ps.maxEmitPower = 5;
      ps.direction1 = new Vector3(-1, -1, -1); ps.direction2 = new Vector3(1, 1, 1);
      ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      ps.emitRate = 0;
      ps.manualEmitCount = 0;
      ps.start();
      this.systems.set(kind, ps);
      return ps;
    };
    make('hit', new Color4(1, 0.9, 0.5, 1), new Color4(1, 0.4, 0.1, 1));
    make('counter', new Color4(1, 1, 0.8, 1), new Color4(1, 0.75, 0.1, 1));
    make('block', new Color4(0.6, 0.85, 1, 1), new Color4(0.3, 0.5, 1, 1));
    make('catch', new Color4(1, 1, 0.85, 1), new Color4(1, 0.8, 0.3, 1));
    make('teleport', new Color4(0.75, 0.5, 1, 1), new Color4(0.35, 0.2, 0.8, 1));
    // 地面尘土：灰白、向两侧扩散、停留更久
    const slam = make('slam', new Color4(0.85, 0.82, 0.75, 0.9), new Color4(0.5, 0.48, 0.45, 0.6));
    slam.direction1 = new Vector3(-1, 0.1, -0.2); slam.direction2 = new Vector3(1, 0.4, 0.2);
    slam.minLifeTime = 0.3; slam.maxLifeTime = 0.6; slam.minSize = 0.1; slam.maxSize = 0.25;
    slam.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  }

  /** 位置为模拟单位 */
  burst(kind: SparkKind, x: number, y: number, power = 1): void {
    const ps = this.systems.get(kind);
    if (!ps) return;
    (ps.emitter as Vector3).set(x / 1000, y / 1000, 0.3);
    const base = kind === 'hit' ? 40 : kind === 'counter' ? 60 : kind === 'teleport' ? 60 : kind === 'catch' ? 50 : kind === 'slam' ? 60 : 20;
    ps.manualEmitCount = Math.round(base * power);
    if (kind !== 'slam') { ps.minSize = 0.04 * power; ps.maxSize = 0.14 * power; } // 尺寸也随力度：轻击小、重击大
  }

  dispose(): void { for (const ps of this.systems.values()) ps.dispose(); }
}

/** 两个角色脚下的颜色圆环（P1 橙、P2 蓝）：镜像战里也分得清谁是谁 */
export class SideMarkers {
  readonly discs: [Mesh, Mesh];

  constructor(scene: Scene) {
    const make = (i: number): Mesh => {
      const d = MeshBuilder.CreateDisc(`marker${i}`, { radius: 0.45, tessellation: 40 }, scene);
      d.rotation.x = Math.PI / 2;
      d.position.y = 0.01;
      d.isPickable = false;
      const m = new StandardMaterial(`markerMat${i}`, scene);
      m.emissiveColor = SIDE_COLOR[i]!;
      m.diffuseColor = SIDE_COLOR[i]!;
      m.disableLighting = true;
      m.alpha = 0.7;
      d.material = m;
      return d;
    };
    this.discs = [make(0), make(1)];
  }

  /** 位置为模拟单位（u），已含插值 */
  update(xs: readonly [number, number]): void {
    this.discs[0].position.x = xs[0] / 1000;
    this.discs[1].position.x = xs[1] / 1000;
  }
}

export type ProtoOf = (slot: string) => TransformNode | undefined;

/** 飞行道具：有 GLB 原型的用原型克隆，否则用按需扩容的发光球 */
export class ProjectileView {
  readonly meshes: Mesh[] = [];
  readonly custom: (TransformNode | null)[] = [];
  private readonly keys: string[] = [];
  private readonly mats: StandardMaterial[];

  constructor(private readonly scene: Scene) {
    this.mats = SIDE_COLOR.map((c, i) => {
      const m = new StandardMaterial(`projMat${i}`, scene);
      m.emissiveColor = c;
      m.diffuseColor = c;
      m.disableLighting = true;
      return m;
    });
  }

  update(w: SimWorld, protos?: readonly [ProtoOf, ProtoOf]): void {
    while (this.meshes.length < w.projectiles.length) {
      this.meshes.push(MeshBuilder.CreateSphere(`proj${this.meshes.length}`, { diameter: 1, segments: 12 }, this.scene));
    }
    const n = Math.max(this.meshes.length, this.custom.length);
    for (let i = 0; i < n; i++) {
      const p = w.projectiles[i];
      const proto = p ? protos?.[p.owner]?.(p.slot) : undefined;
      // 道具消失时保留克隆（只隐藏），换成别的外观时才销毁重建
      const key = !p ? (this.keys[i] ?? '') : proto ? `${p.owner}:${p.slot}` : '';
      if (this.keys[i] !== key) {
        this.custom[i]?.dispose();
        this.custom[i] = proto ? this.cloneOf(proto, i) : null;
        this.keys[i] = key;
      }
      const c = this.custom[i] ?? null;
      c?.setEnabled(!!p);
      this.meshes[i]?.setEnabled(!!p && !c);
      if (!p) continue;
      if (c) {
        c.position.set(p.x / 1000, p.y / 1000, 0);
        c.rotation.set(0, p.vx < 0 ? Math.PI : 0, -p.life * 0.15); // 朝飞行方向，顺带自转
        continue;
      }
      const m = this.meshes[i]!;
      m.position.set(p.x / 1000, p.y / 1000, 0);
      m.scaling.setAll((p.r * 2) / 1000);
      m.material = this.mats[p.owner]!;
    }
  }

  /** 克隆原型：脱离骨骼，保留原型在世界里的缩放 */
  private cloneOf(proto: TransformNode, i: number): TransformNode {
    proto.computeWorldMatrix(true);
    const scale = proto.absoluteScaling.clone();
    const c = proto.clone(`projSkin${i}`, null)!;
    c.parent = null; // clone(name, null) 在 Mesh 上仍保留原父节点（骨骼），必须显式脱离
    c.rotationQuaternion = null;
    c.scaling.copyFrom(scale);
    c.setEnabled(true);
    return c;
  }
}
