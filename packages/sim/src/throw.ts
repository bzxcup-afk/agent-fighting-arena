import type { Slot } from '@arena/spec';
import { wallOf, buffed, gain, moveOf, setMode, toNeutral } from './fighter';
import { available, consume } from './input';
import { clamp, idiv, share } from './math';
import { RULES } from './rules';
import { isV6, knockdownFrames, R06, rollInvuln } from './rules06';
import type { Fighter, Mode, Side, World } from './types';

const UNTHROWABLE: readonly Mode[] = ['hitstun', 'blockstun', 'launched', 'knockdown', 'thrown', 'tech', 'ko', 'win', 'rise'];

export function startThrow(f: Fighter): void {
  setMode(f, 'throw');
  f.mf = 1;
}

export function canBeThrown(o: Fighter): boolean {
  if (o.y > 0 || o.air || UNTHROWABLE.includes(o.mode) || (isV6(o) && (o.throwProt > 0 || rollInvuln(o)))) return false;
  const m = o.mode === 'attack' ? moveOf(o) : null;
  return !(m?.invuln?.kind === 'all' && o.mf <= m.invuln.frames);
}

export function grab(w: World, i: Side): void {
  w.fighters[i].contact = true;
  setMode(w.fighters[1 - i]!, 'thrown', RULES.throw.tech);
}

export function techThrow(w: World): void {
  const [a, b] = w.fighters;
  const dir = b.x !== a.x ? Math.sign(b.x - a.x) : a.facing;
  const half = idiv(RULES.throw.techPush, 2);
  a.x = clamp(a.x - dir * half, -wallOf(a), wallOf(a));
  b.x = clamp(b.x + dir * half, -wallOf(b), wallOf(b));
  setMode(a, 'tech', RULES.throw.techRecovery);
  setMode(b, 'tech', RULES.throw.techRecovery);
  w.events.push({ type: 'throw_tech' });
}

/**
 * 投技成立：被投方硬倒地；rules-0.6 下倒地时向远离投方的方向滑出（R06.throwSlide，位移在 physics 里按倒地帧数分摊）。
 * 指令投在命中结算时成立，本帧的位移阶段已经过去，所以第一段在这里补上，两种投的总距离和帧数相同
 */
function throwDown(A: Fighter, D: Fighter, afterPhysics = false): void {
  setMode(D, 'knockdown', knockdownFrames(D.rules, 'hard'));
  D.kd = 'hard';
  if (!isV6(D)) return;
  D.slideDir = (D.x !== A.x ? Math.sign(D.x - A.x) : A.facing) as 1 | -1;
  if (afterPhysics) D.x = clamp(D.x + D.slideDir * share(R06.throwSlide.distance, R06.throwSlide.frames, 1), -wallOf(D), wallOf(D));
}

/** 被投方每帧调用：窗口内按 G 就拆投，窗口结束时投技成立 */
export function tickThrown(w: World, i: Side): void {
  const D = w.fighters[i];
  const A = w.fighters[1 - i]!;
  if (A.mode !== 'throw') { toNeutral(D); return; } // 投方在窗口内被打断：放开被投方
  if (available(D.inp, 'G', w.af)) { consume(D.inp, 'G'); techThrow(w); return; }
  if (D.t < D.dur) return;
  const dmg = buffed(RULES.throw.damage, A, D);
  D.hp -= dmg;
  throwDown(A, D);
  setMode(A, 'recover', RULES.throw.recovery);
  gain(A, dmg);
  gain(D, idiv(dmg, 2));
  w.events.push({ type: 'hit', attacker: (1 - i) as Side, slot: 'throw', damage: dmg, counter: false, combo: 1 });
}

/** 指令投成立：不能防、不能拆，直接造成伤害并让对手硬倒地 */
export function commandGrab(w: World, i: Side, slot: Slot): void {
  const A = w.fighters[i];
  const D = w.fighters[1 - i]!;
  const m = A.def.moves[slot]!;
  A.contact = true;
  const dmg = buffed(m.damage, A, D);
  D.hp -= dmg;
  throwDown(A, D, true);
  gain(A, dmg);
  gain(D, idiv(dmg, 2));
  w.hitstop = Math.max(w.hitstop, RULES.hitstop.hit);
  w.events.push({ type: 'hit', attacker: i, slot, damage: dmg, counter: false, combo: 1 });
}
