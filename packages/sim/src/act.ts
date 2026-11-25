import { NEUTRAL_MODES, setMode, startMove } from './fighter';
import { available, consume } from './input';
import { RULES } from './rules';
import type { Fighter, Mode, Side, World } from './types';

export function act(w: World, i: Side): void {
  const f = w.fighters[i];
  if (f.mode === 'air') { tryAirAttack(f, w.af); return; }
  if (!NEUTRAL_MODES.includes(f.mode)) return;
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

export function moveByStick(f: Fighter): void {
  const s = f.inp;
  if (s.dash === 6) { setMode(f, 'dash_f', RULES.dashF.frames); return; }
  if (s.dash === 4) { setMode(f, 'dash_b', RULES.dashB.frames); return; }
  if (s.dir >= 7) {
    setMode(f, 'prejump');
    f.airDir = s.dir === 7 ? -1 : s.dir === 9 ? 1 : 0;
    return;
  }
  const next: Mode = s.dir <= 3 ? 'crouch' : s.dir === 6 ? 'walk_f' : s.dir === 4 ? 'walk_b' : 'stand';
  if (next !== f.mode) setMode(f, next);
}
