import '@babylonjs/loaders/glTF/index.js';
import {
  LoadAssetContainerAsync, Quaternion, TransformNode, Vector3,
  type AnimationGroup, type AssetContainer, type Node, type Scene,
} from '@babylonjs/core';
import type { Fighter } from '@arena/sim';
import { pickAnim, type AnimPick } from './anim-map';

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
  readonly lengths: Record<string, number> = {};
  private readonly groups = new Map<string, AnimationGroup>();
  private readonly nodes = new Map<string, TransformNode>();
  private readonly rest: Rest[] = [];
  private current: AnimationGroup | null = null;

  constructor(scene: Scene, asset: AssetContainer, readonly prefix: string) {
    this.root = new TransformNode(`${prefix}holder`, scene);
    const inst = asset.instantiateModelsToScene(n => prefix + n, false, { doNotInstantiate: true });
    for (const r of inst.rootNodes) r.parent = this.root;
    for (const r of inst.rootNodes) {
      for (const n of [r, ...r.getDescendants(false)] as Node[]) {
        if (!(n instanceof TransformNode)) continue;
        this.nodes.set(n.name.startsWith(prefix) ? n.name.slice(prefix.length) : n.name, n);
        this.rest.push({ node: n, pos: n.position.clone(), rot: n.rotationQuaternion?.clone() ?? null, scale: n.scaling.clone() });
      }
    }
    for (const g of inst.animationGroups) {
      g.stop();
      const name = g.name.startsWith(prefix) ? g.name.slice(prefix.length) : g.name;
      this.groups.set(name, g);
      this.lengths[name] = Math.round(g.to - g.from) + 1;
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
    this.root.position.set(x / 1000, y / 1000, 0);
    this.root.rotation.y = facing === 1 ? 0 : Math.PI;
  }

  update(f: Fighter, x = f.x, y = f.y): void {
    this.show(pickAnim(f, this.lengths));
    this.place(x, y, f.facing);
  }

  /** 按骨骼名（不带前缀）取节点 */
  node(name: string): TransformNode | undefined { return this.nodes.get(name); }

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
