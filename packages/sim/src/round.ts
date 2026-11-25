import { setMode } from './fighter';
import { RULES } from './rules';
import type { Side, World } from './types';
import { startRound } from './world';

export function checkRound(w: World): void {
  w.timer--;
  const [a, b] = w.fighters;
  const koA = a.hp <= 0;
  const koB = b.hp <= 0;
  if (koA || koB) { endRound(w, koA && koB ? null : koA ? 1 : 0, 'ko'); return; }
  if (w.timer <= 0) endRound(w, a.hp === b.hp ? null : a.hp > b.hp ? 0 : 1, 'time');
}

function endRound(w: World, winner: Side | null, reason: 'ko' | 'time'): void {
  if (winner === null) w.draws++;
  else w.wins[winner]++;
  w.events.push({ type: 'round_end', winner, reason });
  w.fighters.forEach((f, i) => setMode(f, winner === i ? 'win' : 'ko'));
  if (w.wins[0] >= RULES.winsNeeded || w.wins[1] >= RULES.winsNeeded || w.round >= RULES.maxRounds) {
    const mw: Side | null = w.wins[0] === w.wins[1] ? null : w.wins[0] > w.wins[1] ? 0 : 1;
    w.phase = 'matchEnd';
    w.result = { winner: mw };
    w.events.push({ type: 'match_end', winner: mw });
  } else {
    w.phase = 'roundEnd';
    w.pauseLeft = RULES.roundEndPause;
  }
}

export function tickRoundEnd(w: World): void {
  w.pauseLeft--;
  if (w.pauseLeft <= 0) startRound(w, w.round + 1);
}
