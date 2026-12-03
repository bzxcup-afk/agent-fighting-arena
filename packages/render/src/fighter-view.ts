import '@babylonjs/loaders/glTF/index.js';
import {
  LoadAssetContainerAsync, PBRMaterial, Quaternion, TransformNode, Vector3,
  type AnimationGroup, type AssetContainer, type Node, type Scene,
} from '@babylonjs/core';
import type { Fighter } from '@arena/sim';
import { pickAnim, type AnimPick } from './anim-map';
import type { Pose } from './presentation';

/** 没有环境图时纯金属只剩高光、整体发黑；压到这个上限保留一部分漫反射 */
export const METAL_CAP = 0.75;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** 加载角色 GLB。字符串当 URL；字节数组转成 data URL（Node 测试用） */
export function loadFighterAsset(scene: Scene, src: string | Uint8Array): Promise<AssetContainer> {
  const url = typeof src === 'string' ? src : `data:model/gltf-binary;base64,${toBase64(src)}`;
  return LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
}

interface Rest { node: TransformNode; pos: Vector3; rot: Quaternion | null; scale: Vector3 }

export class FighterView {
  readonly root: TransformNode;
  /** 根节点和模型之间的姿态层：倾斜绕骨骼旋转，不碰动画驱动的骨骼 */
  private readonly pose: TransformNode;
  private readonly base = new Vector3();
  private flashLeft = 0;
  private glowLeft = 0;
  readonly lengths: Record<string, number> = {};
  private readonly groups = new Map<string, AnimationGroup>();
  private readonly nodes = new Map<string, TransformNode>();
  private readonly protos = new Map<string, TransformNode>();
  private readonly rest: Rest[] = [];
  private current: AnimationGroup | null = null;

  /** opts.hideProjectiles（默认 true）：比赛/回放里原型只作克隆模板所以隐藏；预览单角色时传 false 让它可见 */
  constructor(scene: Scene, asset: AssetContainer, readonly prefix: string, opts: { hideProjectiles?: boolean } = {}) {
    this.root = new TransformNode(`${prefix}holder`, scene);
    this.pose = new TransformNode(`${prefix}pose`, scene);
    this.pose.parent = this.root;
    const inst = asset.instantiateModelsToScene(n => prefix + n, false, { doNotInstantiate: true });
    for (const r of inst.rootNodes) r.parent = this.pose;
    for (const r of inst.rootNodes) {
      for (const n of [r, ...r.getDescendants(false)] as Node[]) {
        if (!(n instanceof TransformNode)) continue;
        this.nodes.set(n.name.startsWith(prefix) ? n.name.slice(prefix.length) : n.name, n);
        this.rest.push({ node: n, pos: n.position.clone(), rot: n.rotationQuaternion?.clone() ?? null, scale: n.scaling.clone() });
      }
    }
    // 飞行道具原型（规范 §4.4：GLB 里的 projectile_<槽位>）：常态隐藏，由 ProjectileView 克隆
    for (const [name, n] of this.nodes) {
      const m = /^projectile_(.+?)(\.\d+)?$/.exec(name);
      if (!m || this.protos.has(m[1]!)) continue;
      this.protos.set(m[1]!, n);
      if (opts.hideProjectiles !== false) n.setEnabled(false);
    }
    for (const g of inst.animationGroups) {
      g.stop();
      const name = g.name.startsWith(prefix) ? g.name.slice(prefix.length) : g.name;
      this.groups.set(name, g);
      this.lengths[name] = Math.round(g.to - g.from) + 1;
    }
    for (const m of this.root.getChildMeshes()) {
      const mat = m.material;
      if (mat instanceof PBRMaterial && (mat.metallic ?? 1) > METAL_CAP) mat.metallic = METAL_CAP;
    }
  }

  show(pick: AnimPick): void {
    const g = this.groups.get(pick.group);
    if (!g) return;
    if (g !== this.current) {
      this.current?.stop();
      // 不同动作驱动的骨骼不一定相同，切换前全部复位，避免上一个动作的姿态残留
      for (const r of this.rest) {
        r.node.position.copyFrom(r.pos);
        if (r.rot) r.node.rotationQuaternion = r.rot.clone();
        r.node.scaling.copyFrom(r.scale);
      }
      g.start(false, 1, g.from, g.to);
      g.pause();
      this.current = g;
    }
    g.goToFrame(g.from + pick.frame);
  }

  /** 参数为模拟单位（u） */
  place(x: number, y: number, facing: 1 | -1): void {
    this.base.set(x / 1000, y / 1000, 0);
    this.root.position.copyFrom(this.base);
    this.root.rotation.y = facing === 1 ? 0 : Math.PI;
  }

  update(f: Fighter, x = f.x, y = f.y, opts: { holdFirst?: number } = {}): void {
    this.show(pickAnim(f, this.lengths, opts));
    this.place(x, y, f.facing);
  }

  /** 骨骼在根坐标里的位置（米；x 沿面朝方向）。取不到骨骼时返回原点 */
  pivotOf(name: string): { x: number; y: number } {
    if (!this.nodes.has(name)) return { x: 0, y: 0 };
    const w = this.worldPos(name);
    const rp = this.root.getAbsolutePosition();
    const sign = this.root.rotation.y === 0 ? 1 : -1;
    return { x: (w.x - rp.x) * sign, y: w.y - rp.y };
  }

  /** 叠加姿态：dx/dy 为世界方向的位移（米）；tilt 绕 pivot 骨骼旋转，正 = 相对面朝方向向后仰 */
  setPose(p: Pose, pivot = 'chest'): void {
    this.pose.position.set(0, 0, 0);
    this.pose.rotation.set(0, 0, 0);
    this.root.position.copyFrom(this.base);
    if (p.dx === 0 && p.dy === 0 && p.tilt === 0) return;
    if (p.tilt !== 0) {
      const c = this.pivotOf(pivot); // 在零姿态下量
      const cos = Math.cos(p.tilt), sin = Math.sin(p.tilt);
      this.pose.rotation.z = p.tilt;
      this.pose.position.set(c.x - (c.x * cos - c.y * sin), c.y - (c.x * sin + c.y * cos), 0);
    }
    this.root.position.set(this.base.x + p.dx, this.base.y + p.dy, this.base.z);
  }

  get isGlowing(): boolean { return this.glowLeft > 0; }
  /** 受击闪白：全部网格打上白色覆盖层，frames 个渲染帧后消失 */
  flash(frames: number): void { this.flashLeft = Math.max(this.flashLeft, frames); this.applyFlash(); }
  /** 大招高亮：暖色覆盖层，frames 个模拟帧后消失（受击闪白优先） */
  highlight(frames: number): void { this.glowLeft = Math.max(this.glowLeft, frames); this.applyFlash(); }
  clearFlash(): void { this.flashLeft = 0; this.glowLeft = 0; this.applyFlash(); }
  tickFlash(): void {
    if (this.flashLeft > 0) { this.flashLeft--; this.applyFlash(); }
  }
  /** 大招高亮按模拟帧倒数：每次 step 调一次 */
  tickGlow(): void {
    if (this.glowLeft > 0) { this.glowLeft--; this.applyFlash(); }
  }
  private applyFlash(): void {
    const white = this.flashLeft > 0;
    for (const m of this.root.getChildMeshes()) {
      m.renderOverlay = white || this.glowLeft > 0;
      if (white) { m.overlayColor.set(1, 1, 1); m.overlayAlpha = Math.min(0.6, this.flashLeft / 4); }
      else { m.overlayColor.set(1, 0.72, 0.3); m.overlayAlpha = 0.3; }
    }
  }

  /** 飞行道具外观的原型节点（默认已隐藏）；没有返回 undefined */
  projectileProto(slot: string): TransformNode | undefined { return this.protos.get(slot); }

  /** 按骨骼名（不带前缀）取节点 */
  node(name: string): TransformNode | undefined { return this.nodes.get(name); }

  /** 同 worldPos，但角色没有这根骨骼时返回 null（模型自己造的角色可能少骨骼） */
  tryWorldPos(name: string): Vector3 | null { return this.nodes.has(name) ? this.worldPos(name) : null; }

  /** 骨骼的世界坐标（米）。从根往下逐级强制重算，保证读到本帧的值 */
  worldPos(name: string): Vector3 {
    const n = this.nodes.get(name);
    if (!n) throw new Error(`角色视图里没有节点 ${name}`);
    const chain: TransformNode[] = [];
    for (let p: Node | null = n; p; p = p.parent) if (p instanceof TransformNode) chain.unshift(p);
    for (const c of chain) c.computeWorldMatrix(true);
    return n.getAbsolutePosition().clone();
  }

  dispose(): void {
    for (const g of this.groups.values()) g.dispose();
    this.root.dispose(false, false); // 材质由两名玩家的实例共用，不能一起销毁
  }
}
