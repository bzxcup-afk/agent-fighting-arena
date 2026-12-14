import { ALL_SLOTS } from '@arena/spec';
import type { Button } from './input';
import { isV6, isV7 } from './rules06';
import { MODES, PHASES, type SimExperiment, type World } from './types';

const BUTTON_ORDER: readonly Button[] = ['L', 'H', 'SP', 'G'];

function expInts(e: SimExperiment): number[] {
  return [9900, e.counterPct ?? -1, e.superCounterPct ?? -1, e.invulnNoCounter ? 1 : 0,
    ...(e.comboStun ? [9901, e.comboStun.from, e.comboStun.per, e.comboStun.floor] : []),
    ...(e.sameMovePush ? [9902, e.sameMovePush.from, e.sameMovePush.extra] : []),
    ...(e.chip ? [9903, e.chip.specialPct, e.chip.normalPct, e.chip.noKill ? 1 : 0] : []),
    ...(e.pushblock ? [9904, e.pushblock.cost, e.pushblock.distance] : []),
    ...(e.blockThrowProt !== undefined ? [9905, e.blockThrowProt] : []),
    ...(e.comboPush ? [9906, e.comboPush.from, e.comboPush.per] : []),
    ...(e.wakeBufferClear ? [9907] : []),
    ...(e.wakeGuard ? [9908, e.wakeGuard] : []),
    ...(e.wakeLock ? [9909] : []),
    ...(e.wakeKeepSP ? [9910] : [])];
}

/** 把完整状态按固定顺序展开成整数，再做 FNV-1a 32 位哈希 */
export function hashWorld(w: World): string {
  const ints: number[] = [w.frame, w.af, w.hitstop, w.round, w.timer, w.wins[0], w.wins[1], w.draws, PHASES.indexOf(w.phase), w.pauseLeft];
  if (w.bestOf === 3) ints.push(w.bestOf);
  if (isV6(w)) ints.push(7100);
  if (isV7(w)) ints.push(7110);
  if (w.rules === 'rules-0.8') ints.push(8100);
  if (w.rules === 'rules-0.9') ints.push(9100);
  if (w.rules === 'rules-0.9.1') ints.push(9101);
  // 对照开关只在试验对局里出现，正式对局不进哈希
  if (w.exp) ints.push(...expInts(w.exp));
  for (const f of w.fighters) {
    ints.push(
      f.x, f.y, f.vx, f.vy, f.facing, f.air ? 1 : 0, f.airAtk ? 1 : 0, f.hp, f.meter, MODES.indexOf(f.mode), f.t, f.dur,
      f.crouching ? 1 : 0, f.move ? ALL_SLOTS.indexOf(f.move) : -1, f.mf, f.contact ? 1 : 0, f.airDir, f.combo, f.comboStart, f.juggle,
      f.kd === 'hard' ? 1 : 0,
    );
    // 输入缓冲决定后续帧的出招，必须纳入哈希，否则分歧要到下个检查点才会暴露
    const s = f.inp;
    ints.push(s.prevButtons, s.prevRel, s.dir, s.dash, s.lastTap6, s.lastTap4);
    for (const k of BUTTON_ORDER) ints.push(s.press[k], s.used[k]);
    // P1 新状态只在非默认值时进入哈希，旧对局的哈希保持不变
    if (f.caught) ints.push(7001);
    if (f.parried) ints.push(7002);
    if (f.buff) ints.push(7003, f.buff.kind === 'damage' ? 1 : 2, f.buff.pct, f.buff.left);
    if (f.blockChain) ints.push(7101, f.blockChain);
    if (f.throwProt) ints.push(7102, f.throwProt);
    if (f.pbUsed) ints.push(7103);
    if (f.pbMelee) ints.push(7104);
    if (f.rollDir) ints.push(7105, f.rollDir);
    if (f.hop) ints.push(7106);
    if (f.slideDir) ints.push(7108, f.slideDir);
    if (f.wakeLeft) ints.push(7110, f.wakeLeft);
    if (f.comboHits.length) ints.push(7109, ...f.comboHits.map(s => ALL_SLOTS.indexOf(s)));
    // upL 只影响 rules-0.6 的中跳；rules-0.5 不计入，旧回放哈希不变
    if (isV6(w) && s.upL) ints.push(7107);
  }
  for (const p of w.projectiles) ints.push(p.owner, ALL_SLOTS.indexOf(p.slot), p.x, p.y, p.vx, p.r, p.life, p.hits, p.cooldown);
  let h = 0x811c9dc5;
  for (const v of ints) {
    let x = v | 0;
    for (let k = 0; k < 4; k++) {
      h ^= x & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
      x >>>= 8;
    }
  }
  return h.toString(16).padStart(8, '0');
}
