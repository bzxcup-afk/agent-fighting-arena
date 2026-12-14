import { STANDARD_BODY } from '@arena/spec';
import { isV6, isV91, moveOf, R06, RULES, statsOf, tuningOf, type Fighter, type Side, type World } from '@arena/sim';
import type { FighterObs, ObsEvent, Observation, Phase, ProjectileObs } from './types';

/** 反应延迟 D：P1d 的研究没能区分 8/10/12（差异在抽样误差内），保持 spec 初值 10 */
export const REACTION_DELAY = 10;

function phaseOf(f: Fighter): { phase: Phase | null; phaseFrame: number } {
  const seg = (mf: number, s: number, a: number) =>
    mf <= s ? { phase: 'startup' as const, phaseFrame: mf }
      : mf <= s + a ? { phase: 'active' as const, phaseFrame: mf - s }
        : { phase: 'recovery' as const, phaseFrame: mf - s - a };
  if (f.mode === 'attack') { const m = moveOf(f); if (m) return seg(f.mf, m.startup, m.active); }
  if (f.mode === 'throw') return seg(f.mf, RULES.throw.startup, RULES.throw.active);
  return { phase: null, phaseFrame: f.t };
}

export function fighterObs(f: Fighter, pbCost: number = R06.pushblock.cost): FighterObs {
  const s = statsOf(f);
  return {
    x: f.x, y: f.y, vx: f.vx, vy: f.vy, facing: f.facing, hp: f.hp, meter: f.meter, mode: f.mode,
    move: f.mode === 'attack' ? f.move : f.mode === 'throw' ? 'throw' : null,
    ...phaseOf(f),
    air: f.air || f.y > 0,
    crouching: f.crouching || f.mode === 'crouch',
    combo: f.combo,
    body: { ...(f.def.body ?? STANDARD_BODY), hurtW: s.hurt.stand.w, hurtH: s.hurt.stand.h, walkF: s.walkF, throwRange: s.throwRange },
    buff: f.buff ? { ...f.buff } : null,
    left: f.dur > 0 ? Math.max(0, f.dur - f.t) : 0,
    knockdown: f.mode === 'knockdown' ? f.kd : null,
    rollDir: f.rollDir,
    blockChain: f.blockChain,
    pushblock: isV6(f) && f.mode === 'blockstun' && !f.pbUsed && f.pbMelee && f.meter >= pbCost,
    ...(isV91(f) ? { wakeGuard: f.wakeLeft ?? 0 } : {}),
  };
}

interface Snap { f: [FighterObs, FighterObs]; proj: { owner: Side; x: number; y: number; vx: number; r: number }[]; pushblocks: Side[] }

const pushblocksOf = (w: World): Side[] => w.events.flatMap(e => (e.type === 'pushblock' ? [e.side] : []));

/** 记录每帧快照；对手和飞行道具按 delay 帧之前的快照给出，自己用当前帧 */
export class ObsHistory {
  private readonly hist: Snap[] = [];
  private lastRound = -1;
  constructor(readonly delay: number = REACTION_DELAY) {}

  push(w: World): void {
    if (w.round !== this.lastRound) {
      this.hist.length = 0;
      this.lastRound = w.round;
    }
    const pbCost = tuningOf(w.rules, w.exp).pushblock.cost;
    this.hist.push({
      f: [fighterObs(w.fighters[0], pbCost), fighterObs(w.fighters[1], pbCost)],
      proj: w.projectiles.map(p => ({ owner: p.owner, x: p.x, y: p.y, vx: p.vx, r: p.r })),
      pushblocks: pushblocksOf(w),
    });
    if (this.hist.length > this.delay + 1) this.hist.shift();
  }

  observe(w: World, side: Side): Observation {
    const pbCost = tuningOf(w.rules, w.exp).pushblock.cost;
    let me = fighterObs(w.fighters[side], pbCost);
    const old: Snap = this.hist[0] ?? { f: [fighterObs(w.fighters[0], pbCost), fighterObs(w.fighters[1], pbCost)], proj: [], pushblocks: [] };
    // 读招拆投：被抓（thrown）的前 delay 帧里自己看不到自己被抓，状态相关的字段取 delay 帧之前的快照。
    // 拆投窗口只有 7 帧 < delay，所以不能"看到才拆"，只能预判对手要投、提前按 G。
    if (me.mode === 'thrown') {
      const past = this.hist[0]?.f[side];
      const p = past && past.mode !== 'thrown' ? past : null;
      me = { ...me, mode: p?.mode ?? 'stand', move: p?.move ?? null, phase: p?.phase ?? null, phaseFrame: p?.phaseFrame ?? 0, crouching: p?.crouching ?? false };
    }
    const op = old.f[1 - side]!;
    const projectiles: ProjectileObs[] = old.proj.map(p => ({ mine: p.owner === side, x: p.x, y: p.y, vx: p.vx, r: p.r }));
    // 自己的推防当帧可见，对手的推防和对手状态一样延迟。
    // 开局历史不满时 hist[0] 会连续好几帧不变，只在历史满了以后报对手事件，避免同一事件重复出现。
    const full = this.hist.length === this.delay + 1;
    const events: ObsEvent[] = [
      ...pushblocksOf(w).filter(s => s === side).map(() => ({ type: 'pushblock' as const, by: 'self' as const })),
      ...(full ? old.pushblocks : []).filter(s => s !== side).map(() => ({ type: 'pushblock' as const, by: 'opponent' as const })),
    ];
    const front = me.facing === 1 ? RULES.stageHalf - me.x : me.x + RULES.stageHalf;
    return {
      frame: w.frame, round: w.round, timeLeft: w.timer, delay: this.delay,
      self: me, opponent: op, projectiles,
      distance: Math.abs(op.x - me.x),
      wallFront: front,
      wallBack: 2 * RULES.stageHalf - front,
      events,
    };
  }
}
