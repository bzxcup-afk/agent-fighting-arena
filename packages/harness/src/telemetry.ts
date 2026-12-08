import { moveOf, R06, RULES, type Mode, type Projectile, type Side, type World } from '@arena/sim';
import { ALL_SLOTS, type Slot } from '@arena/spec';

export interface SlotStats { uses: number; hit: number; block: number; whiff: number; damage: number }
export interface StyleStats {
  hops: number; jumps: number; airAttacks: number;
  /** 普通技出手总数，其中多少次在 [1500, 2200) u。 */
  normals: number; midNormals: number;
  /** 打中挥空收招的对手而算 counter 的次数（取模拟器的 whiff 标记）。 */
  recoveryCounters: number;
  /** 从自己脚下穿过的对手飞行道具次数。 */
  projJumped: number;
  /** rules-0.6：推防次数、后滚 / 前滚起身次数、滚动最后几帧（无敌结束后）被打中的次数。 */
  pushblocks: number; rollsBack: number; rollsFwd: number; rollPunished: number;
}
export interface SideTelemetry { slots: Partial<Record<Slot | 'throw', SlotStats>>; damageDealt: number; damageTaken: number; punished: number[]; style?: StyleStats }
export interface RoundSpacing { frames: number; sum: number; far: number }
export interface RoundTelemetry { round: number; winner: Side | null; reason: 'ko' | 'time'; frames: number; sides: [SideTelemetry, SideTelemetry]; facts: string[]; spacing: RoundSpacing }

interface Prev { mode: Mode; t: number; move: Slot | null; mf: number; contact: boolean; inRecovery: boolean; x: number }

const WHIFF_TO: readonly Mode[] = ['stand', 'crouch', 'walk_f', 'walk_b', 'air', 'landing'];
const KEYS: readonly (Slot | 'throw')[] = [...ALL_SLOTS, 'throw'];
const NORMALS: readonly Slot[] = ['5L', '2L', '5H'];
const newSide = (): SideTelemetry & { style: StyleStats } => ({
  slots: {}, damageDealt: 0, damageTaken: 0, punished: [],
  style: { hops: 0, jumps: 0, airAttacks: 0, normals: 0, midNormals: 0, recoveryCounters: 0, projJumped: 0, pushblocks: 0, rollsBack: 0, rollsFwd: 0, rollPunished: 0 },
});

export class TelemetryTracker {
  readonly rounds: RoundTelemetry[] = [];
  private sides: [ReturnType<typeof newSide>, ReturnType<typeof newSide>] = [newSide(), newSide()];
  private spacing: RoundSpacing = { frames: 0, sum: 0, far: 0 };
  private prev: [Prev, Prev] | null = null;
  private projSide = new WeakMap<Projectile, number>();

  private slot(side: Side, k: Slot | 'throw'): SlotStats {
    return (this.sides[side].slots[k] ??= { uses: 0, hit: 0, block: 0, whiff: 0, damage: 0 });
  }

  observe(w: World): void {
    const d = Math.abs(w.fighters[1].x - w.fighters[0].x);
    if (w.phase === 'fight') {
      this.spacing.frames++;
      this.spacing.sum += d;
      if (d > 2000) this.spacing.far++;
    }
    const prev = this.prev;
    for (const side of [0, 1] as const) {
      const f = w.fighters[side];
      const p = prev?.[side];
      const style = this.sides[side].style;
      if (p?.mode === 'prejump' && f.mode === 'air') {
        if (f.hop) style.hops++;
        else style.jumps++;
      }
      if (f.mode === 'roll' && p && p.mode !== 'roll') {
        if (f.rollDir === f.facing) style.rollsFwd++;
        else style.rollsBack++;
      }
      if (f.mode === 'attack' && f.move && (!p || p.mode !== 'attack' || p.move !== f.move || f.mf < p.mf)) {
        this.slot(side, f.move).uses++;
        if (f.move === 'j.H') style.airAttacks++;
        if (NORMALS.includes(f.move)) {
          style.normals++;
          if (d >= 1500 && d < 2200) style.midNormals++;
        }
      }
      if (f.mode === 'throw' && p?.mode !== 'throw') this.slot(side, 'throw').uses++;
      if (p?.mode === 'attack' && p.move && !p.contact && WHIFF_TO.includes(f.mode)
        && !['projectile', 'teleport', 'buff'].includes(f.def.moves[p.move]?.block ?? '')) this.slot(side, p.move).whiff++;
      if (p?.mode === 'throw' && f.mode === 'recover') this.slot(side, 'throw').whiff++;
    }
    for (const shot of w.projectiles) {
      const side = (1 - shot.owner) as Side;
      const defender = w.fighters[side];
      const now = Math.sign(shot.x - defender.x);
      if (!now) continue; // 中心重合时保留上一侧，下一帧仍能识别穿越。
      const before = this.projSide.get(shot);
      // 只算主动起跳：被打飞、空中受击时道具从身下经过不算
      const jumping = defender.mode === 'air' || (defender.mode === 'attack' && defender.air);
      if (before !== undefined && before !== now && jumping && defender.y > shot.y + shot.r) {
        this.sides[side].style.projJumped++;
      }
      this.projSide.set(shot, now);
    }
    let ended = false;
    for (const e of w.events) {
      if (e.type === 'hit' || e.type === 'block') {
        const d = (1 - e.attacker) as Side;
        const s = this.slot(e.attacker, e.slot);
        if (e.type === 'hit') {
          s.hit++;
          s.damage += e.damage;
          this.sides[e.attacker].damageDealt += e.damage;
          this.sides[d].damageTaken += e.damage;
          if (prev?.[d].inRecovery) this.sides[d].punished.push(prev[d].x);
          if (e.whiff) this.sides[e.attacker].style.recoveryCounters++;
          const was = prev?.[d];
          if (was?.mode === 'roll' && was.t >= R06.roll.invuln) this.sides[d].style.rollPunished++;
        } else {
          s.block++;
          if (e.chip > 0) {
            s.damage += e.chip;
            this.sides[e.attacker].damageDealt += e.chip;
            this.sides[d].damageTaken += e.chip;
          }
        }
      }
      if (e.type === 'pushblock') this.sides[e.side].style.pushblocks++;
      if (e.type === 'round_end') { this.finish(w, e.winner, e.reason); ended = true; }
    }
    this.prev = ended ? null : [this.snap(w, 0), this.snap(w, 1)];
  }

  private snap(w: World, side: Side): Prev {
    const f = w.fighters[side];
    const m = f.mode === 'attack' ? moveOf(f) : null;
    return { mode: f.mode, t: f.t, move: f.move, mf: f.mf, contact: f.contact, inRecovery: !!m && f.mf > m.startup + m.active, x: f.x };
  }

  private finish(w: World, winner: Side | null, reason: 'ko' | 'time'): void {
    this.rounds.push({ round: w.round, winner, reason, frames: RULES.roundFrames - w.timer, sides: this.sides, facts: facts(this.sides), spacing: this.spacing });
    this.sides = [newSide(), newSide()];
    this.spacing = { frames: 0, sum: 0, far: 0 };
    this.prev = null;
    this.projSide = new WeakMap();
  }
}

function facts(sides: [SideTelemetry, SideTelemetry]): string[] {
  const out: string[] = [];
  sides.forEach((s, i) => {
    const P = `P${i + 1}`;
    const used = KEYS.filter(k => s.slots[k]);
    const top = used.reduce<(Slot | 'throw') | null>((a, k) => (s.slots[k]!.damage > (a ? s.slots[a]!.damage : 0) ? k : a), null);
    if (top) out.push(`${P} 伤害主要来自 ${top}（${s.slots[top]!.damage}）`);
    for (const k of used) if (s.slots[k]!.whiff >= 3) out.push(`${P} 的 ${k} 挥空 ${s.slots[k]!.whiff} 次`);
    if (s.punished.length) out.push(`${P} 在收招中被打 ${s.punished.length} 次`);
    for (const k of used) if (s.slots[k]!.block >= 3) out.push(`${P} 的 ${k} 被防 ${s.slots[k]!.block} 次`);
  });
  return out;
}
