/**
 * rules-0.9 候选的隔离对照：天梯当前前 10 名两两对打，每组只改一个变量。
 * 见 docs/specs/2026-12-12-s6-rules09-bal6-design.md §2.1 与 docs/balance/2026-12-12-ladder-invuln-turtle-baseline.md。
 *
 * 用法（仓库根目录，各组可以并行开多个进程）：
 *   pnpm exec tsx docs/balance/rules09-trial.ts run <组>      # 组：A B E1 V5 BEV
 *   pnpm exec tsx docs/balance/rules09-trial.ts report        # 汇总已跑完的组
 *
 * 赛程：45 对 × 双方换边 × 起始站位 1500 / 2000 × 2 个种子 = 每组 360 场 BO3，参数与天梯相同（rules-0.8、反应延迟 10）。
 * 名单固定在 eval/ladder/state.json 当前的前 10 名；缓存写到 eval/ladder/.trial-cache-<组>.json（不进 git）。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BAL_5, minFrames, padMove, type CompiledFighter, type CompiledMove, type Slot } from '../../packages/spec/src/index.ts';
import { runBrainMatch, type Entrant } from '../../packages/harness/src/index.ts';
import type { RulesId, SimExperiment } from '../../packages/sim/src/index.ts';
import type { LadderState } from '../../packages/eval/src/ladder.ts';
import { BEST_OF, instrument, loadEntrant, ROOT, type SideStats } from './match-instrument.ts';

const STATE = join(ROOT, 'eval/ladder/state.json');
const RULES = 'rules-0.8';
const SEEDS = [20261212, 20261213];
const STARTS = [1500, 2000];
const TOP = 10;

/** V5：必杀技无敌帧 ≤ min(前摇 − minus, max)，超杀不变 */
function capInvuln(def: CompiledFighter, minus: number, max: number): CompiledFighter {
  const moves = { ...def.moves };
  let changed = false;
  for (const [slot, m] of Object.entries(def.moves) as [Slot, CompiledMove | undefined][]) {
    if (!m?.invuln || slot === 'super') continue;
    const frames = Math.max(0, Math.min(m.invuln.frames, m.startup - minus, max));
    if (frames !== m.invuln.frames) { moves[slot] = { ...m, invuln: { ...m.invuln, frames } }; changed = true; }
  }
  return changed ? { ...def, moves } : def;
}

/** R：带全身无敌的必杀技收招 ≥ max(floor, bal-5 最小收招 + plus)，补的帧沿用 padMove */
function padInvulnRecovery(def: CompiledFighter, floor: number, plus: number): CompiledFighter {
  const moves = { ...def.moves };
  let changed = false;
  for (const [slot, m] of Object.entries(def.moves) as [Slot, CompiledMove | undefined][]) {
    if (!m?.invuln || m.invuln.kind !== 'all' || slot === 'super') continue;
    const need = Math.max(floor, minFrames(slot, m, m.lEff, BAL_5).recovery + plus);
    const p = padMove(m, { startup: m.startup, recovery: need });
    if (p !== m) { moves[slot] = p; changed = true; }
  }
  return changed ? { ...def, moves } : def;
}

/** V4：带无敌的对空技伤害压到 cap */
function capAntiAirDamage(def: CompiledFighter, cap: number): CompiledFighter {
  const moves = { ...def.moves };
  let changed = false;
  for (const [slot, m] of Object.entries(def.moves) as [Slot, CompiledMove | undefined][]) {
    if (!m?.invuln || m.block !== 'anti_air' || m.damage <= cap) continue;
    moves[slot] = { ...m, damage: cap };
    changed = true;
  }
  return changed ? { ...def, moves } : def;
}

type Xf = (d: CompiledFighter) => CompiledFighter;
const V5S: Xf = d => capInvuln(d, 4, 12);
const V5L: Xf = d => capInvuln(d, 2, 14);
const R36: Xf = d => padInvulnRecovery(d, 36, 0);
const R8: Xf = d => padInvulnRecovery(d, 0, 8);
const V4: Xf = d => capAntiAirDamage(d, 150);
const B = { counterPct: 110, superCounterPct: 100 };
const E1 = { invulnNoCounter: true };
const C1 = { comboStun: { from: 4, per: 4, floor: 1 } };
const C2 = { sameMovePush: { from: 3, extra: 150 } };
const C3 = { comboPush: { from: 4, per: 150 } };

const GROUPS: Record<string, { exp?: SimExperiment; xf?: Xf[]; rules?: RulesId; label: string }> = {
  A: { label: '对照：rules-0.8 原样' },
  B: { exp: B, label: '打康 120% → 110%，超杀打康 100%' },
  E1: { exp: E1, label: '无敌技命中不算打康' },
  V5: { xf: [V5S], label: '必杀技无敌帧数 ≤ min(前摇 − 4, 12)' },
  BEV: { exp: { ...B, ...E1 }, xf: [V5S], label: 'B + E1 + V5' },
  C1: { exp: C1, label: '连段第 4 段起每段硬直 −4，最低 1' },
  C2: { exp: C2, label: '同招第 3 次命中起推距 +150' },
  F1: { exp: { chip: { specialPct: 20, normalPct: 5, noKill: true } }, label: '磨血 必杀 20% / 普通 5%，不致死' },
  F2a: { exp: { pushblock: { cost: 400, distance: 1000 } }, label: '推防消耗 400' },
  F2b: { exp: { pushblock: { cost: 250, distance: 700 } }, label: '推防距离 700' },
  F3: { exp: { blockThrowProt: 3 }, label: '防御后防投保护 3 帧' },
  R: { xf: [R36], label: '全身无敌必杀收招 ≥ 36' },
  R8: { xf: [R8], label: '全身无敌必杀收招 ≥ 最小收招 + 8' },
  VRE: { exp: E1, xf: [V5L, R36], label: 'V5 放宽 + R + E1' },
  D: { exp: { ...E1, ...C1, ...C2 }, xf: [V5L, R36], label: 'VRE + C1 + C2（门槛一的组合候选）' },
  S8E: { exp: E1, xf: [V5S, R8], label: 'V5 严格 + R8 + E1' },
  S8EC: { exp: { ...E1, ...C1, ...C2, ...C3 }, xf: [V5S, R8], label: 'S8E + C1 + C2 + C3' },
  S8EC4: { exp: { ...E1, ...C1, ...C2, ...C3 }, xf: [V5S, R8, V4], label: 'S8EC + V4（无敌对空伤害 ≤ 150）' },
  'S8EC-p200': { exp: { ...E1, ...C1, ...C2, comboPush: { from: 4, per: 200 } }, xf: [V5S, R8], label: 'S8EC（C3 per=200）' },
  'S8EC-s6': { exp: { ...E1, comboStun: { from: 4, per: 6, floor: 1 }, ...C2, ...C3 }, xf: [V5S, R8], label: 'S8EC（C1 per=6）' },
  F1k: { exp: { chip: { specialPct: 20, normalPct: 5, noKill: false } }, label: '磨血 必杀 20% / 普通 5%，可以致死' },
  R09: { rules: 'rules-0.9', label: 'rules-0.9 正式规则 + 旧角色补正' },
};

interface Game { a: string; b: string; startX: number; seed: number; winner: 0 | 1 | null; wins: [number, number]; frames: number; sides: [SideStats, SideStats]; quiet: { segments: number; frames: number; far: number } }
const cachePath = (g: string) => join(ROOT, `eval/ladder/.trial-cache-${g}.json`);

function roster() {
  const state = JSON.parse(readFileSync(STATE, 'utf8')) as LadderState;
  return state.entries.filter(e => e.available).sort((x, y) => x.rank - y.rank).slice(0, TOP);
}

async function run(group: string, limit = Infinity) {
  const cfg = GROUPS[group];
  if (!cfg) throw new Error(`未知的组 ${group}，可选：${Object.keys(GROUPS).join(' ')}`);
  const top = roster();
  const entrants = new Map<string, Entrant>();
  for (const e of top) {
    const ent = loadEntrant({ key: e.key, resource: e.resource });
    const fighter = (cfg.xf ?? []).reduce((d, f) => f(d), ent.pack.fighter);
    entrants.set(e.key, fighter === ent.pack.fighter ? ent : { ...ent, pack: { ...ent.pack, fighter } });
  }
  const path = cachePath(group);
  const cache: Record<string, Game> = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  const t0 = Date.now();
  let n = 0;
  outer: for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) for (const flip of [false, true]) for (const startX of STARTS) for (const seed of SEEDS) {
    if (n >= limit) break outer;
    const [a, b] = flip ? [top[j]!.key, top[i]!.key] : [top[i]!.key, top[j]!.key];
    const id = `${a}|${b}|${startX}|${seed}`;
    if (cache[id]) continue;
    const e1 = entrants.get(a)!, e2 = entrants.get(b)!;
    const rules = cfg.rules ?? RULES;
    const rec = await runBrainMatch({ p1: e1, p2: e2, seed, rules, delay: 10, startX, maxFrames: 25000, bestOf: BEST_OF, ...(cfg.exp ? { exp: cfg.exp } : {}) });
    if (!rec.replay) { console.warn(`${id} 未正常开局：${rec.result.reason}`); continue; }
    const r = instrument([e1, e2], rec.replay.inputs, rules, startX, [a, b], cfg.exp);
    cache[id] = { a, b, startX, seed, winner: rec.result.winner, wins: rec.result.wins, frames: rec.result.frames, sides: [r[0], r[1]], quiet: r.quiet };
    if (++n % 30 === 0) { writeFileSync(path, JSON.stringify(cache)); console.log(`[${group}] ${n} 场，${((Date.now() - t0) / 1000).toFixed(0)} 秒`); }
  }
  writeFileSync(path, JSON.stringify(cache));
  console.log(`[${group}] 完成，新跑 ${n} 场，共 ${Object.keys(cache).length} 场，用时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
}

const pct = (a: number, b: number) => (b ? (100 * a / b).toFixed(1) + '%' : '—');

function report() {
  const top = roster();
  const name = new Map(top.map(e => [e.key, `${e.rank} ${e.name}`]));
  const groups = Object.keys(GROUPS).filter(g => existsSync(cachePath(g)));
  const rows: string[] = [];
  const scoreBy: Record<string, Record<string, number>> = {};
  rows.push('组 | 场 | 无敌技伤害占比 | 超杀无敌占比 | 打康伤害占比 | 对手出招时升龙：使用 / 命中率 | 升龙落空或被防 | 判时回合 | 平均回合秒数 | ≥5 秒僵持占比 | 每回合伤害 | 单套伤害 p95 | 单套最高伤害 | 逐日隼单套最高伤害');
  for (const g of groups) {
    const games = Object.values(JSON.parse(readFileSync(cachePath(g), 'utf8')) as Record<string, Game>);
    let dmg = 0, inv = 0, sup = 0, cnt = 0, reactUse = 0, reactHit = 0, miss = 0, uses = 0, to = 0, rounds = 0, frames = 0, quiet = 0, fight = 0;
    const score: Record<string, number> = {}, played: Record<string, number> = {};
    const allCombos: number[] = [];
    let astraMax = 0;
    for (const x of games) {
      for (const [k, s] of [[x.a, x.sides[0]], [x.b, x.sides[1]]] as const) {
        dmg += s.dmg; inv += s.invDmg; sup += s.superInvDmg; cnt += s.counterDmg;
        for (const c of ['opp_attack', 'opp_rush']) { reactUse += s.inv.context[c] ?? 0; reactHit += s.inv.ctxHit?.[c] ?? 0; }
        uses += s.inv.uses; miss += s.inv.block + s.inv.whiff;
        played[k] = (played[k] ?? 0) + 1;
        const combos = s.combos ?? [];
        for (const cv of combos) {
          allCombos.push(cv);
          if (name.get(k)?.includes('逐日隼') && cv > astraMax) astraMax = cv;
        }
      }
      to += x.sides[0].timeouts; rounds += x.sides[0].rounds; frames += x.sides[0].frames; quiet += x.quiet.frames; fight += x.sides[0].frames;
      score[x.a] = (score[x.a] ?? 0) + (x.winner === 0 ? 1 : x.winner === null ? 0.5 : 0);
      score[x.b] = (score[x.b] ?? 0) + (x.winner === 1 ? 1 : x.winner === null ? 0.5 : 0);
    }
    for (const k of Object.keys(played)) (scoreBy[k] ??= {})[g] = score[k]! / played[k]!;
    allCombos.sort((a, b) => a - b);
    const p95 = allCombos.length ? String(allCombos[Math.floor(0.95 * (allCombos.length - 1))]) : '—';
    const maxCombo = allCombos.length ? String(allCombos[allCombos.length - 1]) : '—';
    const astraStr = allCombos.length ? String(astraMax) : '—';
    rows.push(`${g}（${GROUPS[g]!.label}） | ${games.length} | ${pct(inv, dmg)} | ${pct(sup, dmg)} | ${pct(cnt, dmg)} | ${reactUse} / ${pct(reactHit, reactUse)} | ${miss}/${uses} | ${pct(to, rounds)} | ${(frames / rounds / 60).toFixed(1)} | ${pct(quiet, fight)} | ${(dmg / rounds).toFixed(0)} | ${p95} | ${maxCombo} | ${astraStr}`);
  }
  console.log(rows.join('\n'));
  console.log('\n各角色 BO3 得分率（胜 1、平 0.5）：');
  console.log(['角色', ...groups].join(' | '));
  for (const e of top) console.log([name.get(e.key), ...groups.map(g => scoreBy[e.key]?.[g] === undefined ? '—' : pct(scoreBy[e.key]![g]!, 1))].join(' | '));
}

const args = process.argv.slice(2);
const [cmd, group] = args;
const li = args.indexOf('--limit');
const limit = li !== -1 && args[li + 1] ? Number(args[li + 1]) : Infinity;
if (cmd === 'run') await run(group ?? '', limit);
else if (cmd === 'report') report();
else console.log(`用法：run <${Object.keys(GROUPS).join('|')}> [--limit N] | report`);
