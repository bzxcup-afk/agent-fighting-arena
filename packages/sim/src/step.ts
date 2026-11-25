import { act } from './act';
import { collectHits, resolveHits } from './combat';
import { feedInput, sanitizeInput, type FrameInput } from './input';
import { faceEachOther, physics, separate } from './motion';
import { advanceProjectiles, pruneProjectiles } from './projectile';
import { checkRound, tickRoundEnd } from './round';
import { tickFighter } from './tick';
import type { World } from './types';

export function step(w: World, inputs: readonly [FrameInput, FrameInput]): void {
  w.frame++;
  w.events = [];
  feedInput(w.fighters[0].inp, sanitizeInput(inputs[0]), w.fighters[0].facing, w.af);
  feedInput(w.fighters[1].inp, sanitizeInput(inputs[1]), w.fighters[1].facing, w.af);
  if (w.phase === 'matchEnd') return;
  if (w.hitstop > 0) { w.hitstop--; return; }
  w.af++;
  if (w.phase === 'roundEnd') { tickRoundEnd(w); return; }
  tickFighter(w, 0); tickFighter(w, 1);
  act(w, 0); act(w, 1);
  physics(w, 0); physics(w, 1);
  separate(w);
  advanceProjectiles(w);
  resolveHits(w, collectHits(w));
  pruneProjectiles(w);
  faceEachOther(w);
  checkRound(w);
}
