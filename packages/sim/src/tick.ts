import { moveOf, setMode, toNeutral, totalFrames } from './fighter';
import { RULES } from './rules';
import { tickThrown } from './throw';
import type { Side, World } from './types';

export function tickFighter(w: World, i: Side): void {
  const f = w.fighters[i];
  f.t++;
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
    case 'thrown':
      tickThrown(w, i);
      break;
    case 'prejump':
      if (f.t >= RULES.prejump) {
        setMode(f, 'air');
        f.air = true;
        f.airAtk = false;
        f.vy = RULES.jumpVy;
        f.vx = f.airDir * f.facing * RULES.jumpVx;
      }
      break;
    case 'dash_f': case 'dash_b': case 'landing': case 'recover': case 'tech':
    case 'hitstun': case 'blockstun': case 'knockdown':
      if (f.t >= f.dur) toNeutral(f);
      break;
  }
  if (f.mode !== 'hitstun' && f.mode !== 'launched') {
    f.combo = 0;
    f.juggle = 0;
  }
}
