import { isNormal, type Slot } from '@arena/spec';
import { moveOf, NEUTRAL_MODES, setMode, startMove } from './fighter';
import { push } from './combat';
import { available, consume } from './input';
import { RULES } from './rules';
import { isV6 } from './rules06';
import { startThrow } from './throw';
import { tuningOf } from './tuning';
import type { Fighter, Mode, Side, World } from './types';

/**
 * 推防的按法：防御硬直中 L、H 在同一有效帧按下。不用 G：防御硬直里缓冲的 G 是硬直结束后的反投（rules-0.5 起就有）。
 * 条件不满足时 L、H 都不消耗，照旧留给硬直结束后的出招。
 */
export function pushblockPressed(f: Fighter, af: number): boolean {
  return available(f.inp, 'L', af) && available(f.inp, 'H', af) && f.inp.press.L === f.inp.press.H;
}

/** 花能量推开进攻方，墙边的剩余距离反向推给防守方。 */
export function tryPushblock(w: World, i: Side): boolean {
  const f = w.fighters[i];
  const pb = tuningOf(w.rules, w.exp).pushblock;
  if (!isV6(f) || f.mode !== 'blockstun' || f.pbUsed || !f.pbMelee
    || f.meter < pb.cost || !pushblockPressed(f, w.af)) return false;
  const attacker = w.fighters[1 - i]!;
  const dir = attacker.x !== f.x ? Math.sign(attacker.x - f.x) : f.facing; // 重合时推向自己面对的一侧，不把对手推到身后
  consume(f.inp, 'L');
  consume(f.inp, 'H');
  f.meter -= pb.cost;
  f.pbUsed = true;
  push(f, attacker, dir * pb.distance, true);
  w.events.push({ type: 'pushblock', side: i });
  return true;
}

export function act(w: World, i: Side): void {
  const f = w.fighters[i];
  if (f.mode === 'blockstun') { tryPushblock(w, i); return; }
  if (f.mode === 'attack') { if (f.contact && !f.parried && !f.air) tryCancel(w, i); return; }
  if (f.mode === 'air') { tryAirAttack(f, w.af); return; }
  if (!NEUTRAL_MODES.includes(f.mode)) return;
  if (trySuper(w, i)) return;
  if (available(f.inp, 'G', w.af)) { consume(f.inp, 'G'); startThrow(f); return; }
  if (trySpecial(w, i)) return;
  // 中跳：缓冲中的 L 是按着上方向按下的，且现在仍按着上。按 L 时没按上的缓冲仍出站轻；同时按着别的键不影响。
  const s = f.inp;
  if (isV6(f) && s.dir >= 7 && s.upL && available(s, 'L', w.af)) {
    consume(s, 'L');
    moveByStick(f, true);
    return;
  }
  if (startGroundAttack(f, w.af)) return;
  moveByStick(f);
}

export function tryAirAttack(f: Fighter, af: number): void {
  if (f.airAtk || !available(f.inp, 'H', af)) return;
  consume(f.inp, 'H');
  if (f.def.moves['j.H']) {
    f.airAtk = true;
    startMove(f, 'j.H');
  }
}

/** 地面普通技：H → 5H（蹲下按 H 没有招式，不出招），L → 5L / 2L */
export function startGroundAttack(f: Fighter, af: number): boolean {
  const s = f.inp;
  const crouch = s.dir <= 3;
  if (available(s, 'H', af)) {
    consume(s, 'H');
    if (!crouch && f.def.moves['5H']) { startMove(f, '5H'); return true; }
  }
  if (available(s, 'L', af)) {
    consume(s, 'L');
    const slot = crouch ? '2L' : '5L';
    if (f.def.moves[slot]) { startMove(f, slot); return true; }
  }
  return false;
}

export function moveByStick(f: Fighter, hop = false): void {
  const s = f.inp;
  if (s.dash === 6) { setMode(f, 'dash_f', RULES.dashF.frames); return; }
  if (s.dash === 4) { setMode(f, 'dash_b', RULES.dashB.frames); return; }
  if (s.dir >= 7) {
    setMode(f, 'prejump');
    f.airDir = s.dir === 7 ? -1 : s.dir === 9 ? 1 : 0;
    f.hop = hop;
    return;
  }
  const next: Mode = s.dir <= 3 ? 'crouch' : s.dir === 6 ? 'walk_f' : s.dir === 4 ? 'walk_b' : 'stand';
  if (next !== f.mode) setMode(f, next);
}

function tryCancel(w: World, i: Side): void {
  const f = w.fighters[i];
  const m = moveOf(f)!;
  if (f.y > 0) return; // 对空技上升途中不能取消，否则会悬停在空中
  if (m.cancel?.includes('super') && trySuper(w, i)) return;
  if (m.cancel?.includes('special') && isNormal(f.move!)) trySpecial(w, i);
}

export function trySuper(w: World, i: Side): boolean {
  const f = w.fighters[i];
  const s = f.inp;
  if (!f.def.moves.super || f.meter < RULES.meter.max) return false;
  if (f.def.moves.super.block === 'buff' && f.buff) return false;
  if (!available(s, 'SP', w.af) || !available(s, 'H', w.af) || Math.abs(s.press.SP - s.press.H) > RULES.simul) return false;
  consume(s, 'SP');
  consume(s, 'H');
  f.meter -= RULES.meter.max;
  startMove(f, 'super');
  return true;
}

export function trySpecial(w: World, i: Side): boolean {
  const f = w.fighters[i];
  const s = f.inp;
  if (!available(s, 'SP', w.af)) return false;
  const slot: Slot = s.dir === 6 ? '6SP' : s.dir <= 3 ? '2SP' : '5SP';
  const m = f.def.moves[slot];
  if (!m) return false;
  if (m.block === 'projectile' && w.projectiles.some(p => p.owner === i)) return false;
  if (m.block === 'buff' && f.buff) return false;
  consume(s, 'SP');
  startMove(f, slot);
  return true;
}
