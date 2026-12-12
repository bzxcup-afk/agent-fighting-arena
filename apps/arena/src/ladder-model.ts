import { chooseBrain } from '@arena/ai-runtime';
import GENERIC from '@arena/ai-runtime/brains/generic.js?raw';
import type { MatchRecord } from '@arena/harness';
import { sha256Hex } from '@arena/render';
import type { RulesId } from '@arena/sim';
import { ladderArchiveKey, type LadderGameSide, type LadderMatch, type LadderResource, type LadderState } from '../../../packages/eval/src/ladder';
import { runDuel } from './duel-model';
import { t, withLanguage } from './i18n';
import { loadFighter, ownStrategy, type FighterEntry, type LoadedFighter } from './load';

export const LADDER_STORAGE = 'arena.ladder.sandbox.v2';
export type LadderBoard = 'official' | 'local';
export interface LadderSandbox { baseId: string; baseSeq: number; state: LadderState }

function isState(value: unknown): value is LadderState {
  const state = value as LadderState | null;
  return state?.version === 2 && Array.isArray(state.entries) && Array.isArray(state.matches);
}

export function parseSandbox(text: string | null): LadderSandbox | null {
  try {
    const sandbox = JSON.parse(text ?? 'null') as LadderSandbox | null;
    return sandbox && typeof sandbox.baseId === 'string' && Number.isSafeInteger(sandbox.baseSeq) && isState(sandbox.state) ? sandbox : null;
  } catch { return null; }
}

export async function loadOfficialLadder(): Promise<{ id: string; state: LadderState }> {
  const response = await fetch('/ladder/state.json', { cache: 'no-cache' });
  const text = await response.text();
  let state: unknown;
  try { state = JSON.parse(text); } catch { /* Vite may return the app shell for a missing snapshot. */ }
  if (!response.ok || !isState(state)) throw new Error(t("无法读取官方天梯，请先发布天梯快照。"));
  return { id: await sha256Hex(text), state };
}

export function ladderHistory(official: LadderState, sandbox: LadderSandbox | null): { match: LadderMatch; local: boolean }[] {
  const records = official.matches.map(match => ({ match, local: false }));
  if (sandbox) {
    for (const match of sandbox.state.matches) {
      if (match.seq > sandbox.baseSeq) records.push({ match, local: true });
    }
  }
  return records.sort((a, b) => b.match.at.localeCompare(a.match.at) || b.match.seq - a.match.seq);
}

export function ladderHref(tab = 'standings', board?: LadderBoard, round?: string): string {
  const q = new URLSearchParams({ mode: 'ladder', tab });
  if (board) q.set('board', board);
  if (tab === 'history' && round && round !== 'all') q.set('round', round);
  return withLanguage(`?${q}`);
}

export function ladderReplayHref(match: string, attempt: number, local: boolean, board?: LadderBoard, round?: string): string {
  const q = new URLSearchParams({
    mode: 'replay', ladderMatch: match, attempt: String(attempt), ladderSource: local ? 'sandbox' : 'official',
  });
  if (board) q.set('board', board);
  if (round && round !== 'all') q.set('round', round);
  return withLanguage(`?${q}`);
}

export function rosterKey(key: string, resource: LadderResource): string {
  const source = /^\/campaigns\/([^/]+)\/v\d+\/fighters\/([^/]+)\/$/.exec(resource.base);
  return source ? `${decodeURIComponent(source[1]!)}:${decodeURIComponent(source[2]!)}` : key;
}

export async function loadLadderSide(side: LadderGameSide): Promise<{ entry: FighterEntry; fighter: LoadedFighter }> {
  const { key, resource } = side;
  if (!/^\/(?:campaigns\/[^/]+\/v\d+\/fighters|fighters|custom)\/[^/]+\/$/.test(resource.base)
    || resource.base.split('/').some(segment => /[\/\\]/.test(decodeURIComponent(segment)) || ['.', '..'].includes(decodeURIComponent(segment)))) {
    throw new Error(t("天梯角色资源无法校验（{0}）。", key));
  }
  const entry: FighterEntry = { id: key, base: resource.base, files: resource.files, balance: resource.balance ?? undefined };
  const archiveKey = ladderArchiveKey(resource);
  if (archiveKey) {
    const base = `/ladder/assets/${await sha256Hex(archiveKey)}/`;
    const ready = await fetch(base + 'ready.json').then(async r => r.ok && await r.json() === true).catch(() => false);
    if (ready) entry.base = base;
  }
  const fighter = await loadFighter(entry);
  const brain = chooseBrain(resource.brain, { source: fighter.brainSource, strategy: ownStrategy(fighter) }, GENERIC);
  const strategyKeys = new Set([...Object.keys(brain.strategy), ...Object.keys(resource.strategy)]);
  if (fighter.packHash !== resource.packHash || await sha256Hex(brain.source) !== resource.brainHash
    || [...strategyKeys].some(name => brain.strategy[name] !== resource.strategy[name])) {
    throw new Error(t("天梯角色资源无法校验（{0}）。", key));
  }
  return { entry, fighter };
}

export interface GameOptions { rules: RulesId; delay: number; startX: number; maxFrames: number; bestOf?: 3 }
export type PreparedSide = Awaited<ReturnType<typeof loadLadderSide>>;

export async function runLadderDuel(
  p1: PreparedSide, p2: PreparedSide, brains: [string, string], seed: number, options: GameOptions,
  onProgress?: (frame: number) => void,
): Promise<MatchRecord> {
  const side = (f: LoadedFighter) => ({
    id: f.id, packHash: f.packHash, def: f.def, brainSource: f.brainSource, strategy: ownStrategy(f),
  });
  return runDuel({ ...options, seed, brains, generic: GENERIC, sides: [side(p1.fighter), side(p2.fighter)], onProgress });
}

export function ladderGameResult(record: MatchRecord): { winner: 0 | 1 | null; checkpoint: string; wins: [number, number] } {
  const checkpoint = record.replay?.checkpoints.at(-1);
  if (record.result.reason !== 'match' || !checkpoint) throw new Error(t("天梯对局没有正常结束。"));
  return { winner: record.result.winner, checkpoint, wins: record.result.wins };
}
