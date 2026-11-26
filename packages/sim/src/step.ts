import { act } from './act';
import { collectHits, resolveHits } from './combat';
import { feedInput, sanitizeInput, type FrameInput } from './input';
import { faceEachOther, physics, separate } from './motion';
import { advanceProjectiles, pruneProjectiles } from './projectile';
import { checkRound, tickRoundEnd } from './round';
import { tickFighter } from './tick';
import { tickThrown } from './throw';
import { utility } from './utility';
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
  // 投技与拆投会同时改写双方状态，必须在双方各自计时之后统一结算，避免 1P/2P 更新顺序造成一帧偏差
  for (const i of [0, 1] as const) if (w.fighters[i].mode === 'thrown') tickThrown(w, i);
  act(w, 0); act(w, 1);
  utility(w, 0); utility(w, 1);
  const order = Math.sign(w.fighters[1].x - w.fighters[0].x);
  physics(w, 0); physics(w, 1);
  separate(w, order);
  advanceProjectiles(w);
  resolveHits(w, collectHits(w));
  pruneProjectiles(w);
  faceEachOther(w);
  checkRound(w);
}
