import { CHECKPOINT_EVERY, cloneWorld, createWorld, hashWorld, rulesOf, step, unpackInput, type Replay, type SimEvent, type World } from '@arena/sim';
import type { CompiledFighter } from '@arena/spec';
import { HudTracker } from './hud';

export interface TimelineEntry { frame: number; event: SimEvent }
type Kind = SimEvent['type'];

/** 回放：构造时完整播一遍（时间线、快照、核对检查点），之后可以任意拖动 */
export class ReplayPlayer {
  readonly length: number;
  readonly timeline: TimelineEntry[] = [];
  /** hp[i] = 第 i+1 帧之后双方血量（画血量曲线用） */
  readonly hp: [number, number][] = [];
  /** 每局结束的帧号 */
  readonly roundEnds: number[] = [];
  readonly mismatch: number | null;
  w!: World;
  hud!: HudTracker;
  private readonly snaps: { at: number; w: World; hud: HudTracker }[] = [];

  constructor(private readonly p1: CompiledFighter, private readonly p2: CompiledFighter, private readonly r: Replay, readonly snapshotEvery = 300) {
    this.length = r.inputs.length;
    const w = createWorld(p1, p2, { startX: r.startX, rules: rulesOf(r.rules), bestOf: r.bestOf });
    const hud = new HudTracker();
    const cps: string[] = [];
    this.snaps.push({ at: 0, w: cloneWorld(w), hud: hud.clone() });
    for (let i = 0; i < this.length; i++) {
      this.apply(w, i);
      hud.observe(w);
      for (const e of w.events) {
        this.timeline.push({ frame: i + 1, event: e });
        if (e.type === 'round_end') this.roundEnds.push(i + 1);
      }
      this.hp.push([w.fighters[0].hp, w.fighters[1].hp]);
      if (w.frame % CHECKPOINT_EVERY === 0) cps.push(hashWorld(w));
      if ((i + 1) % snapshotEvery === 0) this.snaps.push({ at: i + 1, w: cloneWorld(w), hud: hud.clone() });
    }
    cps.push(hashWorld(w));
    const n = Math.min(cps.length, r.checkpoints.length);
    let bad: number | null = null;
    for (let i = 0; i < n && bad === null; i++) if (cps[i] !== r.checkpoints[i]) bad = i;
    if (bad === null && cps.length !== r.checkpoints.length) bad = n;
    this.mismatch = bad;
    this.seek(0);
  }

  private apply(w: World, i: number): void {
    const [a, b] = this.r.inputs[i]!;
    step(w, [unpackInput(a), unpackInput(b)]);
  }

  get pos(): number { return this.w.frame; }

  seek(n: number): void {
    const target = Math.max(0, Math.min(this.length, Math.floor(n)));
    let snap = this.snaps[0]!;
    for (const s of this.snaps) if (s.at <= target) snap = s;
    this.w = cloneWorld(snap.w); // 快照本身不能被播放改动
    this.hud = snap.hud.clone();
    while (this.w.frame < target) {
      this.apply(this.w, this.w.frame);
      this.hud.observe(this.w);
    }
  }

  /** 事件索引保留硬直起点，避免 hitstop 期间 f.t 不增长导致预演窗口过短。 */
  seekWithEffects(n: number, renderer: Pick<import('./arena-renderer').ArenaRenderer, 'reset' | 'onStep'>): void {
    this.seek(n);
    const target = this.pos;
    let from = target - 48;
    for (const side of [0, 1] as const) {
      const f = this.w.fighters[side];
      if (['hitstun', 'blockstun', 'launched', 'knockdown', 'ko'].includes(f.mode)) {
        for (let i = this.timeline.length - 1; i >= 0; i--) {
          const { frame, event } = this.timeline[i]!;
          if (frame <= target && (event.type === 'hit' || event.type === 'block') && event.attacker !== side) {
            from = Math.min(from, frame - 13);
            break;
          }
        }
      }
      if (f.mode === 'attack' && f.move === 'super') from = Math.min(from, target - f.mf - 12);
    }
    this.seek(from);
    renderer.reset(this.w);
    while (this.pos < target && this.stepForward()) renderer.onStep(this.w, true);
  }

  stepForward(): boolean {
    if (this.pos >= this.length) return false;
    this.apply(this.w, this.pos);
    this.hud.observe(this.w);
    return true;
  }

  private match = (t: TimelineEntry, kinds?: Kind[]) => !kinds || kinds.includes(t.event.type);

  nextEventFrame(from: number, kinds?: Kind[]): number | null {
    return this.timeline.find(t => t.frame > from && this.match(t, kinds))?.frame ?? null;
  }

  prevEventFrame(from: number, kinds?: Kind[]): number | null {
    const before = this.timeline.filter(t => t.frame < from && this.match(t, kinds));
    return before.at(-1)?.frame ?? null;
  }

  eventsUpTo(frame: number, kinds?: Kind[]): TimelineEntry[] {
    return this.timeline.filter(t => t.frame <= frame && this.match(t, kinds));
  }
}
