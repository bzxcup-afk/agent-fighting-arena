import { isNormal, type Guard, type Slot } from '@arena/spec';
import { wallOf, statsOf, buffed, gain, moveOf, setMode } from './fighter';
import { touchVia, toWorld } from './geometry';
import { clamp, idiv } from './math';
import { RULES } from './rules';
import { isV6, knockdownFrames, physicsOf, R06, rollInvuln } from './rules06';
import { canBeThrown, commandGrab, grab, techThrow } from './throw';
import { tuningOf } from './tuning';
import type { Fighter, Mode, Projectile, Side, World } from './types';

export type HitCheck =
  | { kind: 'strike'; attacker: Side; slot: Slot; projectile?: Projectile; circle: number; via: 'box' | 'ext' }
  | { kind: 'grab'; attacker: Side }
  | { kind: 'catch'; attacker: Side }
  | { kind: 'cgrab'; attacker: Side; slot: Slot };
type Strike = Extract<HitCheck, { kind: 'strike' }>;
export type Stance = 'stand' | 'crouch' | null;

/** 本帧的防御姿态：只看本帧的方向输入（按住后 = 立防，按住后下 = 蹲防）；防御硬直中保持原来的姿态 */
export function blockStance(f: Fighter): Stance {
  if (f.y > 0 || f.air) return null;
  const d = f.inp.dir;
  if (f.mode === 'blockstun') return d === 1 ? 'crouch' : d === 4 ? 'stand' : f.crouching ? 'crouch' : 'stand';
  if (f.mode !== 'stand' && f.mode !== 'crouch' && f.mode !== 'walk_f' && f.mode !== 'walk_b') return null;
  // 起身保护（rules-0.9.1）：不用按后，按姿势自动防御——按着下（1/2/3）蹲防，否则站防
  if ((f.wakeLeft ?? 0) > 0) return d <= 3 ? 'crouch' : 'stand';
  return d === 1 ? 'crouch' : d === 4 ? 'stand' : null;
}

export const guardAllows = (guard: Guard, stance: Stance): boolean =>
  stance !== null && (guard === 'mid' || (guard === 'high' && stance === 'stand') || (guard === 'low' && stance === 'crouch'));

export function invulnerableTo(o: Fighter, attackerAirborne: boolean, projectile: boolean): boolean {
  if (o.mode === 'knockdown' || o.mode === 'thrown' || o.mode === 'rise' || rollInvuln(o)) return true;
  const m = o.mode === 'attack' ? moveOf(o) : null;
  if (!m?.invuln || o.mf > m.invuln.frames) return false;
  return m.invuln.kind === 'all' || (attackerAirborne && !projectile);
}

/** 连段超过 90 帧后，每多 30 帧受击硬直减 2，下限 6 */
export function decayedHitstun(stun: number, n: number, len: number): number {
  if (n <= 1 || len <= RULES.decay.after) return stun;
  return Math.max(RULES.decay.floor, stun - RULES.decay.amount * idiv(len - RULES.decay.after, RULES.decay.every));
}

/** o 正处于当身窗口内（尚未当住任何东西） */
export function catching(o: Fighter): boolean {
  if (o.mode !== 'attack' || o.caught) return false;
  const m = moveOf(o);
  return !!m && m.block === 'counter' && o.mf >= m.counter.from && o.mf <= m.counter.to;
}

export function collectHits(w: World): HitCheck[] {
  const out: HitCheck[] = [];
  for (const i of [0, 1] as const) {
    const f = w.fighters[i];
    const o = w.fighters[1 - i]!;
    if (f.mode === 'throw' && !f.contact && f.mf > RULES.throw.startup && f.mf <= RULES.throw.startup + RULES.throw.active
      && canBeThrown(o) && Math.abs(o.x - f.x) <= statsOf(f).throwRange) {
      out.push({ kind: 'grab', attacker: i });
    }
    if (f.mode !== 'attack' || f.contact) continue;
    const m = moveOf(f)!;
    if (m.block === 'command_grab') {
      const k = f.mf - m.startup - 1;
      if (k >= 0 && k < m.active && canBeThrown(o) && Math.abs(o.x - f.x) <= m.grab.range) {
        out.push({ kind: 'cgrab', attacker: i, slot: f.move! });
      }
      continue;
    }
    if (m.block === 'counter' && !f.caught) continue; // 当身没成立：反击段不出判定
    const k = f.mf - m.startup - 1;
    if (k < 0 || k >= m.active) continue;
    const circles = m.hit[k]!.map(c => toWorld(f, c));
    if (circles.length && !invulnerableTo(o, f.y > 0, false)) {
      let circle = -1;
      let via: 'box' | 'ext' | null = null;
      for (let j = 0; j < circles.length && !via; j++) { via = touchVia(circles[j]!, o); if (via) circle = j; }
      if (via) out.push(catching(o) ? { kind: 'catch', attacker: i } : { kind: 'strike', attacker: i, slot: f.move!, circle, via });
    }
  }
  for (const p of w.projectiles) {
    const o = w.fighters[1 - p.owner]!;
    if (p.cooldown !== 0 || p.hits <= 0 || invulnerableTo(o, false, true)) continue;
    const via = touchVia({ x: p.x, y: p.y, r: p.r }, o);
    if (via) out.push({ kind: 'strike', attacker: p.owner, slot: p.slot, projectile: p, circle: -1, via });
  }
  return out;
}

interface Snap { mode: Mode; y: number; air: boolean; crouch: boolean; stance: Stance; inStartup: boolean; whiffRecovery: boolean }
function snap(f: Fighter): Snap {
  const m = moveOf(f);
  return {
    mode: f.mode, y: f.y, air: f.air,
    crouch: f.mode === 'crouch' || f.crouching,
    stance: blockStance(f),
    inStartup: (f.mode === 'attack' && !!m && f.mf <= m.startup) || (f.mode === 'throw' && f.mf <= RULES.throw.startup),
    // 收招中且这一招没有打中或被防（飞行道具不算接触，放波后的收招也算）
    whiffRecovery: f.mode === 'attack' && !!m && f.mf > m.startup + m.active && !f.contact,
  };
}

/** 同一帧的所有命中基于同一份快照同时结算 */
export function resolveHits(w: World, hits: HitCheck[]): void {
  if (hits.length === 0) return;
  const snaps = [snap(w.fighters[0]), snap(w.fighters[1])];
  let stop = 0;
  for (const h of hits) if (h.kind === 'catch') stop = Math.max(stop, applyCatch(w, h.attacker));
  for (const h of hits) if (h.kind === 'strike') stop = Math.max(stop, applyStrike(w, h, snaps[1 - h.attacker]!));
  w.hitstop = Math.max(w.hitstop, stop);
  // 投技（普通投、指令投）放在打击之后结算：投的一方如果在本帧被打中或被防住，就不再处于投的状态，投自然作废
  const grabs = hits.filter((h): h is Extract<HitCheck, { kind: 'grab' | 'cgrab' }> => {
    const A = w.fighters[h.attacker];
    const ok = h.kind === 'grab' ? A.mode === 'throw' : h.kind === 'cgrab' && A.mode === 'attack' && A.move === h.slot;
    return ok && canBeThrown(w.fighters[1 - h.attacker]!);
  });
  if (grabs.length === 2) techThrow(w);
  else if (grabs.length === 1) {
    const g = grabs[0]!;
    if (g.kind === 'cgrab') commandGrab(w, g.attacker, g.slot);
    else grab(w, g.attacker);
  }
}

function markContact(A: Fighter, p: Projectile | undefined): void {
  if (p) { p.hits--; p.cooldown = RULES.projectileRehit; } else A.contact = true;
}

/** 防守方被推 dx；若被墙挡住，近身攻击时把剩余距离反推给攻方 */
export function push(A: Fighter, D: Fighter, dx: number, melee: boolean): void {
  const want = D.x + dx;
  D.x = clamp(want, -wallOf(D), wallOf(D));
  const over = want - D.x;
  if (melee && over !== 0) A.x = clamp(A.x - over, -wallOf(A), wallOf(A));
}

function launch(D: Fighter, already: boolean, dirX: 1 | -1): void {
  setMode(D, 'launched');
  D.air = true;
  const P = physicsOf(D.rules);
  D.vy = already ? P.juggleVy : P.launchVy;
  D.vx = dirX * RULES.launchVx;
}

/** 当身成立：打击方这一招作废（算已接触、不能取消），当身方下一帧进入反击段 */
function applyCatch(w: World, i: Side): number {
  const A = w.fighters[i];
  const D = w.fighters[1 - i]!;
  A.contact = true;
  A.parried = true;
  const m = moveOf(D)!;
  D.caught = true;
  D.mf = m.startup;
  w.events.push({ type: 'counter_catch', side: (1 - i) as Side, slot: D.move! });
  return RULES.hitstop.block;
}

/** 被防推开：0.5 用招式自己的 pushback；0.6 保底 R06.blockPushFloor，并按本串连防的次数递增 */
export function blockPush(f: Fighter, pushback: number, chain: number): number {
  if (!isV6(f)) return pushback;
  const ramp = R06.blockPushRampPct;
  const pct = ramp[Math.min(chain, ramp.length) - 1]!;
  return idiv(Math.max(pushback, R06.blockPushFloor) * pct, 100);
}

function applyStrike(w: World, h: Strike, sd: Snap): number {
  const A = w.fighters[h.attacker];
  const D = w.fighters[1 - h.attacker]!;
  const m = A.def.moves[h.slot]!;
  const p = h.projectile;
  const dirX: 1 | -1 = p ? (p.vx < 0 ? -1 : 1) : A.facing;
  const detail = { mf: p ? 0 : A.mf, circle: h.circle, via: h.via, projectile: !!p };

  if (guardAllows(m.guard, sd.stance)) {
    markContact(A, p);
    const T = tuningOf(w.rules, w.exp);
    const pct = isNormal(h.slot) ? T.chip.normalPct : T.chip.specialPct;
    let chip = pct ? buffed(idiv(m.damage * pct, 100), A, D) : 0;
    if (T.chip.noKill) chip = Math.max(0, Math.min(chip, D.hp - 1));
    D.hp -= chip;
    const again = D.mode === 'blockstun';
    const chain = isV6(D) ? (again ? D.blockChain + 1 : 1) : 0;
    const pbUsed = again && D.pbUsed;
    setMode(D, 'blockstun', m.blockstun);
    D.crouching = sd.stance === 'crouch';
    if (isV6(D)) { D.blockChain = chain; D.pbUsed = pbUsed; D.pbMelee = !p; }
    push(A, D, dirX * blockPush(D, m.pushback, chain), !p);
    gain(A, idiv(m.damage, 2));
    gain(D, idiv(m.damage, 4));
    w.events.push({ type: 'block', attacker: h.attacker, slot: h.slot, chip, detail });
    return RULES.hitstop.block;
  }

  if (sd.mode === 'launched' && D.juggle + m.juggle > RULES.juggleMax) return 0;
  // 飞行道具的后续段不算“又一次出招”，C2 只按第一段计数（必须在 markContact 扣段数之前判断）
  const fresh = !p || (m.block === 'projectile' && p.hits === m.projectile.hits);
  markContact(A, p);
  const T = tuningOf(w.rules, w.exp);
  const n = sd.mode === 'hitstun' || sd.mode === 'launched' ? D.combo + 1 : 1;
  if (n === 1) { D.comboStart = w.af; if (D.comboHits.length) D.comboHits = []; }
  D.combo = n;
  if (T.sameMovePush && fresh) D.comboHits = [...D.comboHits, h.slot];
  const counter = (sd.inStartup || (isV6(D) && sd.whiffRecovery)) && !(T.invulnNoCounter && m.invuln);
  let dmg = idiv(m.damage * Math.max(RULES.scaling.minPct, 100 - RULES.scaling.stepPct * (n - 1)), 100);
  if (counter) dmg = idiv(dmg * (h.slot === 'super' ? T.superCounterPct : T.counterPct), 100);
  dmg = buffed(dmg, A, D);
  D.hp -= dmg;
  let stun = decayedHitstun(m.hitstun + (counter ? RULES.counter.hitstun : 0), n, w.af - D.comboStart);
  if (T.comboStun && n >= T.comboStun.from) stun = Math.max(T.comboStun.floor, stun - T.comboStun.per * (n - T.comboStun.from + 1));
  const same = T.sameMovePush ? D.comboHits.filter(s => s === h.slot).length : 0;
  const extra = T.sameMovePush && same >= T.sameMovePush.from ? T.sameMovePush.extra : 0;
  const ramp = T.comboPush && n >= T.comboPush.from ? T.comboPush.per * (n - T.comboPush.from + 1) : 0;

  if (sd.y > 0 || sd.air || sd.mode === 'launched' || m.knockdown === 'launch') {
    D.juggle += m.juggle;
    launch(D, sd.mode === 'launched', dirX);
  } else if (m.knockdown === 'soft' || m.knockdown === 'hard') {
    setMode(D, 'knockdown', knockdownFrames(D.rules, m.knockdown));
    D.kd = m.knockdown;
  } else {
    setMode(D, 'hitstun', stun);
    D.crouching = sd.crouch;
    push(A, D, dirX * (m.pushback + extra + ramp), !p);
  }
  gain(A, dmg);
  gain(D, idiv(dmg, 2));
  const whiff = counter && !sd.inStartup && isV6(D) && sd.whiffRecovery;
  w.events.push({ type: 'hit', attacker: h.attacker, slot: h.slot, damage: dmg, counter, combo: n, detail, ...(whiff ? { whiff: true as const } : {}) });
  return RULES.hitstop.hit;
}
