import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPack, runBrainMatch, type Entrant, type SlotStats } from '@arena/harness';
import { startXsOf } from '@arena/sim';
import { FROZEN_BALANCE } from '@arena/spec';
import { isFresh } from './check';
import { KitError } from './errors';
import { isPracticeId, loadPoolBrain, poolEntryDir, verifyPoolEntry } from './practice';
import { ROSTER, ROSTER_BALANCE, rosterDir } from './roster';
import type { Workspace } from './workspace';

export interface SparMatch { file: string; side: 0 | 1; startX: number; seed: number; result: 'win' | 'loss' | 'draw'; wins: [number, number]; reason: string; rounds: { round: number; winner: 'self' | 'opponent' | null; reason: string; facts: string[] }[] }
export interface OpponentTally { win: number; loss: number; draw: number; rounds: { won: number; lost: number } }
export interface SparResult { id: string; opponent: string; record: { win: number; loss: number; draw: number }; matches: SparMatch[]; slots: Record<string, SlotStats>; ai: { timeouts: number; errors: number; invalid: number; firstProblem: string | null }; remainingSpar: number; byOpponent: Record<string, OpponentTally> }

export const MAX_SPAR_PER_CALL = 10;

export const opponentIds = (ws: Workspace): string[] => [...ROSTER.map(r => r.id), ...(ws.pool()?.manifest.entries.map(e => e.id) ?? [])];

/** 陪练 / 示例角色 → 公共目录里的角色；练习条目 → 池里的角色（fighter 池），或"公共角色 + 池里的 brain"（brain 池）。导出仅供测试用 */
export function resolveOpponent(ws: Workspace, opponent: string, fightersRoot: string): Entrant {
  if (ROSTER.some(r => r.id === opponent)) return { pack: loadPack(rosterDir(fightersRoot, opponent), { balance: ROSTER_BALANCE }) };
  const pool = ws.pool();
  const entry = pool?.manifest.entries.find(e => e.id === opponent);
  if (!pool || !entry) throw new KitError('not_found', `没有对手 ${opponent}；可选：${opponentIds(ws).join('、')}`);
  verifyPoolEntry(pool, opponent);
  const dir = poolEntryDir(pool, opponent);
  if (pool.manifest.kind === 'fighter') return { pack: loadPack(dir, { balance: entry.balance ?? pool.manifest.balance ?? FROZEN_BALANCE }) };
  const task = ws.state().task;
  if (task?.kind !== 'ai') throw new KitError('env', '只写 AI 的练习池只能用在 AI 题工作区');
  return { pack: loadPack(join(fightersRoot, task.fighter), { balance: ROSTER_BALANCE }), brain: loadPoolBrain(dir, opponent) };
}

export async function spar(ws: Workspace, id: string, opponent: string, n: number, o: { fightersRoot: string }): Promise<SparResult> {
  if (!Number.isInteger(n) || n < 1 || n > MAX_SPAR_PER_CALL) throw new KitError('bad_input', `n 必须是 1–${MAX_SPAR_PER_CALL} 的整数`);
  const dir = ws.fighterDir(id, { mustExist: true });
  const opp = resolveOpponent(ws, opponent, o.fightersRoot);
  if (!isFresh(dir)) throw new KitError('not_built', `角色 ${id} 没有可用的构建产物（未构建、构建失败或已过期）：先调用 arena_build`);
  const first = ws.state().used.spar;
  const self = loadPack(dir, { balance: ws.state().task?.kind === 'ai' ? ROSTER_BALANCE : ws.balance().version });
  ws.charge('spar', n); // 先装载再扣费：装载失败（对手未构建、manifest 损坏）不消耗限额
  mkdirSync(join(ws.root, 'runs'), { recursive: true });

  const me: Entrant = { pack: self };
  const logFile = join(ws.root, '.arena', 'spar-log.jsonl');
  const matches: SparMatch[] = [];
  const slots: Record<string, SlotStats> = {};
  const ai = { timeouts: 0, errors: 0, invalid: 0, firstProblem: null as string | null };
  for (let k = 0; k < n; k++) {
    const index = first + k;
    const side = (index % 2) as 0 | 1;
    const startX = startXsOf(ws.rules())[Math.floor(index / 2) % 2]!;
    const seed = 1000 + index;
    const rec = await runBrainMatch({ p1: side === 0 ? me : opp, p2: side === 0 ? opp : me, seed, startX, rules: ws.rules() });
    // 练习对手的策略旋钮是它 AI 配置的一部分：不写进 agent 能读到的对练记录
    if (isPracticeId(opponent)) (side === 0 ? rec.p2 : rec.p1).strategy = {};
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
    const result = w === null ? 'draw' : w === side ? 'win' : 'loss';
    const wins = [rec.result.wins[side], rec.result.wins[1 - side]!] as [number, number];
    appendFileSync(logFile, JSON.stringify({ id, opponent, result, wins }) + '\n');
    matches.push({
      file, side, startX, seed,
      result,
      wins,
      reason: rec.result.reason,
      rounds: rec.telemetry.map(t => ({ round: t.round, winner: t.winner === null ? null : t.winner === side ? 'self' : 'opponent', reason: t.reason, facts: t.facts })),
    });
  }
  const record = { win: matches.filter(m => m.result === 'win').length, loss: matches.filter(m => m.result === 'loss').length, draw: matches.filter(m => m.result === 'draw').length };
  // 本角色截至目前对每个对手的累计战绩（日志在 .arena/，agent 读不到，只看到这份汇总）
  const byOpponent: Record<string, OpponentTally> = {};
  for (const line of (existsSync(logFile) ? readFileSync(logFile, 'utf8') : '').split('\n').filter(Boolean)) {
    const l = JSON.parse(line) as { id: string; opponent: string; result: 'win' | 'loss' | 'draw'; wins: [number, number] };
    if (l.id !== id) continue;
    const t = (byOpponent[l.opponent] ??= { win: 0, loss: 0, draw: 0, rounds: { won: 0, lost: 0 } });
    t[l.result]++; t.rounds.won += l.wins[0]; t.rounds.lost += l.wins[1];
  }
  return { id, opponent, record, matches, slots, ai, remainingSpar: ws.status().remaining.spar, byOpponent };
}
