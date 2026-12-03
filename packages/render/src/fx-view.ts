import {
  Color3, Color4, ParticleSystem, StandardMaterial, TrailMesh, TransformNode, Vector3,
  type DynamicTexture, type Scene,
} from '@babylonjs/core';
import type { Side, World } from '@arena/sim';
import type { FxEmitter, FxFile, Slot } from '@arena/spec';
import { dotTexture } from './effects';
import { fxCues } from './fx';
import type { FighterView } from './fighter-view';
import { RibbonTrail } from './ribbon-trail';

const rgb = (hex: string) => Color3.FromHexString(hex);
const rgba = (hex: string, a = 1) => { const c = rgb(hex); return new Color4(c.r, c.g, c.b, a); };

/** fx.json 的发射器与拖尾。没有 document（Node 测试）时什么都不做 */
export class FxView {
  private readonly systems = new Map<string, ParticleSystem>();
  private readonly trails = new Map<string, { gen: TransformNode | null; mesh: TrailMesh | null; ribbon: RibbonTrail | null; lastFrame: number }>();
  private readonly tex: DynamicTexture | null;

  constructor(private readonly scene: Scene, private readonly views: [FighterView, FighterView], private readonly fx: readonly [FxFile | null, FxFile | null]) {
    this.tex = typeof document === 'undefined' ? null : dotTexture(scene);
  }

  private system(side: Side, slot: Slot, index: number): ParticleSystem | null {
    if (!this.tex) return null;
    const key = `${side}:${slot}:${index}`;
    let ps = this.systems.get(key);
    if (ps) return ps;
    const e: FxEmitter = this.fx[side]!.moves[slot]!.emitters![index]!;
    ps = new ParticleSystem(`fx_${key}`, e.count, this.scene);
    ps.particleTexture = this.tex;
    ps.emitter = Vector3.Zero();
    ps.color1 = rgba(e.colors[0]!);
    ps.color2 = rgba(e.colors[1]!);
    ps.colorDead = rgba(e.colors[2] ?? e.colors[1]!, 0);
    ps.minSize = (e.size / 1000) * 0.6;
    ps.maxSize = e.size / 1000;
    ps.minLifeTime = (e.lifetime / 60) * 0.6;
    ps.maxLifeTime = e.lifetime / 60;
    ps.minEmitPower = (e.speed / 1000) * 0.5;
    ps.maxEmitPower = e.speed / 1000;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    if (e.shape === 'sphere') ps.createSphereEmitter(e.size / 1000);
    else if (e.shape === 'cone') ps.createConeEmitter(e.size / 1000, Math.PI / 4);
    else ps.createPointEmitter(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
    ps.emitRate = 0;
    ps.manualEmitCount = 0;
    ps.start();
    this.systems.set(key, ps);
    return ps;
  }

  private placeAt(ps: ParticleSystem, side: Side, bone: string): boolean {
    if (!this.views[side].node(bone)) return false;
    (ps.emitter as Vector3).copyFrom(this.views[side].worldPos(bone));
    return true;
  }

  /** 每个显示帧调用：持续发射器跟随骨骼，拖尾在生效段显示 */
  update(w: World): void {
    const { streams, trails } = fxCues(w, this.fx);
    const on = new Set(streams.map(c => `${c.side}:${c.slot}:${c.index}`));
    for (const [key, ps] of this.systems) if (!on.has(key)) ps.emitRate = 0;
    for (const c of streams) {
      const ps = this.system(c.side, c.slot, c.index);
      const e = this.fx[c.side]!.moves[c.slot]!.emitters![c.index]!;
      if (ps && this.placeAt(ps, c.side, e.bone)) ps.emitRate = (e.count * 60) / e.lifetime;
    }
    const want = new Set(trails.map(t => `${t.side}:${t.slot}`));
    for (const [key, t] of this.trails) if (!want.has(key)) { this.disposeTrail(t); this.trails.delete(key); }
    for (const t of trails) {
      const key = `${t.side}:${t.slot}`;
      if (this.trails.has(key)) continue;
      const spec = this.fx[t.side]!.moves[t.slot]!.trail!;
      if (spec.to) {
        if (!this.views[t.side].node(spec.bone) || !this.views[t.side].node(spec.to)) continue;
        this.trails.set(key, { gen: null, mesh: null, ribbon: new RibbonTrail(`ribbon_${key}`, this.scene, spec.length, rgb(spec.color)), lastFrame: -1 });
        continue;
      }
      if (!this.tex) continue;
      const bone = this.views[t.side].node(spec.bone);
      if (!bone) continue;
      const gen = new TransformNode(`trailgen_${key}`, this.scene);
      gen.parent = bone;
      const mesh = new TrailMesh(`trail_${key}`, gen, this.scene, spec.width / 1000, spec.length, true);
      const mat = new StandardMaterial(`trailmat_${key}`, this.scene);
      mat.emissiveColor = rgb(spec.color);
      mat.disableLighting = true;
      mat.alpha = 0.7;
      mesh.material = mat;
      this.trails.set(key, { gen, mesh, ribbon: null, lastFrame: -1 });
    }
    // 刀光按模拟帧推进（暂停时不增长）
    for (const [key, t] of this.trails) {
      if (!t.ribbon || t.lastFrame === w.frame) continue;
      t.lastFrame = w.frame;
      if (w.hitstop > 0) continue; // 命中停顿：w.frame 仍在走，但骨骼没动，推进会让色带塌成一点
      const side = Number(key.split(':')[0]) as Side;
      const slot = key.slice(key.indexOf(':') + 1) as Slot;
      const spec = this.fx[side]!.moves[slot]!.trail!;
      t.ribbon.push(this.views[side].worldPos(spec.bone), this.views[side].worldPos(spec.to!));
    }
  }

  private disposeTrail(t: { gen: TransformNode | null; mesh: TrailMesh | null; ribbon: RibbonTrail | null }): void {
    t.mesh?.dispose(); t.gen?.dispose(); t.ribbon?.dispose();
  }

  /** 清掉所有拖尾（重开 / 拖动时） */
  clearTrails(): void {
    for (const t of this.trails.values()) this.disposeTrail(t);
    this.trails.clear();
  }

  /** 每次 step 之后调用：命中 / 被防时在挂点爆发 */
  onStep(w: World): void {
    for (const c of fxCues(w, this.fx).bursts) {
      const ps = this.system(c.side, c.slot, c.index);
      const e = this.fx[c.side]!.moves[c.slot]!.emitters![c.index]!;
      if (ps && this.placeAt(ps, c.side, e.bone)) ps.manualEmitCount = e.count;
    }
  }

  dispose(): void {
    for (const ps of this.systems.values()) ps.dispose();
    this.clearTrails();
  }
}

/** 增益光环：攻击增益红色、防御增益蓝色，挂在胸口 */
export class StatusFx {
  private readonly aura: (ParticleSystem | null)[] = [null, null];

  constructor(private readonly scene: Scene, private readonly views: [FighterView, FighterView]) {
    if (typeof document === 'undefined') return;
    const tex = dotTexture(scene);
    for (const side of [0, 1] as const) {
      const ps = new ParticleSystem(`aura_${side}`, 120, scene);
      ps.particleTexture = tex;
      ps.emitter = Vector3.Zero();
      ps.createSphereEmitter(0.35);
      ps.minSize = 0.04; ps.maxSize = 0.1;
      ps.minLifeTime = 0.3; ps.maxLifeTime = 0.6;
      ps.minEmitPower = 0.2; ps.maxEmitPower = 0.6;
      ps.gravity = new Vector3(0, 1.5, 0);
      ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      ps.emitRate = 0;
      ps.start();
      this.aura[side] = ps;
    }
  }

  update(w: World): void {
    for (const side of [0, 1] as const) {
      const ps = this.aura[side];
      if (!ps) continue;
      const b = w.fighters[side].buff;
      ps.emitRate = b ? 120 : 0;
      if (!b) continue;
      const c = b.kind === 'damage' ? new Color4(1, 0.35, 0.2, 1) : new Color4(0.3, 0.6, 1, 1);
      ps.color1 = c; ps.color2 = c; ps.colorDead = new Color4(c.r, c.g, c.b, 0);
      if (this.views[side].node('chest')) (ps.emitter as Vector3).copyFrom(this.views[side].worldPos('chest'));
    }
  }

  dispose(): void { for (const ps of this.aura) ps?.dispose(); }
}
