import { tryPushblock } from './act';
import { moveOf, setMode, toNeutral, totalFrames } from './fighter';
import { available, clearBuffer, clearNormals, consume, relDir } from './input';
import { RULES } from './rules';
import { isV6, isV91, physicsOf, R06, R091 } from './rules06';
import { tuningOf } from './tuning';
import type { Fighter, Side, World } from './types';

/**
 * rules-0.6 倒地结束：软倒地时按住后/前并按 L（输入缓冲内）→ 滚动并吃掉这次 L，否则原地起。
 * 只按方向不滚：按住后起身防御是常见习惯，不能被读成后滚（2026-12-08 由“只按方向”改来）。
 */
export function wake(f: Fighter, af: number): void {
  const rel = f.inp.dir;
  if (f.kd === 'soft' && (rel === 4 || rel === 6) && available(f.inp, 'L', af)) {
    consume(f.inp, 'L');
    setMode(f, 'roll', R06.roll.frames);
    f.rollDir = (rel === 6 ? f.facing : -f.facing) as 1 | -1;
  } else setMode(f, 'rise', R06.rise);
}

/** 起身保护：rules-0.9.1 正式规则，或对照开关 W1 / W2 / W3（见 SimExperiment） */
function wakeRule(w: World): { clear: boolean; keepSP: boolean; guard: number; lock: boolean } {
  if (isV91(w)) return { clear: true, keepSP: true, guard: R091.wakeGuard, lock: true };
  const e = w.exp;
  return { clear: !!e?.wakeBufferClear, keepSP: !!e?.wakeKeepSP, guard: e?.wakeGuard ?? 0, lock: !!e?.wakeLock };
}
const wakeClear = (w: World, f: Fighter): void => (wakeRule(w).keepSP ? clearNormals(f.inp) : clearBuffer(f.inp));
/** 起身、滚动结束回到可行动的那一帧 */
function onWake(w: World, f: Fighter): void {
  const r = wakeRule(w);
  if (r.clear) wakeClear(w, f);
  if (r.guard) f.wakeLeft = r.guard;
}

export function tickFighter(w: World, i: Side): void {
  const f = w.fighters[i];
  f.t++;
  if (f.throwProt > 0) f.throwProt--;
  if (f.wakeLeft) { f.wakeLeft--; if (wakeRule(w).lock) wakeClear(w, f); }
  if (f.buff && --f.buff.left <= 0) f.buff = null;
  switch (f.mode) {
    case 'attack':
      f.mf++;
      if (f.mf > totalFrames(moveOf(f)!)) {
        if (f.air) setMode(f, 'air');
        else if (f.y > 0) { setMode(f, 'air'); f.air = true; f.airAtk = true; f.vy = 0; f.vx = 0; }
        else toNeutral(f);
      }
      break;
    case 'throw':
      f.mf++;
      if (!f.contact && f.mf > RULES.throw.startup + RULES.throw.active) setMode(f, 'recover', RULES.throw.whiff);
      break;
    case 'prejump':
      if (f.t >= RULES.prejump) {
        setMode(f, 'air');
        f.air = true;
        f.airAtk = false;
        const P = physicsOf(f.rules);
        f.vy = f.hop ? P.hopVy : P.jumpVy;
        f.vx = f.airDir * f.facing * P.jumpVx;
      }
      break;
    case 'dash_f': case 'dash_b': case 'landing': case 'recover': case 'tech':
    case 'hitstun': case 'blockstun':
      if (f.t >= f.dur) {
        const stunned = f.mode === 'hitstun' || f.mode === 'blockstun';
        const blocked = f.mode === 'blockstun';
        // 一帧硬直会在 act 前结束，让停顿期间同时按下的 L+H 先有机会推防。
        if (f.mode === 'blockstun') tryPushblock(w, i);
        toNeutral(f);
        if (stunned && isV6(f)) f.throwProt = blocked ? tuningOf(w.rules, w.exp).blockThrowProt : R06.throwProt.stun;
      }
      break;
    case 'knockdown':
      if (f.t >= f.dur) { if (isV6(f)) wake(f, w.af); else toNeutral(f); }
      break;
    case 'rise':
      if (f.t >= f.dur) { toNeutral(f); f.throwProt = R06.throwProt.rise; onWake(w, f); }
      break;
    case 'roll':
      if (f.t >= f.dur) {
        const dx = w.fighters[1 - i]!.x - f.x;
        if (dx * f.facing < 0) {
          f.facing = dx > 0 ? 1 : -1;
          // 当前输入已经按旧朝向解读，换边后把方向与冲刺缓冲一起转换。
          const input = f.inp;
          input.dir = relDir(input.dir, -1);
          input.prevRel = input.dir;
          if (input.dash) input.dash = input.dash === 4 ? 6 : 4;
          [input.lastTap4, input.lastTap6] = [input.lastTap6, input.lastTap4];
        }
        toNeutral(f);
        onWake(w, f);
      }
      break;
  }
  if (f.mode !== 'hitstun' && f.mode !== 'launched') {
    f.combo = 0;
    f.juggle = 0;
  }
}
