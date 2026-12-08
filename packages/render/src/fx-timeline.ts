import { moveOf, type Projectile, type Side, type World } from '@arena/sim';
import type { FxArc, FxEmissive, FxFile, FxLight, FxProjectileLight, Slot } from '@arena/spec';
import { hitTargetPoint, movePhase } from './fx';

export const ARC_EVENT_FRAMES = 8;
export const LIGHT_EVENT_FRAMES = 10;
export const EMISSIVE_FLASH_FRAMES = 10;
export const PROJ_LIGHT_FADE_FRAMES = 6;

export interface ActiveArc {
  side: Side;
  slot: Slot;
  spec: FxArc;
  age: number;
  trigger: 'phase' | 'hit' | 'block';
  hitPoint?: { x: number; y: number };
}

export interface ActiveLight {
  side: Side;
  slot: Slot;
  source: 'move' | 'projectile';
  spec: FxLight | FxProjectileLight;
  age: number;
  fade: number;
  bone?: string;
  pos?: { x: number; y: number };
}

export interface ActiveEmissive {
  side: Side;
  slot: Slot;
  spec: FxEmissive;
  mf: number;
  startup: number;
  active: number;
  age: number;
}

export interface ActiveFx {
  arcs: ActiveArc[];
  lights: ActiveLight[];
  emissive: ActiveEmissive[];
}

interface ArcEventEntry {
  side: Side; slot: Slot; spec: FxArc; startFrame: number; seq: number;
  trigger: 'hit' | 'block'; hitPoint?: { x: number; y: number };
}

interface LightEventEntry {
  side: Side; slot: Slot; spec: FxLight; startFrame: number; seq: number;
}

interface EmissiveEventEntry {
  side: Side; slot: Slot; spec: FxEmissive; startFrame: number; seq: number;
  mf: number; startup: number; active: number;
}

interface PhaseEntry<T> {
  slot: Slot; spec: T; startFrame: number; seq: number;
  mf: number; startup: number; active: number;
}

interface ProjLightEntry {
  proj: Projectile; side: Side; slot: Slot; spec: FxProjectileLight;
  startFrame: number; seq: number; lastX: number; lastY: number; fadeStart: number | null;
}

/** 维护招式与飞行道具的光效激活时间线（按逻辑帧步进，纯数据不依赖 Babylon） */
export class FxTimeline {
  private lastFrame = -1;
  private lastRound = -1;
  private seq = 0;

  private arcEvents: ArcEventEntry[] = [];
  private lightEvents: LightEventEntry[] = [];
  private emissiveEvents: EmissiveEventEntry[] = [];

  private phaseArcs: [PhaseEntry<FxArc> | null, PhaseEntry<FxArc> | null] = [null, null];
  private phaseLights: [PhaseEntry<FxLight> | null, PhaseEntry<FxLight> | null] = [null, null];
  private phaseEmissive: [PhaseEntry<FxEmissive> | null, PhaseEntry<FxEmissive> | null] = [null, null];

  private projLights: ProjLightEntry[] = [];
  /** active() 的结果在同一帧、状态没变时复用（一个显示帧里电弧、光源、自发光各要读一次） */
  private version = 0;
  private cache: { frame: number; version: number; result: ActiveFx } | null = null;

  reset(): void {
    this.version++;
    this.cache = null;
    this.lastFrame = -1;
    this.lastRound = -1;
    this.seq = 0;
    this.arcEvents = [];
    this.lightEvents = [];
    this.emissiveEvents = [];
    this.phaseArcs = [null, null];
    this.phaseLights = [null, null];
    this.phaseEmissive = [null, null];
    this.projLights = [];
  }

  step(w: World, fx: readonly [FxFile | null, FxFile | null]): void {
    if (w.frame < this.lastFrame || (this.lastRound !== -1 && w.round !== this.lastRound)) {
      this.reset();
    }
    if (w.frame === this.lastFrame) return;
    this.lastFrame = w.frame;
    this.version++;
    this.lastRound = w.round;

    // 1. 清理过期瞬间事件
    this.arcEvents = this.arcEvents.filter(e => w.frame - e.startFrame < ARC_EVENT_FRAMES);
    this.lightEvents = this.lightEvents.filter(e => w.frame - e.startFrame < LIGHT_EVENT_FRAMES);
    this.emissiveEvents = this.emissiveEvents.filter(e => w.frame - e.startFrame < EMISSIVE_FLASH_FRAMES);

    // 2. 处理本帧新事件（hit / block）
    for (const e of w.events) {
      if ((e.type !== 'hit' && e.type !== 'block') || e.slot === 'throw') continue;
      const spec = fx[e.attacker]?.moves[e.slot];
      if (!spec) continue;
      if (spec.arc && spec.arc.on.includes(e.type)) {
        this.arcEvents.push({
          side: e.attacker, slot: e.slot, spec: spec.arc, startFrame: w.frame, seq: ++this.seq,
          trigger: e.type, hitPoint: spec.arc.to === 'opponent' ? hitTargetPoint(w, e) : undefined,
        });
      }
      if (spec.light && spec.light.on.includes(e.type)) {
        this.lightEvents.push({ side: e.attacker, slot: e.slot, spec: spec.light, startFrame: w.frame, seq: ++this.seq });
      }
      if (spec.emissive && spec.emissive.on.includes(e.type)) {
        const f = w.fighters[e.attacker];
        const m = f.mode === 'attack' && f.move === e.slot ? moveOf(f) : null;
        this.emissiveEvents.push({
          side: e.attacker, slot: e.slot, spec: spec.emissive, startFrame: w.frame, seq: ++this.seq,
          mf: f.mf, startup: m?.startup ?? 1, active: m?.active ?? 1,
        });
      }
    }

    // 3. 更新持续阶段（startup / active / recovery）
    for (const side of [0, 1] as const) {
      const f = w.fighters[side];
      const ph = movePhase(f);
      const slot = f.move;
      const moveSpec = ph && slot ? fx[side]?.moves[slot] : undefined;
      const m = ph ? moveOf(f) : null;
      const startup = m?.startup ?? 1;
      const active = m?.active ?? 1;

      this.phaseArcs[side] = this.updatePhase(
        this.phaseArcs[side],
        ph && slot && moveSpec?.arc && moveSpec.arc.on.includes(ph) ? { slot, spec: moveSpec.arc, mf: f.mf, startup, active } : null,
        w.frame,
      );
      this.phaseLights[side] = this.updatePhase(
        this.phaseLights[side],
        ph && slot && moveSpec?.light && moveSpec.light.on.includes(ph) ? { slot, spec: moveSpec.light, mf: f.mf, startup, active } : null,
        w.frame,
      );
      this.phaseEmissive[side] = this.updatePhase(
        this.phaseEmissive[side],
        ph && slot && moveSpec?.emissive && moveSpec.emissive.on.includes(ph) ? { slot, spec: moveSpec.emissive, mf: f.mf, startup, active } : null,
        w.frame,
      );
    }

    // 4. 更新飞行道具光源（跟踪对象引用而非数组下标）
    const activeProjSet = new Set(w.projectiles);
    for (const entry of this.projLights) {
      if (activeProjSet.has(entry.proj)) {
        entry.lastX = entry.proj.x;
        entry.lastY = entry.proj.y;
      } else if (entry.fadeStart === null) {
        entry.fadeStart = w.frame;
      }
    }
    this.projLights = this.projLights.filter(e => e.fadeStart === null || w.frame - e.fadeStart + 1 < PROJ_LIGHT_FADE_FRAMES);
    for (const p of w.projectiles) {
      const light = fx[p.owner]?.moves[p.slot]?.projectile?.light;
      if (!light) continue;
      if (!this.projLights.some(e => e.proj === p)) {
        this.projLights.push({
          proj: p, side: p.owner, slot: p.slot, spec: light,
          startFrame: w.frame, seq: ++this.seq, lastX: p.x, lastY: p.y, fadeStart: null,
        });
      }
    }
  }

  private updatePhase<T>(
    prev: PhaseEntry<T> | null,
    next: { slot: Slot; spec: T; mf: number; startup: number; active: number } | null,
    frame: number,
  ): PhaseEntry<T> | null {
    if (!next) return null;
    if (prev && prev.slot === next.slot && prev.spec === next.spec && next.mf >= prev.mf) {
      return { ...prev, mf: next.mf, startup: next.startup, active: next.active };
    }
    return { slot: next.slot, spec: next.spec, startFrame: frame, seq: ++this.seq, mf: next.mf, startup: next.startup, active: next.active };
  }

  active(w: World): ActiveFx {
    if (this.cache && this.cache.frame === w.frame && this.cache.version === this.version) return this.cache.result;
    const result = this.compute(w);
    this.cache = { frame: w.frame, version: this.version, result };
    return result;
  }

  private compute(w: World): ActiveFx {
    const arcs: ActiveArc[] = [];
    const lights: ActiveLight[] = [];
    const emissive: ActiveEmissive[] = [];

    for (const side of [0, 1] as const) {
      // 电弧：每方最多 2 条，按 seq 取最新
      const arcCandidates: (ActiveArc & { seq: number })[] = [];
      const pa = this.phaseArcs[side];
      if (pa) {
        arcCandidates.push({ side, slot: pa.slot, spec: pa.spec, age: Math.max(0, w.frame - pa.startFrame), trigger: 'phase', seq: pa.seq });
      }
      for (const e of this.arcEvents) {
        if (e.side !== side) continue;
        const age = w.frame - e.startFrame;
        if (age >= 0 && age < ARC_EVENT_FRAMES) {
          arcCandidates.push({ side, slot: e.slot, spec: e.spec, age, trigger: e.trigger, hitPoint: e.hitPoint, seq: e.seq });
        }
      }
      arcCandidates.sort((a, b) => b.seq - a.seq);
      const seenSlots = new Set<Slot>();
      let count = 0;
      for (const c of arcCandidates) {
        if (seenSlots.has(c.slot)) continue;
        seenSlots.add(c.slot);
        const { seq: _seq, ...item } = c;
        arcs.push(item);
        if (++count >= 2) break;
      }

      // 点光源：每方最多 1 盏，招式与飞行道具共享预算，后开覆盖先开
      let bestLight: (ActiveLight & { seq: number }) | null = null;
      const pickLight = (cand: ActiveLight & { seq: number }) => {
        if (!bestLight || cand.seq > bestLight.seq) bestLight = cand;
      };
      const pl = this.phaseLights[side];
      if (pl) {
        pickLight({
          side, slot: pl.slot, source: 'move', spec: pl.spec,
          age: Math.max(0, w.frame - pl.startFrame), fade: 1, bone: pl.spec.bone, seq: pl.seq,
        });
      }
      for (const e of this.lightEvents) {
        if (e.side !== side) continue;
        const age = w.frame - e.startFrame;
        if (age >= 0 && age < LIGHT_EVENT_FRAMES) {
          pickLight({
            side, slot: e.slot, source: 'move', spec: e.spec,
            age, fade: 1, bone: e.spec.bone, seq: e.seq,
          });
        }
      }
      for (const p of this.projLights) {
        if (p.side !== side) continue;
        const fadeAge = p.fadeStart === null ? 0 : w.frame - p.fadeStart + 1;
        if (fadeAge >= PROJ_LIGHT_FADE_FRAMES) continue;
        const fade = p.fadeStart === null ? 1 : Math.max(0, 1 - fadeAge / PROJ_LIGHT_FADE_FRAMES);
        pickLight({
          side, slot: p.slot, source: 'projectile', spec: p.spec,
          age: Math.max(0, w.frame - p.startFrame), fade, pos: { x: p.lastX, y: p.lastY }, seq: p.seq,
        });
      }
      if (bestLight) {
        const { seq: _seq, ...item } = bestLight as ActiveLight & { seq: number };
        lights.push(item);
      }

      // 自发光：每方取最新
      let bestEm: (ActiveEmissive & { seq: number }) | null = null;
      const pickEm = (cand: ActiveEmissive & { seq: number }) => {
        if (!bestEm || cand.seq > bestEm.seq) bestEm = cand;
      };
      const pe = this.phaseEmissive[side];
      if (pe) {
        pickEm({
          side, slot: pe.slot, spec: pe.spec, mf: pe.mf, startup: pe.startup, active: pe.active,
          age: Math.max(0, w.frame - pe.startFrame), seq: pe.seq,
        });
      }
      for (const e of this.emissiveEvents) {
        if (e.side !== side) continue;
        const age = w.frame - e.startFrame;
        if (age >= 0 && age < EMISSIVE_FLASH_FRAMES) {
          pickEm({
            side, slot: e.slot, spec: e.spec, mf: e.mf, startup: e.startup, active: e.active,
            age, seq: e.seq,
          });
        }
      }
      if (bestEm) {
        const { seq: _seq, ...item } = bestEm as ActiveEmissive & { seq: number };
        emissive.push(item);
      }
    }

    return { arcs, lights, emissive };
  }
}
