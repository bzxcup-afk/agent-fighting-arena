import { t } from './i18n';
import type { Vote, VotesFile } from '@arena/eval';

/** 盲评四题（与 @arena/eval 的 CRITERIA 同序同名）；网页里的题目文字和判断标准 */
export const QUESTIONS = [
  { key: 'looks', title: t("外形更好看？"), hint: t("造型、配色、比例，有没有角色感") },
  { key: 'read', title: t("招式更好读？"), hint: t("看得出什么时候出、打哪儿、该怎么防") },
  { key: 'appeal', title: t("招式更好看？"), hint: t("蓄力 → 爆发 → 收招有没有力量感，动作有没有个性") },
  { key: 'smooth', title: t("动作更流畅？"), hint: t("衔接自然，不抽帧、不瞬移、不穿模、脚不打滑（用\"连播\"看）") },
] as const;
export type QuestionKey = (typeof QUESTIONS)[number]['key'];
const KEYS: readonly string[] = QUESTIONS.map(q => q.key);
const CHOICES = ['a', 'b', 'tie'];
const SOURCES = ['human', 'ai'];

/** v1 票：a、b、at、looks、read 五个字段齐全；v2 票：四题可选、至少答一题，可选 source / rater / weight */
const isVote = (x: unknown): x is Vote => {
  const v = x as Record<string, unknown>;
  if (!v || typeof v !== 'object' || typeof v.a !== 'string' || !v.a || typeof v.b !== 'string' || !v.b || typeof v.at !== 'string') return false;
  let answered = 0;
  for (const k of Object.keys(v)) {
    if (k === 'a' || k === 'b' || k === 'at') continue;
    if (KEYS.includes(k)) { if (!CHOICES.includes(v[k] as string)) return false; answered++; continue; }
    if (k === 'source') { if (!SOURCES.includes(v[k] as string)) return false; continue; }
    if (k === 'rater') { if (typeof v[k] !== 'string' || !v[k]) return false; continue; }
    if (k === 'weight') { if (typeof v[k] !== 'number' || !Number.isFinite(v[k]) || (v[k] as number) <= 0) return false; continue; }
    return false;
  }
  return answered > 0;
};
/** 投票文件校验：与 eval 包里的 parseVotes 同口径（前端不能运行时导入 @arena/eval）。v1 文件照常读入 */
export function parseVotesFile(raw: unknown): VotesFile {
  const f = raw as Record<string, unknown>;
  const v1 = f?.version === 1 && Array.isArray(f.votes) && f.votes.every(x => isVote(x) && Object.keys(x).length === 5 && 'looks' in x && 'read' in x);
  if (!f || typeof f !== 'object' || typeof f.campaign !== 'string' || !f.campaign || !(v1 || (f.version === 2 && Array.isArray(f.votes) && f.votes.every(isVote)))) {
    throw new Error(t("投票文件格式不对：需要 { version: 2, campaign, votes: [{ a, b, at, looks?, read?, appeal?, smooth? }] }，每票至少答一题，答案只能是 a、b、tie（也接受旧的 version 1）"));
  }
  return { version: 2, campaign: f.campaign, votes: f.votes as Vote[] };
}

/** 连播：按 待机 → 走 → 冲刺 → 各招式 → 受击 → 倒地 → 起身 → 胜利 → 待机 的顺序把动作串起来，看衔接是否流畅 */
const CHAIN_HEAD = ['idle', 'walk_f', 'walk_b', 'dash_f', 'dash_b', 'crouch', 'jump'];
const CHAIN_TAIL = ['throw', 'hitstun', 'knockdown', 'wakeup', 'win', 'idle'];
/** 待机这类循环动作在连播里至少放这么多帧，不然一闪而过看不出衔接 */
const MIN_LOOP = 30;
export function chainPlan(lengths: Record<string, number>, slots: readonly string[]): { group: string; len: number }[] {
  const names = [...CHAIN_HEAD, ...slots.map(s => `move_${s}`), ...CHAIN_TAIL];
  return names.filter(n => lengths[n]).map(n => ({ group: n, len: ['idle', 'walk_f', 'walk_b', 'crouch'].includes(n) ? Math.max(lengths[n]!, MIN_LOOP) : lengths[n]! }));
}
/** 连播第 frame 帧（循环）落在哪个动作的第几帧 */
export function chainAt(plan: { group: string; len: number }[], frame: number): { group: string; frame: number; step: number } | null {
  const total = plan.reduce((n, p) => n + p.len, 0);
  if (!total) return null;
  let f = ((frame % total) + total) % total;
  for (let i = 0; i < plan.length; i++) {
    if (f < plan[i]!.len) return { group: plan[i]!.group, frame: f, step: i };
    f -= plan[i]!.len;
  }
  return null;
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

export interface PairHint {
  /** 每件作品（按盲评别名）的当前估算评分（例如外形 BT 分） */
  rating: Map<string, number>;
  /** 每件作品已有的历史人工票数（不含当前浏览器本地票） */
  humanVotes: Map<string, number>;
}

/**
 * 主动学习选对（AI 基线 + 人工增量修正）：
 * 1. 先挑比较次数最少的未评对子；
 * 2. 优先包含「总人工票数最少（尤其是 0 票新模型）」的对子；
 * 3. 同梯队优先：在候选里优先挑估算评分最接近的 3 对之一，减少毫无悬念的垃圾对决。
 */
export function smartNextPair(ids: string[], votes: Vote[], hint: PairHint | null, rand: () => number = Math.random): { a: string; b: string } | null {
  if (!hint) return nextPair(ids, votes, rand);
  const pairs = allPairs(ids);
  if (!pairs.length) return null;
  const counts = pairs.map(([x, y]) => pairCount(votes, x, y));
  const minPair = Math.min(...counts);
  const localCount = new Map<string, number>();
  for (const v of votes) {
    localCount.set(v.a, (localCount.get(v.a) ?? 0) + 1);
    localCount.set(v.b, (localCount.get(v.b) ?? 0) + 1);
  }
  const totalHuman = (id: string) => (hint.humanVotes.get(id) ?? 0) + (localCount.get(id) ?? 0);
  const scored = pairs
    .filter((_, i) => counts[i] === minPair)
    .map(([x, y]) => ({
      x, y,
      minH: Math.min(totalHuman(x), totalHuman(y)),
      gap: Math.abs((hint.rating.get(x) ?? 1000) - (hint.rating.get(y) ?? 1000)),
    }));
  const lowestH = Math.min(...scored.map(s => s.minH));
  const pool = scored.filter(s => s.minH === lowestH).sort((a, b) => a.gap - b.gap);
  const top = pool.slice(0, Math.min(3, pool.length));
  const pick = top[Math.min(top.length - 1, Math.floor(rand() * top.length))]!;
  return rand() < 0.5 ? { a: pick.x, b: pick.y } : { a: pick.y, b: pick.x };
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

export const exportVotes = (campaign: string, votes: Vote[]) => JSON.stringify({ version: 2, campaign, votes }, null, 2) + '\n';

/** 导入投票文件并与现有投票合并（同一对、同一时刻的票去重）；出错时抛错，不改现有投票 */
export function importVotes(campaign: string, text: string, current: Vote[]): Vote[] {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error(t("导入的文件不是合法的 JSON")); }
  const file = parseVotesFile(raw);
  if (file.campaign !== campaign) throw new Error(t("这个投票文件属于战役 {0}，当前是 {1}", file.campaign, campaign));
  const key = (v: Vote) => `${v.a}|${v.b}|${v.at}`;
  const seen = new Set(current.map(key));
  return [...current, ...file.votes.filter(v => !seen.has(key(v)) && (seen.add(key(v)), true))];
}
