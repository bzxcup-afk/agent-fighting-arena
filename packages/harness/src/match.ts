import { BrainPlayer, brainInputs, REACTION_DELAY, type BrainStats, type Budget } from '@arena/ai-runtime';
import { DEFAULT_RULES, RULES, runMatch, type Replay, type RulesId, type Side, type SimExperiment } from '@arena/sim';
import { BALANCE_VERSION } from '@arena/spec';
import type { BrainRef, FighterPack } from './pack';
import { TelemetryTracker, type RoundTelemetry } from './telemetry';

export interface Entrant { pack: FighterPack; brain?: BrainRef }
export interface MatchSpec { p1: Entrant; p2: Entrant; seed: number; startX?: number; delay?: number; budget?: Partial<Budget>; maxFrames?: number; rules?: RulesId; bestOf?: 3; /** 记进对局记录的平衡版本（缺省为当前生效版本） */ balance?: string; /** 规则候选的对照开关，只给隔离试验用 */ exp?: SimExperiment }
/** balance：这一方的角色是按哪个平衡版本做的（rules-0.7 下决定是否补飞行道具帧）；null = 来源不明，按 bal-4 之前的角色处理。旧记录没有这一项 */
export interface SideMeta { id: string; packHash: string; brain: string; brainHash: string; strategy: Record<string, number>; balance?: string | null }

/**
 * 重放时这一方该按哪个平衡版本加载：优先记录里这一方的 balance（null = 来源不明 → undefined），
 * 旧记录退回循环赛任务里的作品版本、任务版本、对局版本。
 */
export function sideBalance(raw: { job?: { balance?: string; p1?: { balance?: string }; p2?: { balance?: string } } }, rec: Pick<MatchRecord, 'balance' | 'p1' | 'p2'>, i: 0 | 1): string | undefined {
  const side = i === 0 ? rec.p1 : rec.p2;
  if (side.balance !== undefined) return side.balance ?? undefined;
  return (i === 0 ? raw.job?.p1 : raw.job?.p2)?.balance ?? raw.job?.balance ?? rec.balance;
}
export type MatchReason = 'match' | 'forfeit' | 'frame_limit';
export interface MatchRecord {
  version: 1;
  rules: string;
  balance: string;
  seed: number;
  delay: number;
  startX: number;
  p1: SideMeta;
  p2: SideMeta;
  result: { winner: Side | null; reason: MatchReason; wins: [number, number]; draws: number; frames: number; initErrors: [string | null, string | null] };
  stats: [BrainStats, BrainStats];
  telemetry: RoundTelemetry[];
  replay: Replay | null;
}

const meta = (e: Entrant): SideMeta => {
  const b = e.brain ?? e.pack.brain;
  return { id: e.pack.id, packHash: e.pack.packHash, brain: b.name, brainHash: b.hash, strategy: b.strategy, balance: e.pack.fighter.balance ?? null };
};

export async function runBrainMatch(spec: MatchSpec): Promise<MatchRecord> {
  const rules = spec.rules ?? DEFAULT_RULES;
  const delay = spec.delay ?? REACTION_DELAY;
  const startX = spec.startX ?? RULES.startX;
  const entrants = [spec.p1, spec.p2] as const;
  const players = await Promise.all(entrants.map((e, side) =>
    BrainPlayer.create((e.brain ?? e.pack.brain).source, { side: side as Side, seed: spec.seed, budget: spec.budget })));
  try {
    const initErrors = players.map((p, i) => {
      const self = entrants[i]!.pack.fighter;
      const opp = entrants[1 - i]!.pack.fighter;
      const r = p.init(self, opp, delay, (entrants[i]!.brain ?? entrants[i]!.pack.brain).strategy, rules);
      return r.ok ? null : r.error;
    }) as [string | null, string | null];

    const base = { version: 1 as const, rules, balance: spec.balance ?? BALANCE_VERSION, seed: spec.seed, delay, startX, p1: meta(spec.p1), p2: meta(spec.p2) };
    if (initErrors[0] || initErrors[1]) {
      const winner: Side | null = initErrors[0] && initErrors[1] ? null : initErrors[0] ? 1 : 0;
      return {
        ...base,
        result: { winner, reason: 'forfeit', wins: [0, 0], draws: 0, frames: 0, initErrors },
        stats: [players[0]!.stats, players[1]!.stats], telemetry: [], replay: null,
      };
    }

    const { source } = brainInputs([players[0]!, players[1]!], delay);
    const tracker = new TelemetryTracker();
    // 输入源在每次 step 之前调用，此时 w.events 是上一次 step 的事件
    const { world, replay } = runMatch(spec.p1.pack.fighter, spec.p2.pack.fighter, w => { tracker.observe(w); return source(w); }, { startX, maxFrames: spec.maxFrames, rules, bestOf: spec.bestOf, exp: spec.exp });
    tracker.observe(world); // 最后一次 step 的事件
    const done = world.phase === 'matchEnd';
    const winner: Side | null = done
      ? world.result?.winner ?? null
      : world.wins[0] === world.wins[1] ? null : world.wins[0] > world.wins[1] ? 0 : 1;
    return {
      ...base,
      result: { winner, reason: done ? 'match' : 'frame_limit', wins: [world.wins[0], world.wins[1]], draws: world.draws, frames: world.frame, initErrors },
      stats: [{ ...players[0]!.stats }, { ...players[1]!.stats }],
      telemetry: tracker.rounds,
      replay,
    };
  } finally {
    for (const p of players) p.dispose();
  }
}
