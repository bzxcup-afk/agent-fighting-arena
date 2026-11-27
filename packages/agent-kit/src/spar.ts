import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPack, runBrainMatch, type SlotStats } from '@arena/harness';
import { isFresh } from './check';
import { KitError } from './errors';
import { rosterDir } from './roster';
import type { Workspace } from './workspace';

export interface SparMatch { file: string; side: 0 | 1; startX: number; seed: number; result: 'win' | 'loss' | 'draw'; wins: [number, number]; reason: string; rounds: { round: number; winner: 'self' | 'opponent' | null; reason: string; facts: string[] }[] }
export interface SparResult { id: string; opponent: string; record: { win: number; loss: number; draw: number }; matches: SparMatch[]; slots: Record<string, SlotStats>; ai: { timeouts: number; errors: number; invalid: number; firstProblem: string | null }; remainingSpar: number }

export const MAX_SPAR_PER_CALL = 10;
const START_XS = [1500, 2500];

export async function spar(ws: Workspace, id: string, opponent: string, n: number, o: { fightersRoot: string }): Promise<SparResult> {
  if (!Number.isInteger(n) || n < 1 || n > MAX_SPAR_PER_CALL) throw new KitError('bad_input', `n 必须是 1–${MAX_SPAR_PER_CALL} 的整数`);
  const dir = ws.fighterDir(id, { mustExist: true });
  const oppDir = rosterDir(o.fightersRoot, opponent);
  if (!isFresh(dir)) throw new KitError('not_built', `角色 ${id} 没有可用的构建产物（未构建、构建失败或已过期）：先调用 arena_build`);
  const first = ws.state().used.spar;
  const self = loadPack(dir);
  const opp = loadPack(oppDir);
  ws.charge('spar', n); // 先装载再扣费：装载失败（对手未构建、manifest 损坏）不消耗限额
  mkdirSync(join(ws.root, 'runs'), { recursive: true });

  const matches: SparMatch[] = [];
  const slots: Record<string, SlotStats> = {};
  const ai = { timeouts: 0, errors: 0, invalid: 0, firstProblem: null as string | null };
  for (let k = 0; k < n; k++) {
    const index = first + k;
    const side = (index % 2) as 0 | 1;
    const startX = START_XS[Math.floor(index / 2) % 2]!;
    const seed = 1000 + index;
    const rec = await runBrainMatch({ p1: { pack: side === 0 ? self : opp }, p2: { pack: side === 0 ? opp : self }, seed, startX });
    const file = join(ws.root, 'runs', `spar-${String(index + 1).padStart(3, '0')}-${opponent}.json`);
    writeFileSync(file, JSON.stringify(rec));
    const w = rec.result.winner;
    const st = rec.stats[side];
    ai.timeouts += st.timeouts; ai.errors += st.errors; ai.invalid += st.invalid;
    ai.firstProblem ??= rec.result.initErrors[side] ? `init 失败：${rec.result.initErrors[side]}` : st.firstProblem ?? null;
    for (const t of rec.telemetry) {
      for (const [slot, s] of Object.entries(t.sides[side].slots)) {
        const a = (slots[slot] ??= { uses: 0, hit: 0, block: 0, whiff: 0, damage: 0 });
        a.uses += s!.uses; a.hit += s!.hit; a.block += s!.block; a.whiff += s!.whiff; a.damage += s!.damage;
      }
    }
    matches.push({
      file, side, startX, seed,
      result: w === null ? 'draw' : w === side ? 'win' : 'loss',
      wins: [rec.result.wins[side], rec.result.wins[1 - side]!] as [number, number],
      reason: rec.result.reason,
      rounds: rec.telemetry.map(t => ({ round: t.round, winner: t.winner === null ? null : t.winner === side ? 'self' : 'opponent', reason: t.reason, facts: t.facts })),
    });
  }
  const record = { win: matches.filter(m => m.result === 'win').length, loss: matches.filter(m => m.result === 'loss').length, draw: matches.filter(m => m.result === 'draw').length };
  return { id, opponent, record, matches, slots, ai, remainingSpar: ws.status().remaining.spar };
}
