import { STANDARD_BODY } from '@arena/spec';
import { moveOf, RULES, statsOf, type Fighter, type Side, type World } from '@arena/sim';
import type { FighterObs, Observation, Phase, ProjectileObs } from './types';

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

export function fighterObs(f: Fighter): FighterObs {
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
  };
}

interface Snap { f: [FighterObs, FighterObs]; proj: { owner: Side; x: number; y: number; vx: number; r: number }[] }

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
    this.hist.push({
      f: [fighterObs(w.fighters[0]), fighterObs(w.fighters[1])],
      proj: w.projectiles.map(p => ({ owner: p.owner, x: p.x, y: p.y, vx: p.vx, r: p.r })),
    });
    if (this.hist.length > this.delay + 1) this.hist.shift();
  }

  observe(w: World, side: Side): Observation {
    let me = fighterObs(w.fighters[side]);
    const old = this.hist[0] ?? { f: [fighterObs(w.fighters[0]), fighterObs(w.fighters[1])], proj: [] };
    // 读招拆投：被抓（thrown）的前 delay 帧里自己看不到自己被抓，状态相关的字段取 delay 帧之前的快照。
    // 拆投窗口只有 7 帧 < delay，所以不能"看到才拆"，只能预判对手要投、提前按 G。
    if (me.mode === 'thrown') {
      const past = this.hist[0]?.f[side];
      const p = past && past.mode !== 'thrown' ? past : null;
      me = { ...me, mode: p?.mode ?? 'stand', move: p?.move ?? null, phase: p?.phase ?? null, phaseFrame: p?.phaseFrame ?? me.phaseFrame, crouching: p?.crouching ?? false };
    }
    const op = old.f[1 - side]!;
    const projectiles: ProjectileObs[] = old.proj.map(p => ({ mine: p.owner === side, x: p.x, y: p.y, vx: p.vx, r: p.r }));
    const front = me.facing === 1 ? RULES.stageHalf - me.x : me.x + RULES.stageHalf;
    return {
      frame: w.frame, round: w.round, timeLeft: w.timer, delay: this.delay,
      self: me, opponent: op, projectiles,
      distance: Math.abs(op.x - me.x),
      wallFront: front,
      wallBack: 2 * RULES.stageHalf - front,
    };
  }
}
