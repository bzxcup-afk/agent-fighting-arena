/**
 * 天梯 / 对照试验 / 练习池画像共用的逐帧采集：重放一场对局的输入，统计无敌招式、打康、飞行道具/投技伤害、连段段数与龟缩指标。
 */
import { join } from 'node:path';
import { loadPack, resolveBrain, type Entrant } from '@arena/harness';
import { createWorld, relDir, rulesOf, step, unpackInput, type Side, type SimExperiment, type World } from '@arena/sim';
import { REPO_ROOT } from './anchors';
import { ladderAssetDir } from './ladder-roster';
import type { LadderGameSide } from './ladder';

export const ROOT = REPO_ROOT;
export const PUBLIC = join(ROOT, 'apps/arena/public');
export const BEST_OF = 3;

/** 一方在一场 BO3 里的统计 */
export interface SideStats {
  key: string;
  frames: number; rounds: number; timeouts: number;
  dmg: number; dmgTaken: number;
  /** 必杀技无敌（对空技）造成的伤害、超杀无敌造成的伤害 */
  invDmg: number; superInvDmg: number;
  /** 飞行道具伤害、投技伤害（普通投 + 指令投） */
  projDmg: number; throwDmg: number;
  /** 打康伤害（含超出 1.0 倍的部分） */
  counterDmg: number;
  /** 必杀技无敌招式：使用次数与结果；context = 出招时对手的状态，from = 自己出招前的状态 */
  inv: { uses: number; hit: number; block: number; whiff: number; punished: number; punishDmg: number; context: Record<string, number>; from: Record<string, number>; ctxHit: Record<string, number> };
  /** 起手命中（连段第 1 段）次数与其中由无敌招式造成的次数 */
  openers: number; invOpeners: number;
  attackStarts: number;
  /** 后退（按后方向或后撤步）、防御硬直、前进的帧数 */
  back: number; guard: number; fwd: number;
  distSum: number;
  /** 每个完整连段的总伤害与段数 */
  combos: number[]; comboCur: number;
  comboHits: number[]; comboHitCur: number;
}
export interface MatchStats { seq: number; ok: boolean; sides: [SideStats, SideStats]; quiet: { segments: number; frames: number; far: number } }

export const newSide = (key: string): SideStats => ({
  key, frames: 0, rounds: 0, timeouts: 0, dmg: 0, dmgTaken: 0, invDmg: 0, superInvDmg: 0, projDmg: 0, throwDmg: 0, counterDmg: 0,
  inv: { uses: 0, hit: 0, block: 0, whiff: 0, punished: 0, punishDmg: 0, context: {}, from: {}, ctxHit: {} },
  openers: 0, invOpeners: 0, attackStarts: 0, back: 0, guard: 0, fwd: 0, distSum: 0, combos: [], comboCur: 0, comboHits: [], comboHitCur: 0,
});
const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };

export function loadEntrant({ key, resource }: LadderGameSide): Entrant {
  const pack = loadPack(ladderAssetDir(PUBLIC, resource.base), { published: true, legacy: true, balance: resource.balance ?? undefined });
  const brain = resolveBrain(pack, resource.brain);
  return { pack: { ...pack, id: key, fighter: { ...pack.fighter, id: key } }, brain };
}

/** 对手在我方出招那一帧的状态分类 */
function oppContext(w: World, side: Side): string {
  const o = w.fighters[1 - side]!;
  if (o.mode === 'attack') {
    const m = o.def.moves[o.move!];
    if (m?.block === 'rush') return 'opp_rush';
    if (m?.block === 'projectile') return 'opp_projectile';
    return o.y > 0 ? 'opp_air_attack' : 'opp_attack';
  }
  if (o.mode === 'air' || o.mode === 'prejump') return 'opp_air';
  if (o.mode === 'dash_f' || o.mode === 'walk_f') return 'opp_approach';
  if (o.mode === 'throw') return 'opp_throw';
  return 'opp_' + o.mode;
}

export function instrument(defs: [Entrant, Entrant], inputs: [number, number][], rules: string, startX: number, keys: [string, string], exp?: SimExperiment): MatchStats['sides'] & { quiet: MatchStats['quiet'] } {
  const w = createWorld(defs[0].pack.fighter, defs[1].pack.fighter, { startX, rules: rulesOf(rules), bestOf: BEST_OF, ...(exp ? { exp } : {}) });
  const s: [SideStats, SideStats] = [newSide(keys[0]), newSide(keys[1])];
  // 进行中的无敌招式：结束时结算结果；结算后 90 帧内统计被反打伤害
  const live: ({ hit: boolean; block: boolean; move: string; ctx: string } | null)[] = [null, null];
  const punishUntil = [-1, -1];
  const punishFlag = [false, false];
  const prevMode: string[] = ['stand', 'stand'];
  const prevMove: (string | null)[] = [null, null];
  const prevMf = [0, 0];
  const quiet = { segments: 0, frames: 0, far: 0 };
  let quietRun = 0, quietFar = 0;
  for (const [a, b] of inputs) {
    const inp = [unpackInput(a), unpackInput(b)] as const;
    step(w, inp);
    let contact = false;
    for (const e of w.events) {
      if (e.type === 'hit') {
        contact = true;
        const atk = e.attacker, def = (1 - atk) as Side;
        s[atk].dmg += e.damage; s[def].dmgTaken += e.damage;
        if (e.counter) s[atk].counterDmg += e.damage;
        const m = e.slot === 'throw' ? undefined : w.fighters[atk].def.moves[e.slot];
        const inv = !!m?.invuln && e.slot !== 'super';
        if (inv) s[atk].invDmg += e.damage;
        if (m?.invuln && e.slot === 'super') s[atk].superInvDmg += e.damage;
        if (e.detail?.projectile || m?.block === 'projectile') s[atk].projDmg += e.damage;
        if (e.slot === 'throw' || m?.block === 'command_grab') s[atk].throwDmg += e.damage;
        if (e.combo === 1) { s[atk].openers++; if (inv) s[atk].invOpeners++; }
        if (e.combo === 1 && s[atk].comboCur > 0) {
          s[atk].combos.push(s[atk].comboCur); s[atk].comboCur = 0;
          s[atk].comboHits.push(s[atk].comboHitCur); s[atk].comboHitCur = 0;
        }
        s[atk].comboCur += e.damage;
        s[atk].comboHitCur++;
        if (live[atk] && live[atk]!.move === e.slot) live[atk]!.hit = true;
        if (w.frame <= punishUntil[def]) { s[def].inv.punishDmg += e.damage; punishFlag[def] = true; }
      } else if (e.type === 'block') {
        contact = true;
        if (live[e.attacker] && live[e.attacker]!.move === e.slot) live[e.attacker]!.block = true;
      } else if (e.type === 'round_end') {
        for (const side of [0, 1] as const) {
          s[side].rounds++;
          if (e.reason === 'time') s[side].timeouts++;
          if (s[side].comboCur > 0) {
            s[side].combos.push(s[side].comboCur); s[side].comboCur = 0;
            s[side].comboHits.push(s[side].comboHitCur); s[side].comboHitCur = 0;
          }
        }
      }
    }
    if (w.phase === 'fight') {
      const d = Math.abs(w.fighters[1].x - w.fighters[0].x);
      for (const side of [0, 1] as const) {
        const f = w.fighters[side];
        s[side].frames++; s[side].distSum += d;
        const rel = relDir(inp[side].dir, f.facing);
        if (f.mode === 'blockstun') s[side].guard++;
        else if (f.mode === 'walk_b' || f.mode === 'dash_b' || ((rel === 4 || rel === 1) && (f.mode === 'stand' || f.mode === 'crouch'))) s[side].back++;
        else if (f.mode === 'walk_f' || f.mode === 'dash_f') s[side].fwd++;
      }
      quietRun = contact ? 0 : quietRun + 1;
      if (!contact && d > 2000) quietFar++;
      if (contact || quietRun === 0) quietFar = 0;
      if (quietRun === 300) { quiet.segments++; quiet.frames += 300; }
      else if (quietRun > 300) quiet.frames++;
      if (quietRun >= 300 && d > 2000) quiet.far++;
    } else { quietRun = 0; }
    for (const side of [0, 1] as const) {
      const f = w.fighters[side];
      const started = f.mode === 'attack' && f.move && (prevMode[side] !== 'attack' || prevMove[side] !== f.move || f.mf < prevMf[side]);
      if (started) {
        s[side].attackStarts++;
        const m = f.def.moves[f.move!];
        if (m?.invuln && f.move !== 'super') {
          s[side].inv.uses++;
          const ctx = oppContext(w, side);
          bump(s[side].inv.context, ctx);
          bump(s[side].inv.from, prevMode[side]!);
          live[side] = { hit: false, block: false, move: f.move!, ctx };
        }
      }
      const ended = live[side] && (f.mode !== 'attack' || f.move !== live[side]!.move || started && prevMode[side] === 'attack' && prevMove[side] === live[side]!.move && f.mf < prevMf[side]);
      if (ended && !started) {
        const l = live[side]!;
        if (l.hit) { s[side].inv.hit++; bump(s[side].inv.ctxHit, l.ctx); }
        else if (l.block) s[side].inv.block++;
        else s[side].inv.whiff++;
        if (!l.hit) { punishUntil[side] = w.frame + 90; punishFlag[side] = false; }
        live[side] = null;
      }
      if (punishUntil[side] === w.frame && punishFlag[side]) s[side].inv.punished++;
      prevMode[side] = f.mode; prevMove[side] = f.move ?? null; prevMf[side] = f.mf;
    }
  }
  for (const side of [0, 1] as const) if (s[side].comboCur > 0) {
    s[side].combos.push(s[side].comboCur); s[side].comboCur = 0;
    s[side].comboHits.push(s[side].comboHitCur); s[side].comboHitCur = 0;
  }
  return Object.assign(s, { quiet });
}
