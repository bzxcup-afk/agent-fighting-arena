import type { Vote, VotesFile } from '@arena/eval';

const CHOICES = ['a', 'b', 'tie'];
const isVote = (x: unknown): x is Vote => {
  const v = x as Record<string, unknown>;
  return !!v && typeof v === 'object' && Object.keys(v).length === 5
    && typeof v.a === 'string' && !!v.a && typeof v.b === 'string' && !!v.b
    && CHOICES.includes(v.looks as string) && CHOICES.includes(v.read as string) && typeof v.at === 'string';
};
/** 投票文件校验：与 eval 包里的 parseVotes 同口径（前端不能运行时导入 @arena/eval） */
export function parseVotesFile(raw: unknown): VotesFile {
  const f = raw as Record<string, unknown>;
  if (!f || typeof f !== 'object' || f.version !== 1 || typeof f.campaign !== 'string' || !f.campaign || !Array.isArray(f.votes) || !f.votes.every(isVote)) {
    throw new Error('投票文件格式不对：需要 { version: 1, campaign, votes: [{ a, b, looks, read, at }] }，looks / read 只能是 a、b、tie');
  }
  return f as unknown as VotesFile;
}

export function allPairs(ids: string[]): [string, string][] {
  const s = [...ids].sort();
  const out: [string, string][] = [];
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) out.push([s[i]!, s[j]!]);
  return out;
}

export const pairCount = (votes: Vote[], x: string, y: string) =>
  votes.filter(v => (v.a === x && v.b === y) || (v.a === y && v.b === x)).length;

/** 下一对：被比较次数最少的一对里随机挑一对，左右也随机 */
export function nextPair(ids: string[], votes: Vote[], rand: () => number = Math.random): { a: string; b: string } | null {
  const pairs = allPairs(ids);
  if (!pairs.length) return null;
  const counts = pairs.map(([x, y]) => pairCount(votes, x, y));
  const min = Math.min(...counts);
  const pool = pairs.filter((_, i) => counts[i] === min);
  const [x, y] = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))]!;
  return rand() < 0.5 ? { a: x, b: y } : { a: y, b: x };
}

export function progress(ids: string[], votes: Vote[]): { pairs: number; total: number; votes: number } {
  const pairs = allPairs(ids);
  return { pairs: pairs.filter(([x, y]) => pairCount(votes, x, y) > 0).length, total: pairs.length, votes: votes.length };
}

const KEY = (campaign: string) => `arena-blind-${campaign}`;

export function loadVotes(store: Pick<Storage, 'getItem'>, campaign: string): Vote[] {
  const raw = store.getItem(KEY(campaign));
  if (!raw) return [];
  try {
    const arr: unknown = JSON.parse(raw);
    // 只丢掉坏的那条：整份清空会在下次提交时把已投的票一起覆盖掉
    return Array.isArray(arr) ? arr.filter(isVote) : [];
  } catch {
    return [];
  }
}

/** 加载令牌：只有最近一次开始的加载算数，先开始、后完成的加载应当丢弃 */
export function loadGate(): { start(): number; current(t: number): boolean } {
  let n = 0;
  return { start: () => ++n, current: t => t === n };
}

export function saveVotes(store: Pick<Storage, 'setItem'>, campaign: string, votes: Vote[]): void {
  store.setItem(KEY(campaign), JSON.stringify(votes));
}

export const exportVotes = (campaign: string, votes: Vote[]) => JSON.stringify({ version: 1, campaign, votes }, null, 2) + '\n';

/** 导入投票文件并与现有投票合并（同一对、同一时刻的票去重）；出错时抛错，不改现有投票 */
export function importVotes(campaign: string, text: string, current: Vote[]): Vote[] {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('导入的文件不是合法的 JSON'); }
  const file = parseVotesFile(raw);
  if (file.campaign !== campaign) throw new Error(`这个投票文件属于战役 ${file.campaign}，当前是 ${campaign}`);
  const key = (v: Vote) => `${v.a}|${v.b}|${v.at}`;
  const seen = new Set(current.map(key));
  return [...current, ...file.votes.filter(v => !seen.has(key(v)) && (seen.add(key(v)), true))];
}
