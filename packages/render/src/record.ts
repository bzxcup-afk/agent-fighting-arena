import type { BrainStats } from '@arena/ai-runtime';
import type { MatchRecord, SideMeta } from '@arena/harness';
import { BALANCE_VERSION } from '@arena/spec';
import { RULES_VERSION, type Side } from '@arena/sim';
import type { LocalMatch } from './match';

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** 生成与 harness 相同格式的对局记录；键盘一方没有 AI 统计，记为全 0 */
export function buildRecord(
  m: LocalMatch,
  o: { seed: number; delay: number; sides: [SideMeta, SideMeta]; stats: [BrainStats | null, BrainStats | null] },
): MatchRecord {
  const w = m.w;
  const frames = m.inputs.length;
  const human = (): BrainStats => ({ frames, timeouts: 0, errors: 0, invalid: 0, firstProblem: null });
  const winner: Side | null = m.over
    ? w.result?.winner ?? null
    : w.wins[0] === w.wins[1] ? null : w.wins[0] > w.wins[1] ? 0 : 1;
  return {
    version: 1, rules: RULES_VERSION, balance: BALANCE_VERSION, seed: o.seed, delay: o.delay, startX: w.startX,
    p1: o.sides[0], p2: o.sides[1],
    result: { winner, reason: m.over ? 'match' : 'frame_limit', wins: [w.wins[0], w.wins[1]], draws: w.draws, frames: w.frame, initErrors: [null, null] },
    stats: [o.stats[0] ? { ...o.stats[0] } : human(), o.stats[1] ? { ...o.stats[1] } : human()],
    telemetry: [],
    replay: m.replay(),
  };
}
