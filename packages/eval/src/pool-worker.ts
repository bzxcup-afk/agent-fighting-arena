import { parentPort } from 'node:worker_threads';
import { join } from 'node:path';
import { ROSTER_BALANCE } from '@arena/agent-kit';
import { loadPack, resolveBrain, runBrainMatch, type Entrant } from '@arena/harness';
import { correctionOf } from '@arena/sim';
import { balanceById, fighterCost } from '@arena/spec';
import { LADDER_MATCH_PARAMS } from './ladder';
import { ladderAssetDir } from './ladder-roster';
import { BEST_OF, instrument, newSide, type SideStats } from './match-instrument';

export const BUILTIN_BENCHMARKS = ['spar-pressure', 'spar-zoner', 'spar-counter', 'paper-crane', 'brass-ram'] as const;
export const PROFILE_SEED = 20261213;
export const PROFILE_STARTS = [1500, 2000] as const;
export const mixSeed = (seed: number, i: number): number => (seed ^ Math.imul((i + 1) >>> 0, 0x9e3779b1)) >>> 0;

export interface CandidateSpec {
  key: string;
  name: string;
  rank: number;
  model: string | null;
  season: number | null;
  campaign: string;
  v: number;
  entryId: string;
  base: string;
  balance: string;
  brain: string;
  packHash: string;
}

export interface ProfiledCandidate extends CandidateSpec {
  dir: string;
  body: { height: number; arm: number; leg: number };
  cost: { total: number; budget: number };
  correction: { k: number; unpaid: number; changes: string[] };
  games: number;
  wins: number;
  losses: number;
  draws: number;
  rate: number;
  avgDist: number;
  fwdPct: number;
  backPct: number;
  guardPct: number;
  projDmgPct: number;
  throwDmgPct: number;
  invDmgPct: number;
  avgComboHits: number;
  maxComboDmg: number;
  invReactUses: number;
  invReactHit: number;
  oppActionInvHitRate: number;
  rounds: number;
  timeouts: number;
  timeoutRate: number;
  quietFrames: number;
  fightFrames: number;
  quietPct: number;
  aiIssues: number;
}

export type PoolWorkerTask =
  | { type: 'profile'; candidate: CandidateSpec; publicDir: string }
  | { type: 'checkMatch'; index: number; aKey: string; aDir: string; aBal: string; bKey: string; bDir: string; bBal: string; startX: number; seed: number };

const benchCache = new Map<string, Entrant>();
function getBenchmark(publicDir: string, id: string): Entrant {
  const key = `${publicDir}:${id}`;
  let ent = benchCache.get(key);
  if (!ent) {
    const pack = loadPack(join(publicDir, 'fighters', id), { published: true, legacy: true, balance: ROSTER_BALANCE });
    ent = { pack: { ...pack, id, fighter: { ...pack.fighter, id } } };
    benchCache.set(key, ent);
  }
  return ent;
}

function addStats(acc: SideStats, s: SideStats) {
  acc.frames += s.frames;
  acc.rounds += s.rounds;
  acc.timeouts += s.timeouts;
  acc.dmg += s.dmg;
  acc.dmgTaken += s.dmgTaken;
  acc.invDmg += s.invDmg;
  acc.superInvDmg += s.superInvDmg;
  acc.projDmg += s.projDmg;
  acc.throwDmg += s.throwDmg;
  acc.counterDmg += s.counterDmg;
  acc.openers += s.openers;
  acc.invOpeners += s.invOpeners;
  acc.attackStarts += s.attackStarts;
  acc.back += s.back;
  acc.guard += s.guard;
  acc.fwd += s.fwd;
  acc.distSum += s.distSum;
  acc.combos.push(...s.combos);
  acc.comboHits.push(...s.comboHits);
  for (const [k, v] of Object.entries(s.inv.context)) acc.inv.context[k] = (acc.inv.context[k] ?? 0) + v;
  for (const [k, v] of Object.entries(s.inv.ctxHit)) acc.inv.ctxHit[k] = (acc.inv.ctxHit[k] ?? 0) + v;
}

async function profileOne(c: CandidateSpec, publicDir: string): Promise<ProfiledCandidate> {
  const dir = ladderAssetDir(publicDir, c.base);
  const pack = loadPack(dir, { published: true, legacy: true, balance: c.balance });
  const brain = resolveBrain(pack, c.brain);
  const me: Entrant = { pack: { ...pack, id: c.key, fighter: { ...pack.fighter, id: c.key } }, brain };
  const bal = balanceById(c.balance);
  const costTotal = fighterCost(pack.fighter, bal);
  const corr = correctionOf(pack.fighter, 'rules-0.9');
  const body = {
    height: (pack.fighter.body?.height ?? 1000) / 1000,
    arm: (pack.fighter.body?.arm ?? 1000) / 1000,
    leg: (pack.fighter.body?.leg ?? 1000) / 1000,
  };

  const total = newSide(c.key);
  let wins = 0, losses = 0, draws = 0, score = 0, quietFrames = 0, aiIssues = 0, matchIndex = 0;

  for (const oppId of BUILTIN_BENCHMARKS) {
    const opp = getBenchmark(publicDir, oppId);
    for (const side of [0, 1] as const) {
      for (const startX of PROFILE_STARTS) {
        const seed = mixSeed(PROFILE_SEED, matchIndex++);
        const p1 = side === 0 ? me : opp;
        const p2 = side === 0 ? opp : me;
        const rec = await runBrainMatch({ p1, p2, seed, startX, rules: 'rules-0.9', delay: LADDER_MATCH_PARAMS.delay, maxFrames: 25000, bestOf: BEST_OF });
        const st = rec.stats[side];
        if (rec.result.initErrors[side] || rec.result.reason !== 'match' || !rec.replay) aiIssues++;
        aiIssues += st.timeouts + st.errors + st.invalid;

        const w = rec.result.winner;
        if (w === null) { draws++; score += 0.5; }
        else if (w === side) { wins++; score += 1; }
        else { losses++; }

        if (rec.replay) {
          const ins = instrument([p1, p2], rec.replay.inputs, 'rules-0.9', startX, [p1.pack.id, p2.pack.id]);
          addStats(total, ins[side]);
          quietFrames += ins.quiet.frames;
        }
      }
    }
  }

  const games = wins + losses + draws;
  const reactUse = (total.inv.context.opp_attack ?? 0) + (total.inv.context.opp_rush ?? 0);
  const reactHit = (total.inv.ctxHit.opp_attack ?? 0) + (total.inv.ctxHit.opp_rush ?? 0);
  const hitSum = total.comboHits.reduce((a, b) => a + b, 0);

  return {
    ...c,
    dir,
    packHash: pack.packHash,
    body,
    cost: { total: costTotal, budget: bal.limits.budget },
    correction: {
      k: corr ? corr.damagePermille / 1000 : 1,
      unpaid: corr?.unpaid ?? 0,
      changes: corr?.changes ?? [],
    },
    games,
    wins,
    losses,
    draws,
    rate: games ? score / games : 0,
    avgDist: total.frames ? total.distSum / total.frames : 0,
    fwdPct: total.frames ? total.fwd / total.frames : 0,
    backPct: total.frames ? total.back / total.frames : 0,
    guardPct: total.frames ? total.guard / total.frames : 0,
    projDmgPct: total.dmg ? total.projDmg / total.dmg : 0,
    throwDmgPct: total.dmg ? total.throwDmg / total.dmg : 0,
    invDmgPct: total.dmg ? total.invDmg / total.dmg : 0,
    avgComboHits: total.comboHits.length ? hitSum / total.comboHits.length : 0,
    maxComboDmg: total.combos.length ? Math.max(...total.combos) : 0,
    invReactUses: reactUse,
    invReactHit: reactHit,
    oppActionInvHitRate: reactUse ? reactHit / reactUse : 0,
    rounds: total.rounds,
    timeouts: total.timeouts,
    timeoutRate: total.rounds ? total.timeouts / total.rounds : 0,
    quietFrames,
    fightFrames: total.frames,
    quietPct: total.frames ? quietFrames / total.frames : 0,
    aiIssues,
  };
}

async function runCheckMatch(t: Extract<PoolWorkerTask, { type: 'checkMatch' }>) {
  const pa = loadPack(t.aDir, { balance: t.aBal });
  const pb = loadPack(t.bDir, { balance: t.bBal });
  const ea: Entrant = { pack: { ...pa, id: t.aKey, fighter: { ...pa.fighter, id: t.aKey } } };
  const eb: Entrant = { pack: { ...pb, id: t.bKey, fighter: { ...pb.fighter, id: t.bKey } } };
  const rec = await runBrainMatch({ p1: ea, p2: eb, seed: t.seed, startX: t.startX, rules: 'rules-0.9', delay: LADDER_MATCH_PARAMS.delay, maxFrames: 25000, bestOf: BEST_OF });
  const aiIssues = (rec.result.initErrors[0] ? 1 : 0) + (rec.result.initErrors[1] ? 1 : 0)
    + rec.stats[0].timeouts + rec.stats[0].errors + rec.stats[0].invalid
    + rec.stats[1].timeouts + rec.stats[1].errors + rec.stats[1].invalid;
  return {
    index: t.index,
    aKey: t.aKey,
    bKey: t.bKey,
    winner: rec.result.winner,
    wins: rec.result.wins,
    reason: rec.result.reason,
    aiIssues,
  };
}

if (parentPort) {
  parentPort.on('message', async (task: PoolWorkerTask) => {
    try {
      const result = task.type === 'profile'
        ? await profileOne(task.candidate, task.publicDir)
        : await runCheckMatch(task);
      parentPort!.postMessage({ ok: true, result });
    } catch (e) {
      parentPort!.postMessage({ ok: false, error: (e as Error).message });
    }
  });
}
