import { GlowLayer, Vector3, type AssetContainer, type FreeCamera, type Scene } from '@babylonjs/core';
import { hurtBox, moveOf, toWorld, type Side, type SimEvent, type World } from '@arena/sim';
import type { FxFile } from '@arena/spec';
import type { AmbientConfig } from './ambient';
import { CAMERA, frameCamera, koFrame, shakeOffset } from './camera';
import type { ShapeOffsets } from './debug';
import { DebugView } from './debug-view';
import { ProjectileView, SideMarkers, Sparks, type SparkKind } from './effects';
import { FighterView } from './fighter-view';
import { FxView, StatusFx } from './fx-view';
import { interpPos, type PosSnap } from './loop';
import type { SoundFx } from './sound';
import { ScreenTone } from './screen-tone';
import { createStage } from './stage';
import { FLIGHT_HOLD, hitPower, IMPACT, impactTier, koFocus, reactionPose, SUPER_DIM, SUPER_ZOOM, superStartOf, SWEEP_HOLD, sweepStageOf, throwPose, throwStageOf, type Pose } from './presentation';

const SPARK_Y = 1100;

/** 举起点（世界米）：投方胸口的前方、头顶之上；由骨骼位置算，所以随体型缩放 */
const holdPoint = (thrower: FighterView, facing: 1 | -1): { x: number; y: number } | null => {
  const chest = thrower.tryWorldPos('chest');
  const top = thrower.tryWorldPos('head_tip');
  return chest && top ? { x: chest.x + facing * 0.3, y: top.y + 0.15 } : null; // 少骨骼的角色：不做举起，保持原样
};
const CAM_FOLLOW = 0.15;

const clampTo = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** 打击接触点（模拟单位）：攻击圆圆心夹进防守方受击框；碰到受击延伸圆时取圆心。没有可用细节返回 null */
export function contactPoint(w: World, e: Extract<SimEvent, { type: 'hit' | 'block' }>): { x: number; y: number } | null {
  const d = e.detail;
  if (!d || d.projectile || d.circle < 0 || e.slot === 'throw') return null;
  const a = w.fighters[e.attacker]!;
  if (a.move !== e.slot) return null;
  const m = moveOf(a);
  const c = m?.hit[d.mf - m.startup - 1]?.[d.circle];
  if (!c) return null;
  const wc = toWorld(a, c);
  const box = d.via === 'box' ? hurtBox(w.fighters[1 - e.attacker]!) : null;
  return box ? { x: clampTo(wc.x, box.x0, box.x1), y: clampTo(wc.y, box.y0, box.y1) } : { x: wc.x, y: wc.y };
}

/** 火花位置：有命中细节时在接触点，否则在防守方身上（当身成立放在当身方身上） */
export function sparkAt(w: World, e: SimEvent): { kind: SparkKind; x: number; y: number } | null {
  if (e.type === 'counter_catch') { const f = w.fighters[e.side]; return { kind: 'catch', x: f.x, y: f.y + SPARK_Y }; }
  if (e.type !== 'hit' && e.type !== 'block') return null;
  const kind: SparkKind = e.type === 'hit' && e.counter ? 'counter' : e.type;
  const p = contactPoint(w, e);
  if (p) return { kind, ...p };
  const d = w.fighters[1 - e.attacker]!;
  return { kind, x: d.x, y: d.y + SPARK_Y };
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
  private pending: { kind: SparkKind; x: number; y: number; owner: Side; power: number }[] = [];
  /** 瞬时记录（丢了无害）：本次命中停顿的震屏强度；上一次渲染时谁在被摔 */
  private shakePower = 1;
  private flying: [boolean, boolean] = [false, false];
  private readonly sparks: Sparks | null;
  private readonly onDanger?: (side: Side) => void;
  private readonly fxView: FxView | null;
  private readonly sound: SoundFx | null;
  private readonly status: StatusFx | null;
  /** 全屏闪白 / 暗屏（曝光）；reset 时归零 */
  readonly tone: ScreenTone;
  private superCam: { side: Side; left: number } | null = null;
  /** 上次处理过事件的帧号：模拟没前进（比赛结束后主循环照常调用 onStep）时不重复出火花、声音 */
  private lastFrame = -1;
  private cam: { x: number; dist: number } = { x: 0, dist: CAMERA.minDist };

  constructor(
    readonly scene: Scene,
    assets: [AssetContainer, AssetContainer],
    opts: { effects?: boolean; scenery?: AssetContainer; ambient?: AmbientConfig | null; fx?: readonly [FxFile | null, FxFile | null]; onDanger?: (side: Side) => void; sound?: SoundFx } = {},
  ) {
    const effects = opts.effects ?? true;
    const { camera, shadow } = createStage(scene, { shadows: effects, scenery: opts.scenery, ambient: opts.ambient });
    this.camera = camera;
    this.views = [new FighterView(scene, assets[0], 'p1_'), new FighterView(scene, assets[1], 'p2_')];
    if (shadow) for (const v of this.views) for (const m of v.root.getChildMeshes()) shadow.addShadowCaster(m);
    this.projectiles = new ProjectileView(scene);
    this.debugView = new DebugView(scene);
    this.markers = new SideMarkers(scene);
    this.sparks = effects ? new Sparks(scene) : null;
    if (effects) new GlowLayer('glow', scene).intensity = 0.8;
    this.tone = new ScreenTone(scene.imageProcessingConfiguration, scene.imageProcessingConfiguration.exposure);
    this.onDanger = opts.onDanger;
    this.sound = opts.sound ?? null;
    this.fxView = opts.fx ? new FxView(scene, this.views, opts.fx) : null;
    this.status = effects ? new StatusFx(scene, this.views) : null;
  }

  /** 每次 step 后调用：记下本帧的火花，等 render 知道显示位置后再放 */
  onStep(w: World): void {
    // 已有的演出先推进一步，再处理本步的新事件：新触发的效果在下一次 render 时是满幅；暂停（不 step）时保持
    this.tone.tick();
    this.views.forEach(v => v.tickGlow());
    if (this.superCam) { this.superCam.left--; if (this.superCam.left <= 0) this.superCam = null; }
    // w.events 是“最后一步”的事件：帧号没变说明没有新的一步，再处理就会每秒重放几十次（KO 声一直响）
    if (w.frame === this.lastFrame) return;
    this.lastFrame = w.frame;
    for (const e of w.events) {
      const s = sparkAt(w, e);
      const power = e.type === 'hit' ? hitPower(e) : 1;
      if (s) this.pending.push({ ...s, power, owner: e.type === 'counter_catch' ? e.side : (1 - (e as { attacker: Side }).attacker) as Side });
      if (e.type === 'hit') {
        const t = IMPACT[impactTier(e)];
        this.shakePower = Math.max(this.shakePower, power);
        this.views[1 - e.attacker]!.flash(t.flash);
        if (t.screen > 0) this.tone.flash(t.screenFrames, t.screen);
      }
      if (e.type === 'danger') this.onDanger?.(e.side);
    }
    // 瞬移：第一个生效帧在新位置放残影
    for (const side of [0, 1] as const) {
      const f = w.fighters[side];
      const m = f.mode === 'attack' ? moveOf(f) : null;
      if (m?.block === 'teleport' && f.mf === m.startup + 1 && w.hitstop === 0) this.pending.push({ kind: 'teleport', x: f.x, y: f.y + SPARK_Y, owner: side, power: 1 });
      const sf = superStartOf(w, side);
      if (sf) {
        this.tone.dim(sf, SUPER_DIM);
        this.views[side]!.highlight(sf);
        this.superCam = { side, left: sf };
      }
    }
    this.fxView?.onStep(w);
    this.sound?.onStep(w);
  }

  render(w: World, prev: PosSnap | null, alpha: number): void {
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
      } else if (!stage) pose = reactionPose(w, side);
      this.views[side]!.setPose(pose);
      // 摔落结束的那一帧，落点放一次尘土
      const flying = !!stage && stage.stage === 'flight';
      if (this.flying[side] && !flying && w.fighters[side].mode === 'knockdown') this.pending.push({ kind: 'slam', x: w.fighters[side].x, y: 0, owner: side, power: 1 });
      this.flying[side] = flying;
    }
    this.views.forEach(v => v.tickFlash());
    // 网格画在插值后的位置；判定框和火花用同样的偏移，保证和网格对齐
    const off: ShapeOffsets = [
      [pos[0][0] - w.fighters[0].x, pos[0][1] - w.fighters[0].y],
      [pos[1][0] - w.fighters[1].x, pos[1][1] - w.fighters[1].y],
    ];
    this.lastSparks = this.pending.map(p => ({ kind: p.kind, x: p.x + off[p.owner][0], y: p.y + off[p.owner][1], power: p.power }));
    this.pending = [];
    for (const s of this.lastSparks) this.sparks?.burst(s.kind, s.x, s.y, s.power);
    this.projectiles.update(w, [s => this.views[0].projectileProto(s), s => this.views[1].projectileProto(s)]);
    this.markers.update([pos[0][0], pos[1][0]]);

    const base = frameCamera(pos[0][0], pos[1][0], this.aspect());
    const ko = koFocus(w);
    const want = ko ? koFrame(base, pos[ko.loser]![0] / 1000, ko.k) : base;
    let goal = want;
    if (this.superCam) {
      const sx = pos[this.superCam.side]![0] / 1000;
      goal = { x: want.x + (sx - want.x) * 0.35, dist: want.dist * SUPER_ZOOM };
    }
    this.cam.x += (goal.x - this.cam.x) * CAM_FOLLOW;
    this.cam.dist += (goal.dist - this.cam.dist) * CAM_FOLLOW;
    if (w.hitstop === 0) this.shakePower = 1;
    this.applyCamera(shakeOffset(w.hitstop, w.frame, this.shakePower));

    this.fxView?.update(w);
    this.status?.update(w);
    this.debugView.update(this.debug ? w : null, off);
  }

  /** 重开或首次渲染时，镜头直接跳到取景位置 */
  reset(w?: World): void {
    // 拖动 / 重开：清掉上一段的瞬时状态，免得在无关帧放尘土、闪白
    this.flying = [false, false];
    this.pending = [];
    this.lastFrame = -1;
    this.shakePower = 1;
    this.views.forEach(v => { v.clearFlash(); v.cancelBlend(); });
    this.tone.reset();
    this.fxView?.clearTrails();
    this.superCam = null;
    if (w) this.cam = frameCamera(w.fighters[0].x, w.fighters[1].x, this.aspect());
    else this.cam = { x: 0, dist: frameCamera(-1500, 1500, this.aspect()).dist };
    this.applyCamera(0);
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
