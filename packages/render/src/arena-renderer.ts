import { GlowLayer, Vector3, type AssetContainer, type FreeCamera, type Scene } from '@babylonjs/core';
import { RULES, moveOf, type Side, type SimEvent, type World } from '@arena/sim';
import type { FxFile } from '@arena/spec';
import type { AmbientConfig } from './ambient';
import { CAMERA, frameCamera, koFrame } from './camera';
import type { ShapeOffsets } from './debug';
import { DebugView } from './debug-view';
import { ProjectileView, SideMarkers, type SparkKind } from './effects';
import { FighterView } from './fighter-view';
import { contactPoint, hitTargetPoint } from './fx';
import { FxView, StatusFx } from './fx-view';
import { interpPos, type PosSnap } from './loop';
import { fxMaterialNames, MaterialFx } from './material-fx';
import { impactOf, impactShake, snapshot, superCamera, SuperCue, type Reaction, type Impact } from './impact';
import { ImpactView } from './impact-view';
import type { SoundCue, SoundFx } from './sound';
import { ScreenTone } from './screen-tone';
import { createStage } from './stage';
import { FLIGHT_HOLD, IMPACT, koFocus, reactionPose, SWEEP_HOLD, sweepStageOf, throwPose, throwStageOf, type Pose } from './presentation';

const SPARK_Y = 1100;

/** 举起点（世界米）：投方胸口的前方、头顶之上；由骨骼位置算，所以随体型缩放 */
const holdPoint = (thrower: FighterView, facing: 1 | -1): { x: number; y: number } | null => {
  const chest = thrower.tryWorldPos('chest');
  const top = thrower.tryWorldPos('head_tip');
  return chest && top ? { x: chest.x + facing * 0.3, y: top.y + 0.15 } : null; // 少骨骼的角色：不做举起，保持原样
};
const FOLLOW_TAU = -1 / (60 * Math.log(.85));

export { contactPoint };

/** 火花位置：有命中细节时在接触点，否则在防守方身上（当身成立放在当身方身上） */
export function sparkAt(w: World, e: SimEvent): { kind: SparkKind; x: number; y: number } | null {
  if (e.type === 'counter_catch') { const f = w.fighters[e.side]; return { kind: 'catch', x: f.x, y: f.y + SPARK_Y }; }
  if (e.type !== 'hit' && e.type !== 'block') return null;
  const kind: SparkKind = e.type === 'hit' && e.counter ? 'counter' : e.type;
  return { kind, ...hitTargetPoint(w, e) };
}

export class ArenaRenderer {
  readonly views: [FighterView, FighterView];
  readonly camera: FreeCamera;
  readonly projectiles: ProjectileView;
  readonly debugView: DebugView;
  readonly markers: SideMarkers;
  debug = false;
  /** 最近一次 render 放出的火花（显示坐标，u），测试和调试用 */
  lastSparks: { kind: SparkKind; x: number; y: number; power: number }[] = [];
  private events: Impact[] = [];
  private lastDraw = -1;
  private particleSteps = 0;
  private previous?: ReturnType<typeof snapshot>;
  private round = -1;
  private readonly ink: ImpactView | null;
  private readonly reduced: boolean;
  private supers = [new SuperCue(), new SuperCue()] as const;
  readonly reactions: [Reaction?, Reaction?] = [];
  private lastHit = [-Infinity, -Infinity];
  private readonly onDanger?: (side: Side) => void;
  private readonly fx: readonly [FxFile | null, FxFile | null];
  private readonly fxView: FxView | null;
  private readonly materialFx: MaterialFx | null;
  private readonly sound: SoundFx | null;
  private readonly status: StatusFx | null;
  /** 全屏闪白 / 暗屏（曝光）；reset 时归零 */
  readonly tone: ScreenTone;
  /** 上次处理过事件的帧号：模拟没前进（比赛结束后主循环照常调用 onStep）时不重复出火花、声音 */
  private lastFrame = -1;
  private outro = 0;
  get outroDone(): boolean { return this.outro >= 120; }
  get announcingKO(): boolean { return this.outro < 54; }

  /** Only the presentation clock runs after the last recorded input. */
  advanceOutro(w: World): void {
    if (w.phase !== 'matchEnd' || this.outroDone) return;
    this.outro++;
    this.particleSteps++;
    this.tone.tick();
    for (const v of this.views) { v.tickFlash(); v.tickGlow(); }
    const visual = this.endPose(w);
    this.events = this.events.filter(e => visual.frame - e.frame < 13);
    this.fxView?.timeline.step(visual, this.fx);
    this.follow(visual, visual.fighters.map(f => f.x), 1/60);
  }

  private endAge(w: World): number {
    return w.phase === 'roundEnd' ? RULES.roundEndPause - w.pauseLeft : this.outro;
  }

  private endPose(w: World): World {
    const final = w.phase === 'matchEnd';
    const age = this.endAge(w);
    const pose = (side: Side) => {
      const f = w.fighters[side];
      const win = f.mode === 'win';
      const last = (this.views[side].lengths[win ? 'win' : 'knockdown'] ?? 1) - 1;
      const duration = final ? (win ? 106 : 76) : RULES.roundEndPause - 6;
      const progress = Math.min(1, Math.max(0, age - 4) / duration);
      const fall = Math.min(1, progress * 2.5);
      return { ...f, t: Math.round(last * progress), y: f.y * (1 - fall * fall) };
    };
    return { ...w, fighters: [pose(0), pose(1)], frame: w.frame + this.outro,
      events: [], hitstop: 0, projectiles: [] };
  }
  private cam: { x: number; dist: number } = { x: 0, dist: CAMERA.minDist };

  constructor(
    readonly scene: Scene,
    assets: [AssetContainer, AssetContainer],
    opts: {
      effects?: boolean;
      scenery?: AssetContainer;
      ambient?: AmbientConfig | null;
      fx?: readonly [FxFile | null, FxFile | null];
      fxLow?: boolean;
      reducedMotion?: boolean;
      onDanger?: (side: Side) => void;
      sound?: SoundFx;
    } = {},
  ) {
    const effects = opts.effects ?? true;
    // Babylon 默认按显示时间积分。抵消引擎的 animationRatio 后按实际模拟步积分。
    const speeds = new WeakMap<Scene['particleSystems'][number], number>();
    scene.onBeforeParticlesRenderingObservable.add(() => {
      const ratio = scene.getAnimationRatio() || 1;
      for (const ps of scene.particleSystems) {
        if (ps.name === 'ambient') continue;
        if (!speeds.has(ps)) speeds.set(ps, ps.updateSpeed);
        ps.updateSpeed = speeds.get(ps)! * this.particleSteps / ratio;
      }
      this.particleSteps = 0;
    });
    const { camera, shadow, grounds } = createStage(scene, { shadows: effects, scenery: opts.scenery, ambient: opts.ambient });
    this.camera = camera;
    const showSigils = effects && !opts.reducedMotion && !opts.fxLow;
    this.views = [
      new FighterView(scene, assets[0], 'p1_', { fxMaterials: fxMaterialNames(opts.fx?.[0]), sigils: showSigils ? opts.fx?.[0] : undefined }),
      new FighterView(scene, assets[1], 'p2_', { fxMaterials: fxMaterialNames(opts.fx?.[1]), sigils: showSigils ? opts.fx?.[1] : undefined }),
    ];
    if (shadow) for (const v of this.views) for (const m of v.root.getChildMeshes()) shadow.addShadowCaster(m);
    this.projectiles = new ProjectileView(scene);
    this.debugView = new DebugView(scene);
    this.markers = new SideMarkers(scene);
    this.reduced = !!opts.reducedMotion;
    this.ink = effects ? new ImpactView(scene, !!opts.fxLow || this.reduced, this.reduced,
      side => this.views[side].tryWorldPos('chest')) : null;
    const glowLayer = effects ? new GlowLayer('glow', scene) : null;
    if (glowLayer) glowLayer.intensity = 0.8;
    this.tone = new ScreenTone(scene.imageProcessingConfiguration, scene.imageProcessingConfiguration.exposure);
    this.onDanger = opts.onDanger;
    this.fx = opts.fx ?? [null, null];
    this.sound = opts.sound ?? null;
    this.materialFx = opts.fx ? new MaterialFx(this.views, opts.fx, glowLayer, { reducedMotion: opts.reducedMotion, projectiles: this.projectiles }) : null;
    this.fxView = opts.fx
      ? new FxView(scene, this.views, opts.fx, {
        fxLow: opts.fxLow,
        reducedMotion: opts.reducedMotion,
        grounds,
        projectiles: this.projectiles,
      })
      : null;
    this.status = effects ? new StatusFx(scene, this.views) : null;
  }

  /** 跳转时重建演出状态，但不出声、不触发外部回调。 */
  onStep(w: World, silent = false): void {
    if (w.frame === this.lastFrame) return;
    if (this.round !== -1 && this.round !== w.round) this.reset(w);
    this.round = w.round;
    this.lastFrame = w.frame;
    if (!silent) this.particleSteps++;
    this.events = this.events.filter(e => w.frame - e.frame < 13);
    this.tone.tick();
    const extra: SoundCue[] = [];
    const now = snapshot(w);
    for (const side of [0, 1] as const) {
      const v = this.views[side], f = w.fighters[side], cue = this.supers[side];
      v.tickGlow();
      v.tickFlash();
      if (this.reactions[side]?.mode !== f.mode) delete this.reactions[side];
      const release = cue.step(w, side);
      if (cue.charging) v.highlight(1);
      const previous = this.previous?.fighters[side];
      const landed = f.mode === 'knockdown' && f.y === 0 &&
        ((previous?.flying && !now.fighters[side]!.flying) || (previous?.mode === 'launched' && previous.y > 0));
      const teleport = f.mode === 'attack' && moveOf(f)?.block === 'teleport' && f.mf === moveOf(f)!.startup + 1 && !w.hitstop;
      if (release || landed || teleport) {
        const kind = release ? 'release' : landed ? 'slam' : 'teleport';
        this.events.push({ frame: w.frame, index: -1-side, owner: side, kind, x: f.x, y: landed ? 0 : f.y + SPARK_Y,
          dir: f.facing, power: 1, source: landed ? 'ground' : 'body' });
        if (release || landed) extra.push(release ? 'super_release' : 'slam');
      }
    }
    const dim = Math.max(...this.supers.map(c => c.dim));
    if (dim && !this.reduced) this.tone.dim(1, dim);
    let flash = 0, duration = 0;
    for (const [index, e] of w.events.entries()) {
      if (e.type === 'danger' && !silent) this.onDanger?.(e.side);
      if (e.type === 'round_end' && e.reason === 'ko' && e.winner !== null) {
        const owner = (1-e.winner) as Side, f = w.fighters[owner];
        this.events.push({ frame: w.frame, index, kind: 'ko', owner, x: f.x, y: f.y+950, dir: 1, power: 1, source: 'body' });
      }
      const hit = impactOf(w, e, index, this.previous);
      if (!hit) continue;
      this.events.push(hit);
      const side = hit.owner, mode = w.fighters[side].mode, tier = hit.kind;
      if (tier === 'block' || tier === 'light' || tier === 'heavy' || tier === 'counter' || tier === 'super') {
        if (mode === 'hitstun' || mode === 'blockstun' || mode === 'launched') {
          this.reactions[side] = { tier, frame: w.frame, mode };
        }
        if (tier === 'block') continue;
        const decisive = mode === 'ko' || mode === 'knockdown';
        hit.muted = !decisive && w.frame - this.lastHit[side]! < 12;
        this.lastHit[side] = w.frame;
        if (tier === 'super') {
          const cue = this.supers[1-side]!;
          hit.coreOnly = cue.connected && !decisive;
          cue.connected = true;
        }
        if (!this.reduced && !hit.coreOnly) {
          const t = IMPACT[tier];
          this.views[side].flash(t.flash);
          if (!hit.muted && t.screen > flash) { flash = t.screen; duration = t.screenFrames; }
        }
      }
    }
    if (flash) this.tone.flash(duration, flash);
    this.previous = now;
    if (silent) {
      this.fxView?.timeline.step(w, this.fx);
      this.follow(w, w.fighters.map(f => f.x), 1/60);
    } else {
      this.fxView?.onStep(w);
      this.sound?.onStep(w, extra);
    }
  }

  render(w: World, prev: PosSnap | null, alpha: number, dt = 1/60): void {
    if (w.phase === 'matchEnd' || w.phase === 'roundEnd') {
      if (w.phase === 'matchEnd') dt = 0; // Camera advances with the outro, including single-step.
      w = this.endPose(w);
      prev = null;
    }
    const pos = [interpPos(prev, w, 0, alpha), interpPos(prev, w, 1, alpha)] as const;
    this.views.forEach((v, i) => {
      const holdFirst = throwStageOf(w, i as Side) ? FLIGHT_HOLD : sweepStageOf(w, i as Side) ? SWEEP_HOLD : 0;
      v.update(w.fighters[i]!, pos[i]![0], pos[i]![1], { holdFirst });
    });
    // 姿态层：先两边都定位、播完动画，再读投方骨骼算举起点
    // 姿态层归零：投方上一帧的倾斜还留在姿态节点上，不清掉会让举起点算偏（先处理的是被投方时尤其明显）
    this.views.forEach(v => v.setPose({ dx: 0, dy: 0, tilt: 0 }));
    for (const side of [0, 1] as const) {
      const stage = throwStageOf(w, side);
      let pose: Pose = { dx: 0, dy: 0, tilt: 0 };
      const hold = stage ? holdPoint(this.views[stage.thrower]!, w.fighters[stage.thrower]!.facing) : null;
      const chestNow = stage ? this.views[side]!.tryWorldPos('chest') : null;
      if (stage && hold && chestNow) {
        const v = this.views[side]!;
        // 举起点是被投方**胸口**要到的位置；姿态偏移作用在根节点（脚）上，所以先量胸口相对根节点的偏移（零姿态下）
        const c = chestNow;
        const rp = v.root.getAbsolutePosition();
        pose = throwPose(stage, { x: hold.x - (c.x - rp.x), y: hold.y - (c.y - rp.y) }, { x: pos[side]![0] / 1000, y: pos[side]![1] / 1000 });
      } else if (!stage) pose = reactionPose(w, side, this.reactions[side]);
      const mode = w.fighters[side].mode;
      if (mode === 'hitstun' || mode === 'blockstun') this.views[side].setReaction(pose);
      else this.views[side].setPose(pose);
    }
    // 网格画在插值后的位置；判定框和火花用同样的偏移，保证和网格对齐
    const off: ShapeOffsets = [
      [pos[0][0] - w.fighters[0].x, pos[0][1] - w.fighters[0].y],
      [pos[1][0] - w.fighters[1].x, pos[1][1] - w.fighters[1].y],
    ];
    this.lastSparks = this.events.filter(e => e.frame > this.lastDraw).map(e => ({
      kind: e.kind === 'counter' || e.kind === 'slam' || e.kind === 'block' || e.kind === 'catch' || e.kind === 'teleport' ? e.kind : 'hit',
      x: e.x + off[e.owner][0], y: e.y + off[e.owner][1], power: e.power,
    }));
    this.lastDraw = w.frame;
    this.projectiles.update(w, [s => this.views[0].projectileProto(s), s => this.views[1].projectileProto(s)]);
    this.markers.update([pos[0][0], pos[1][0]]);

    this.follow(w, [pos[0][0], pos[1][0]], dt);
    this.ink?.update(this.events, w.frame, off, this.debug);

    this.fxView?.update(w);
    if (this.fxView) this.materialFx?.update(w.frame, this.fxView.timeline, w);
    this.status?.update(w);
    this.debugView.update(this.debug ? w : null, off);
  }

  /** 重开或首次渲染时，镜头直接跳到取景位置 */
  reset(w?: World): void {
    // 拖动 / 重开：清掉上一段的瞬时状态，免得在无关帧放尘土、闪白
    this.outro = 0;
    this.events = [];
    this.particleSteps = 0;
    this.ink?.clear();
    this.lastFrame = this.lastDraw = this.round = -1;
    this.lastSparks = [];
    this.previous = w ? snapshot(w) : undefined;
    this.lastHit = [-Infinity, -Infinity];
    this.reactions.length = 0;
    this.sound?.reset();
    this.supers = [new SuperCue(), new SuperCue()];
    this.views.forEach(v => { v.clearFlash(); v.cancelBlend(); });
    this.tone.reset();
    this.fxView?.clearTrails();
    this.materialFx?.reset();
    if (w) this.cam = frameCamera(w.fighters[0].x, w.fighters[1].x, this.aspect());
    else this.cam = { x: 0, dist: frameCamera(-1500, 1500, this.aspect()).dist };
    this.applyCamera(0);
  }

  private follow(w: World, xs: number[], dt: number): void {
    const base = frameCamera(xs[0]!, xs[1]!, this.aspect());
    const ending = w.phase === 'matchEnd' || w.phase === 'roundEnd';
    const singleKO = (w.fighters[0].hp <= 0) !== (w.fighters[1].hp <= 0);
    const ko = this.reduced || (ending && !singleKO) ? null : koFocus(w);
    if (ko && ending) {
      const age = this.endAge(w);
      const end = w.phase === 'matchEnd' ? 90 : RULES.roundEndPause - 6;
      ko.k = Math.max(0, Math.min(1, age / 20, (end - age) / (end / 2)));
    }
    const goal = ko ? koFrame(base, xs[ko.loser]! / 1000, ko.k) :
      this.reduced ? base : superCamera(base, this.supers, xs.map(x => x/1000), this.aspect());
    const follow = 1 - Math.exp(-Math.max(0, dt) / FOLLOW_TAU);
    this.cam.x += (goal.x - this.cam.x) * follow;
    this.cam.dist += (goal.dist - this.cam.dist) * follow;
    this.applyCamera(this.reduced ? 0 : impactShake(this.events, w.frame, this.cam.dist, this.aspect()));
  }

  private aspect(): number {
    const e = this.scene.getEngine();
    const h = e.getRenderHeight();
    return h > 0 ? e.getRenderWidth() / h : CAMERA.aspect;
  }

  private applyCamera(shake: number): void {
    this.camera.position.set(this.cam.x + shake, CAMERA.height, this.cam.dist);
    this.camera.setTarget(new Vector3(this.cam.x + shake, CAMERA.lookY, 0));
  }
}
