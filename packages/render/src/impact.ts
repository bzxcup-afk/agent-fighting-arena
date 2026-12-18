import { moveOf, type Fighter, type Projectile, type Side, type SimEvent, type World } from '@arena/sim';
import { CAMERA } from './camera';
import { contactPoint, hitTargetPoint } from './fx';
import { hitPower, impactTier, SUPER_DIM, SUPER_ZOOM, throwStageOf, type ImpactTier } from './presentation';

export type ImpactKind = ImpactTier | 'block' | 'slam' | 'release' | 'ko' | 'catch' | 'teleport' | 'throw' | 'command_grab';
export interface Impact {
  frame: number; index: number; owner: Side; kind: ImpactKind;
  x: number; y: number; dir: number; power: number;
  source: 'circle' | 'trajectory' | 'body' | 'ground';
  upward?: boolean; airborne?: boolean; whiff?: boolean; super?: boolean; muted?: boolean; coreOnly?: boolean;
}
export interface Reaction { tier: ImpactTier | 'block'; frame: number; mode: Fighter['mode'] }

export function snapshot(w: World) {
  return {
    projectiles: w.projectiles.map(p => ({ ...p })),
    fighters: w.fighters.map((f, i) => ({
      mode: f.mode, y: f.y, flying: throwStageOf(w, i as Side)?.stage === 'flight',
    })),
  };
}
type Previous = ReturnType<typeof snapshot>;

function trajectory(previous: Projectile[], e: Extract<SimEvent, {type: 'hit' | 'block'}>) {
  const candidates = previous.filter(p => p.owner === e.attacker && p.slot === e.slot);
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function impactOf(w: World, e: SimEvent, index: number, prev?: Previous): Impact | null {
  const frame = w.frame;
  if (e.type === 'counter_catch') {
    const f = w.fighters[e.side];
    return { frame, index, owner: e.side, kind: 'catch', x: f.x, y: f.y + 1100, dir: f.facing, power: 1, source: 'body' };
  }
  if (e.type !== 'hit' && e.type !== 'block') return null;
  const owner = (1 - e.attacker) as Side;
  const a = w.fighters[e.attacker], d = w.fighters[owner];
  const p = e.detail?.projectile && prev ? trajectory(prev.projectiles, e) : undefined;
  const contact = contactPoint(w, e);
  const point = p ? { x: p.x + p.vx, y: p.y } : contact ?? hitTargetPoint(w, e);
  const kind = e.type === 'block' ? 'block' : e.slot === 'throw' ? 'throw'
    : a.def.moves[e.slot]?.block === 'command_grab' ? 'command_grab' : impactTier(e);
  return {
    frame, index, owner, ...point, source: p ? 'trajectory' : contact ? 'circle' : 'body',
    kind,
    dir: Math.sign(p ? p.vx : d.x - a.x) || a.facing, power: e.type === 'hit' ? hitPower(e) : 1,
    airborne: (prev?.fighters[owner]?.y ?? d.y) > 0, upward: d.mode === 'launched' && d.vy > 0,
    whiff: e.type === 'hit' && !!e.whiff, super: e.slot === 'super',
  };
}

const SHAKE: Partial<Record<ImpactKind, [number, number]>> = {
  light: [.0015, 2], heavy: [.0035, 5], counter: [.005, 6], super: [.006, 7], slam: [.0025, 4],
};
export function impactShake(events: Impact[], frame: number, dist: number, aspect: number): number {
  let peak = 0;
  for (const e of events) {
    const curve = SHAKE[e.kind], age = frame - e.frame;
    if (!curve || age < 0 || age >= curve[1] || e.coreOnly) continue;
    const amplitude = curve[0] * (e.muted ? .6 : 1) * (1 - age / (curve[1] - 1));
    if (amplitude > Math.abs(peak)) peak = e.dir * (age % 2 ? -1 : 1) * amplitude;
  }
  return peak * 2 * dist * Math.tan(CAMERA.fov / 2) * aspect;
}

/** 蓄势只读动作帧。退出时的曝光、取景回落按模拟步计。 */
export class SuperCue {
  zoom = 0;
  dim = 0;
  charging = false;
  connected = false;
  private last = 0;
  private hadProjectile = false;
  private fade = 0;
  private settle = 0;
  step(w: World, side: Side): boolean {
    const f = w.fighters[side];
    const m = f.mode === 'attack' && f.move === 'super' ? moveOf(f) : null;
    const mf = m ? f.mf : 0;
    if (mf && (!this.last || mf < this.last)) this.connected = false;
    const projectile = m?.block === 'projectile';
    const spawned = projectile && !this.hadProjectile && mf === m.spawn?.frame && (w.projectiles.some(p => p.owner === side && p.slot === 'super') ||
      w.events.some(e => (e.type === 'hit' || e.type === 'block') && e.attacker === side && e.slot === 'super' && e.detail?.projectile));
    const release = !!m && mf !== this.last && (projectile ? spawned : mf === m.startup + 1);
    const wasCharging = this.charging;
    this.charging = w.phase === 'fight' && !!m && mf > 0 && mf <= m.startup && (!projectile || mf < (m.spawn?.frame ?? Infinity));
    if (this.charging && m && m.startup >= 6 && mf < 18) {
      this.dim = SUPER_DIM * Math.min(mf / 3, 1);
      this.zoom = 1 - SUPER_ZOOM;
      this.fade = this.settle = 0;
    } else {
      const interrupted = wasCharging && !m;
      if (this.dim && !this.fade) this.fade = interrupted ? 2 : 4;
      if (this.zoom && !this.settle) this.settle = interrupted ? 2 : 6;
      if (interrupted) { this.fade = Math.min(2, this.fade); this.settle = Math.min(2, this.settle); }
      if (this.fade) this.dim *= 1 - 1 / this.fade--;
      if (this.settle) this.zoom *= 1 - 1 / this.settle--;
      if ((projectile && release) || this.charging || w.phase !== 'fight' || (!m && f.mode === 'attack')) this.zoom = 0;
      if (w.phase !== 'fight' || (!m && f.mode === 'attack') || (this.charging && m && m.startup < 6)) this.dim = 0;
    }
    this.hadProjectile = w.projectiles.some(p => p.owner === side);
    this.last = mf;
    return !!release;
  }
}

export function superCamera(base: { x: number; dist: number }, cues: readonly SuperCue[], xs: number[], aspect: number) {
  if (cues.every(c => c.charging)) return base;
  const i = cues[0]!.zoom >= cues[1]!.zoom ? 0 : 1;
  const zoom = cues[i]!.zoom;
  if (!zoom) return base;
  const dist = base.dist * (1 - zoom);
  const x = base.x + (xs[i]! - base.x) * zoom;
  const safe = .84 * dist * Math.tan(CAMERA.fov / 2) * aspect;
  return xs.every(center => Math.abs(center - x) + .55 <= safe) ? { x, dist } : base;
}
