import {
  AbstractMesh, Color3, Color4, ParticleSystem, StandardMaterial, TrailMesh, TransformNode, Vector3,
  type DynamicTexture, type Scene,
} from '@babylonjs/core';
import type { Side, World, Projectile } from '@arena/sim';
import type { FxEmitter, FxFile, FxProjectileEmitter, Slot } from '@arena/spec';
import { arcSeed, ArcView, buildArcPaths, type V3 } from './arc';
import { DynamicLightPool, needsDynamicLights } from './dynamic-light';
import { dotTexture, smokeTexture, streakTexture, type ProjectileView } from './effects';
import { fxCues } from './fx';
import { FxTimeline } from './fx-timeline';
import type { FighterView } from './fighter-view';
import { lightLevel } from './light-curve';
import { particleParams, type ParticleParams, type ParticleTextureKind } from './particle-style';
import { RibbonTrail } from './ribbon-trail';

const rgb = (hex: string) => Color3.FromHexString(hex);
const rgba = (hex: string, a = 1) => { const c = rgb(hex); return new Color4(c.r, c.g, c.b, a); };

export type FxTextures = Record<ParticleTextureKind, DynamicTexture>;

/** 将纯函数算出的 ParticleParams 套用到 Babylon ParticleSystem 上（供招式与飞行道具复用） */
export function buildParticleSystem(
  name: string,
  e: Pick<FxEmitter, 'shape' | 'size'> & FxProjectileEmitter,
  p: ParticleParams,
  scene: Scene,
  textures: FxTextures,
): ParticleSystem {
  const ps = new ParticleSystem(name, p.count, scene);
  ps.particleTexture = textures[p.texture];
  ps.emitter = Vector3.Zero();
  ps.color1 = rgba(p.color1);
  ps.color2 = rgba(p.color2);
  ps.colorDead = rgba(p.colorDead, p.colorDeadAlpha);
  ps.minSize = p.minSize;
  ps.maxSize = p.maxSize;
  ps.minScaleX = p.minScaleX;
  ps.maxScaleX = p.maxScaleX;
  ps.minScaleY = p.minScaleY;
  ps.maxScaleY = p.maxScaleY;
  ps.minLifeTime = p.minLifeTime;
  ps.maxLifeTime = p.maxLifeTime;
  ps.minEmitPower = p.minEmitPower;
  ps.maxEmitPower = p.maxEmitPower;
  ps.gravity = new Vector3(p.gravity[0], p.gravity[1], p.gravity[2]);
  ps.minAngularSpeed = p.angularSpeed[0];
  ps.maxAngularSpeed = p.angularSpeed[1];
  ps.blendMode = p.blendMode === 'standard' ? ParticleSystem.BLENDMODE_STANDARD : ParticleSystem.BLENDMODE_ADD;
  ps.billboardMode = p.billboardMode === 'stretched' ? ParticleSystem.BILLBOARDMODE_STRETCHED : ParticleSystem.BILLBOARDMODE_ALL;
  if (p.sizeGradients) for (const [t, sz] of p.sizeGradients) ps.addSizeGradient(t, sz);
  if (p.colorGradients) for (const s of p.colorGradients) ps.addColorGradient(s.t, rgba(s.hex, s.alpha));
  if (e.shape === 'sphere') ps.createSphereEmitter(e.size / 1000);
  else if (e.shape === 'cone') ps.createConeEmitter(e.size / 1000, Math.PI / 4);
  else ps.createPointEmitter(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  ps.emitRate = 0;
  ps.start();
  return ps;
}

/** 飞行道具尾焰粒子发射器（用 WeakMap 按 Projectile 对象本身跟踪，避免数组下标前移跳变） */
export interface ProjectileFxState {
  ps: ParticleSystem | null;
  pos: [number, number, number];
  emitting: boolean;
  emitRate: number;
  idleFrames: number;
}

export class ProjectileFx {
  private map = new WeakMap<Projectile, ProjectileFxState>();
  private readonly entries = new Set<ProjectileFxState>();
  private readonly idlePool = new Map<string, ParticleSystem[]>();
  private seq = 0;

  constructor(
    private readonly scene: Scene,
    private readonly fx: readonly [FxFile | null, FxFile | null],
    private readonly textures: FxTextures | null,
    private readonly fxLow: boolean,
  ) {
    if (this.textures) {
      for (const side of [0, 1] as const) {
        const f = this.fx[side];
        if (!f) continue;
        for (const [slot, spec] of Object.entries(f.moves) as [Slot, NonNullable<FxFile['moves'][Slot]>][]) {
          const em = spec?.projectile?.emitter;
          if (!em) continue;
          const key = `${side}:${slot}`;
          const params = particleParams(em, this.fxLow);
          const ps = buildParticleSystem(`projFx_${++this.seq}`, em, params, this.scene, this.textures);
          this.idlePool.set(key, [ps]);
        }
      }
    }
  }

  stateOf(p: Projectile): ProjectileFxState | undefined {
    return this.map.get(p);
  }

  private acquirePs(p: Projectile, em: FxProjectileEmitter, params: ParticleParams): ParticleSystem | null {
    if (!this.textures) return null;
    const key = `${p.owner}:${p.slot}`;
    const pool = this.idlePool.get(key);
    const reused = pool?.pop();
    if (reused) {
      reused.reset();
      reused.manualEmitCount = -1;
      reused.emitRate = 0;
      return reused;
    }
    return buildParticleSystem(`projFx_${++this.seq}`, em, params, this.scene, this.textures);
  }

  private releasePs(key: string, ps: ParticleSystem): void {
    ps.emitRate = 0;
    ps.reset();
    let pool = this.idlePool.get(key);
    if (!pool) { pool = []; this.idlePool.set(key, pool); }
    if (pool.length < 2) pool.push(ps);
    else ps.dispose();
  }

  update(w: World): void {
    const seen = new Set<ProjectileFxState>();
    for (const p of w.projectiles) {
      const em = this.fx[p.owner]?.moves[p.slot]?.projectile?.emitter;
      if (!em) continue;
      let st = this.map.get(p);
      if (!st) {
        const params = particleParams(em, this.fxLow);
        const ps = this.acquirePs(p, em, params);
        st = {
          ps,
          pos: [p.x / 1000, p.y / 1000, 0],
          emitting: true,
          emitRate: params.emitRate,
          idleFrames: 0,
        };
        (st as { poolKey?: string }).poolKey = `${p.owner}:${p.slot}`;
        this.map.set(p, st);
        this.entries.add(st);
      } else {
        st.pos = [p.x / 1000, p.y / 1000, 0];
        st.emitting = true;
        st.idleFrames = 0;
      }
      seen.add(st);
      if (st.ps) {
        (st.ps.emitter as Vector3).set(st.pos[0], st.pos[1], st.pos[2]);
        st.ps.emitRate = st.emitRate;
      }
    }
    for (const st of this.entries) {
      if (seen.has(st)) continue;
      st.emitting = false;
      if (st.ps) {
        st.ps.emitRate = 0;
        if (st.ps.getActiveCount() === 0 && ++st.idleFrames > 10) {
          this.releasePs((st as { poolKey?: string }).poolKey ?? '', st.ps);
          this.entries.delete(st);
        }
      } else {
        this.entries.delete(st);
      }
    }
  }

  reset(): void {
    for (const st of this.entries) {
      if (st.ps) this.releasePs((st as { poolKey?: string }).poolKey ?? '', st.ps);
    }
    this.entries.clear();
    this.map = new WeakMap();
  }

  dispose(): void {
    for (const st of this.entries) st.ps?.dispose();
    this.entries.clear();
    for (const pool of this.idlePool.values()) for (const ps of pool) ps.dispose();
    this.idlePool.clear();
    this.map = new WeakMap();
  }
}

/** fx.json 的发射器与拖尾。没有 document（Node 测试）时什么都不做 */
export class FxView {
  private readonly systems = new Map<string, { ps: ParticleSystem; params: ParticleParams }>();
  private readonly trails = new Map<string, { gen: TransformNode | null; mesh: TrailMesh | null; ribbon: RibbonTrail | null; lastFrame: number }>();
  private readonly textures: FxTextures | null;
  private readonly fxLow: boolean;
  private readonly reducedMotion: boolean;
  readonly timeline = new FxTimeline();
  private readonly arcView: ArcView;
  readonly lightPool: DynamicLightPool | null;
  readonly projectileFx: ProjectileFx;
  private readonly projectileView: ProjectileView | null;
  /** 已纳入光照列表的飞行道具克隆；出现新克隆时才重新同步光照目标 */
  private readonly litClones = new WeakSet<TransformNode>();

  constructor(
    private readonly scene: Scene,
    private readonly views: [FighterView, FighterView],
    private readonly fx: readonly [FxFile | null, FxFile | null],
    opts: { fxLow?: boolean; reducedMotion?: boolean; grounds?: AbstractMesh[]; projectiles?: ProjectileView } = {},
  ) {
    this.fxLow = opts.fxLow ?? false;
    this.reducedMotion = opts.reducedMotion ?? false;
    this.projectileView = opts.projectiles ?? null;
    this.textures = typeof document === 'undefined'
      ? null
      : { dot: dotTexture(scene), streak: streakTexture(scene), smoke: smokeTexture(scene) };
    this.arcView = new ArcView(scene);
    this.projectileFx = new ProjectileFx(scene, fx, this.textures, this.fxLow);
    if (this.textures) {
      for (const side of [0, 1] as const) {
        const f = this.fx[side];
        if (!f) continue;
        for (const [slot, spec] of Object.entries(f.moves) as [Slot, NonNullable<FxFile['moves'][Slot]>][]) {
          spec?.emitters?.forEach((_, index) => { this.system(side, slot, index); });
        }
      }
    }
    this.lightPool = !this.fxLow && needsDynamicLights(fx)
      ? new DynamicLightPool(scene, () => {
        const meshes: AbstractMesh[] = [
          ...this.views[0].root.getChildMeshes(),
          ...this.views[1].root.getChildMeshes(),
          ...(opts.grounds ?? []),
        ];
        if (opts.projectiles) {
          meshes.push(...opts.projectiles.meshes);
          for (const c of opts.projectiles.custom) {
            if (!c) continue;
            if (c instanceof AbstractMesh) meshes.push(c);
            meshes.push(...c.getChildMeshes());
          }
        }
        return meshes;
      })
      : null;
  }

  private system(side: Side, slot: Slot, index: number): { ps: ParticleSystem; params: ParticleParams } | null {
    if (!this.textures) return null;
    const key = `${side}:${slot}:${index}`;
    const hit = this.systems.get(key);
    if (hit) return hit;
    const e: FxEmitter = this.fx[side]!.moves[slot]!.emitters![index]!;
    const params = particleParams(e, this.fxLow);
    const ps = buildParticleSystem(`fx_${key}`, e, params, this.scene, this.textures);
    const entry = { ps, params };
    this.systems.set(key, entry);
    return entry;
  }

  private placeAt(ps: ParticleSystem, side: Side, bone: string, jitter = 0, frame = 0): boolean {
    if (!this.views[side].node(bone)) return false;
    const v = this.views[side].worldPos(bone);
    if (jitter > 0 && !this.reducedMotion) {
      const ox = Math.sin(frame * 1.73 + side) * jitter;
      const oy = Math.cos(frame * 2.19 + side) * jitter;
      (ps.emitter as Vector3).set(v.x + ox, v.y + oy, v.z);
    } else {
      (ps.emitter as Vector3).copyFrom(v);
    }
    return true;
  }

  /** 每个显示帧调用：持续发射器跟随骨骼，拖尾在生效段显示 */
  update(w: World): void {
    this.timeline.step(w, this.fx);
    const { streams, trails } = fxCues(w, this.fx);
    const on = new Set(streams.map(c => `${c.side}:${c.slot}:${c.index}`));
    for (const [key, entry] of this.systems) if (!on.has(key)) entry.ps.emitRate = 0;
    for (const c of streams) {
      const entry = this.system(c.side, c.slot, c.index);
      const e = this.fx[c.side]!.moves[c.slot]!.emitters![c.index]!;
      if (entry && this.placeAt(entry.ps, c.side, e.bone, entry.params.jitter, w.frame)) {
        if (entry.ps.manualEmitCount === 0) entry.ps.manualEmitCount = -1;
        entry.ps.emitRate = entry.params.emitRate;
      }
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
      if (!this.textures) continue;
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

    // 电弧（fx=low 时不画）
    if (this.fxLow) {
      this.arcView.clear();
    } else {
      const activeArcs = this.timeline.active(w).arcs;
      const items: { key: string; paths: V3[][]; widthM: number; color: string }[] = [];
      for (const a of activeArcs) {
        const fromV = this.views[a.side].tryWorldPos(a.spec.from);
        const toV = a.spec.to === 'opponent'
          ? (a.hitPoint ? new Vector3(a.hitPoint.x / 1000, a.hitPoint.y / 1000, 0) : null)
          : this.views[a.side].tryWorldPos(a.spec.to);
        if (!fromV || !toV) continue;
        const seed = arcSeed(a.side, a.slot, w.frame, this.reducedMotion);
        const paths = buildArcPaths([fromV.x, fromV.y, fromV.z], [toV.x, toV.y, toV.z], {
          jitter: a.spec.jitter,
          branches: a.spec.branches,
        }, seed);
        items.push({ key: `${a.side}:${a.slot}`, paths, widthM: a.spec.width / 1000, color: a.spec.color });
      }
      this.arcView.sync(items);
    }

    // 飞行道具尾焰发射器
    this.projectileFx.update(w);

    // 动态点光源（fx=low 或无声明时为 null）
    if (this.lightPool) {
      let fresh = false;
      for (const c of this.projectileView?.custom ?? []) {
        if (c && !this.litClones.has(c)) { this.litClones.add(c); fresh = true; }
      }
      if (fresh) this.lightPool.syncTargets();
      const activeLights = this.timeline.active(w).lights;
      for (const side of [0, 1] as const) {
        const l = activeLights.find(x => x.side === side);
        if (!l) {
          this.lightPool.apply(side, null);
          continue;
        }
        const pos = l.source === 'projectile'
          ? (l.pos ? new Vector3(l.pos.x / 1000, l.pos.y / 1000, 0) : null)
          : (l.bone ? this.views[side].tryWorldPos(l.bone) : null);
        if (!pos) {
          this.lightPool.apply(side, null);
          continue;
        }
        const seed = side * 31 + l.slot.charCodeAt(0);
        const level = lightLevel(l.spec.flicker, l.age, seed, this.reducedMotion) * l.fade;
        this.lightPool.apply(side, {
          pos,
          color: l.spec.color,
          intensity: l.spec.intensity * level,
          rangeM: l.spec.range / 1000,
        });
      }
    }
  }

  private disposeTrail(t: { gen: TransformNode | null; mesh: TrailMesh | null; ribbon: RibbonTrail | null }): void {
    t.mesh?.dispose(); t.gen?.dispose(); t.ribbon?.dispose();
  }

  /** 清掉所有拖尾、电弧与光源（重开 / 拖动时） */
  clearTrails(): void {
    for (const entry of this.systems.values()) {
      entry.ps.emitRate = 0;
      entry.ps.reset();
    }
    for (const t of this.trails.values()) this.disposeTrail(t);
    this.trails.clear();
    this.arcView.clear();
    this.projectileFx.reset();
    this.lightPool?.reset();
    this.timeline.reset();
  }

  /** 每次 step 之后调用：命中 / 被防时在挂点爆发，推进光效时间线 */
  onStep(w: World): void {
    this.timeline.step(w, this.fx);
    for (const c of fxCues(w, this.fx).bursts) {
      const entry = this.system(c.side, c.slot, c.index);
      const e = this.fx[c.side]!.moves[c.slot]!.emitters![c.index]!;
      if (entry && this.placeAt(entry.ps, c.side, e.bone, entry.params.jitter, w.frame)) {
        entry.ps.manualEmitCount = entry.params.count;
      }
    }
  }

  dispose(): void {
    for (const entry of this.systems.values()) entry.ps.dispose();
    if (this.textures) {
      this.textures.dot.dispose();
      this.textures.streak.dispose();
      this.textures.smoke.dispose();
    }
    this.arcView.dispose();
    this.projectileFx.dispose();
    this.lightPool?.dispose();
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
