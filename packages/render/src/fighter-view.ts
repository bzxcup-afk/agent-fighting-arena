import '@babylonjs/loaders/glTF/index.js';
import {
  LoadAssetContainerAsync, PBRMaterial, Quaternion, TransformNode, Vector3,
  type AnimationGroup, type AssetContainer, type Node, type Scene,
} from '@babylonjs/core';
import type { Fighter } from '@arena/sim';
import { ALL_SLOTS, type FxFile, type FxSigil } from '@arena/spec';
import { SigilView } from './sigil-view';
import { pickAnim, type AnimPick } from './anim-map';
import { currentLook, effectiveMetalCap, LOOKS } from './look';
import { applyOutline } from './post';
import type { Pose } from './presentation';

const SLOTS = new Set<string>(ALL_SLOTS);
/**
 * GLB 节点名 → 飞行道具原型的槽位（规范 §4.4：projectile_<槽位>，可带 Blender 重名后缀 .001）。
 * 多材质原型被 glTF 拆成 projectile_<槽位>_primitive<N> 子网格，它们不是原型：当成原型隐藏会让克隆出来的道具看不见。
 */
export function projectileSlotOf(name: string): string | null {
  const m = /^projectile_(.+?)(\.\d+)?$/.exec(name);
  return m && SLOTS.has(m[1]!) ? m[1]! : null;
}

/** classic 的金属度上限，保留一部分漫反射。 */
export const METAL_CAP = LOOKS.classic.metalCap;
/** 非攻击动作之间的过渡混合步数（按动画帧推进，暂停时不动） */
export const BLEND_FRAMES = 4;
/** 只往这些"平静"动作混合；进招式、受击、倒地仍然直接切 */
export const BLEND_INTO: ReadonlySet<string> = new Set(['idle', 'walk_f', 'walk_b', 'crouch']);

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
  private spineRest: Quaternion | null = null;
  private restoreSpine(): void {
    if (!this.spineRest) return;
    this.nodes.get('spine')!.rotationQuaternion!.copyFrom(this.spineRest);
    this.spineRest = null;
  }

  /** 在动画采样后施加肩胸后仰，下一次采样前还原，避免混合和暂停重复叠加。 */
  setReaction(p: Pose): void {
    const spine = this.nodes.get('spine');
    if (!spine?.rotationQuaternion || !this.nodes.has('chest') || !p.tilt) {
      this.setPose(p);
      return;
    }
    this.spineRest = spine.rotationQuaternion.clone();
    const left = this.tryWorldPos('foot_L'), right = this.tryWorldPos('foot_R');
    let foot = left && right ? (left.y < right.y ? 'foot_L' : 'foot_R') : 'pelvis';
    let low = Math.min(left?.y ?? Infinity, right?.y ?? Infinity);
    for (const name of ['toe_L', 'toe_R']) {
      const contact = this.tryWorldPos(name);
      if (contact && contact.y < low) { foot = name; low = contact.y; }
    }
    this.setPose({ ...p, dx: p.dx * .25, tilt: p.tilt * .22 }, foot);
    this.worldPos('spine');
    const axis = Vector3.TransformNormal(new Vector3(0, 0, this.root.rotation.y === 0 ? 1 : -1),
      spine.getWorldMatrix().clone().invert()).normalize();
    spine.rotationQuaternion.multiplyInPlace(Quaternion.RotationAxis(axis, p.tilt * .78));
  }
  private glowLeft = 0;
  readonly lengths: Record<string, number> = {};
  private readonly groups = new Map<string, AnimationGroup>();
  private readonly nodes = new Map<string, TransformNode>();
  private readonly protos = new Map<string, TransformNode>();
  private readonly rest: Rest[] = [];
  private readonly ownedMaterials = new Set<PBRMaterial>();
  private readonly fxMaterialsMap = new Map<string, PBRMaterial>();
  private current: AnimationGroup | null = null;
  private blend: { from: { pos: Vector3; rot: Quaternion | null }[]; left: number } | null = null;
  private lastKey = '';
  private readonly sigils = new Map<string, FxSigil>();
  private sigilView?: SigilView;

  /** opts.hideProjectiles（默认 true）：比赛/回放里原型只作克隆模板所以隐藏；预览单角色时传 false 让它可见 */
  constructor(
    scene: Scene,
    asset: AssetContainer,
    readonly prefix: string,
    opts: { hideProjectiles?: boolean; fxMaterials?: ReadonlySet<string>; sigils?: FxFile | null } = {},
  ) {
    for (const [slot, move] of Object.entries(opts.sigils?.moves ?? {})) {
      if (move?.sigil) this.sigils.set('move_' + slot, move.sigil);
    }
    if (opts.sigils?.guardSigil) {
      for (const group of ['block_stand', 'block_crouch']) {
        this.sigils.set(group, { ...opts.sigils.guardSigil, pattern: 'seal', peak: 3, radius: 420 });
      }
    }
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
      const slot = projectileSlotOf(name);
      if (!slot || this.protos.has(slot)) continue;
      this.protos.set(slot, n);
      if (opts.hideProjectiles !== false) n.setEnabled(false);
    }
    for (const g of inst.animationGroups) {
      g.stop();
      const name = g.name.startsWith(prefix) ? g.name.slice(prefix.length) : g.name;
      this.groups.set(name, g);
      this.lengths[name] = Math.round(g.to - g.from) + 1;
    }
    const look = currentLook();
    const cap = effectiveMetalCap(look, scene.environmentTexture !== null);
    const meshes = this.root.getChildMeshes();
    const clonedByOrig = new Map<PBRMaterial, PBRMaterial>();
    for (const mesh of meshes) {
      const material = mesh.material;
      if (!(material instanceof PBRMaterial)) continue;
      const origName = material.name;
      const needCap = (material.metallic ?? 1) > cap;
      const needFx = opts.fxMaterials?.has(origName) ?? false;
      if (!needCap && !needFx) continue;
      let variant = clonedByOrig.get(material);
      if (!variant) {
        variant = material.clone(prefix + origName);
        clonedByOrig.set(material, variant);
        this.ownedMaterials.add(variant);
      }
      if (needCap && (variant.metallic ?? 1) > cap) variant.metallic = cap;
      mesh.material = variant;
      this.fxMaterialsMap.set(origName, variant);
    }
    applyOutline(meshes, look);
    if (this.sigils.size) this.sigilView = new SigilView(this.pose);
  }

  get blending(): boolean { return this.blend !== null; }
  /** 取消混合并让所有骨骼回到静止姿态；下一次 show 会重新摆上当前帧 */
  cancelBlend(): void {
    this.restoreSpine();
    if (!this.blend) return;
    this.blend = null;
    this.resetRest();
  }
  private resetRest(): void {
    for (const r of this.rest) {
      r.node.position.copyFrom(r.pos);
      if (r.rot) r.node.rotationQuaternion = r.rot.clone();
      r.node.scaling.copyFrom(r.scale);
    }
  }

  show(pick: AnimPick): void {
    this.restoreSpine();
    const g = this.groups.get(pick.group);
    if (!g) return;
    const key = `${pick.group}:${pick.frame}`;
    const advanced = key !== this.lastKey;
    this.lastKey = key;
    if (advanced && this.sigilView) {
      const spec = this.sigils.get(pick.group);
      if (spec) this.sigilView.show(spec, pick.frame + 1, pick.group);
      else this.sigilView.hide();
    }
    if (g !== this.current) {
      // 切到平静动作时记下当前姿态，之后几步从它过渡过去
      this.blend = this.current && BLEND_INTO.has(pick.group)
        ? { from: this.rest.map(r => ({ pos: r.node.position.clone(), rot: r.node.rotationQuaternion?.clone() ?? null })), left: BLEND_FRAMES }
        : null;
      this.current?.stop();
      // 不同动作驱动的骨骼不一定相同，切换前全部复位，避免上一个动作的姿态残留
      this.resetRest();
      g.start(false, 1, g.from, g.to);
      g.pause();
      this.current = g;
    } else if (this.blend) {
      // 动作没驱动的骨骼不会被 goToFrame 覆盖，每次先复位，避免上一次的混合结果残留、累积
      this.resetRest();
      if (advanced && --this.blend.left <= 0) this.blend = null;
    }
    g.goToFrame(g.from + pick.frame);
    if (this.blend) {
      const t = 1 - this.blend.left / (BLEND_FRAMES + 1);
      this.rest.forEach((r, i) => {
        const f = this.blend!.from[i]!;
        r.node.position = Vector3.Lerp(f.pos, r.node.position, t);
        if (f.rot && r.node.rotationQuaternion) r.node.rotationQuaternion = Quaternion.Slerp(f.rot, r.node.rotationQuaternion, t);
      });
    }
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
  /** 受击闪白：全部网格打上白色覆盖层，frames 个模拟步后消失 */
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
      if (m === this.sigilView?.mesh) continue;
      m.renderOverlay = white || this.glowLeft > 0;
      if (white) { m.overlayColor.set(1, 1, 1); m.overlayAlpha = Math.min(0.6, this.flashLeft / 4); }
      else { m.overlayColor.set(1, 0.72, 0.3); m.overlayAlpha = 0.3; }
    }
  }

  /** 按原始材质名查找本角色独有的材质（含被金属度上限或 fx 克隆过的材质） */
  fxMaterial(name: string): PBRMaterial | undefined { return this.fxMaterialsMap.get(name); }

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
    this.sigilView?.dispose();
    for (const g of this.groups.values()) g.dispose();
    this.root.dispose(false, false); // 原始材质仍由其他视图共用。
    for (const material of this.ownedMaterials) material.dispose();
    this.ownedMaterials.clear();
    this.fxMaterialsMap.clear();
  }
}
