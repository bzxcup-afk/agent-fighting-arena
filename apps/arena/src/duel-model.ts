import { t, withLanguage } from './i18n';
import { BrainPlayer, chooseBrain, REACTION_DELAY } from '@arena/ai-runtime';
import { LATEST_RULES, type RulesId } from '@arena/sim';
import type { MatchRecord, SideMeta } from '@arena/harness';
import { buildRecord, LocalMatch, MatchDriver, sha256Hex, type Controller } from '@arena/render';
import type { CompiledFighter } from '@arena/spec';

/** 对战台的一方：角色定义 + 自带 AI 源码（没有就用通用 AI）+ 清单里的策略旋钮 */
export interface DuelSide { id: string; packHash: string; def: CompiledFighter; brainSource: string | null; strategy: Record<string, number> }

export interface DuelOpts {
  sides: [DuelSide, DuelSide];
  /** 'self' 或 'generic:<风格>'，与菜单、pnpm fight 的写法一致 */
  brains: [string, string];
  seed: number;
  /** 通用 AI 源码（浏览器里来自 ?raw 导入，node 里来自 readGenericBrain） */
  generic: string;
  delay?: number;
  startX?: number;
  bestOf?: 3;
  /** 帧数上限，与 runMatch 一致 */
  maxFrames?: number;
  /** 每隔这么多帧让出一次事件循环并回调进度 */
  yieldEvery?: number;
  onProgress?: (frame: number) => void;
  yieldFn?: () => Promise<void>;
  /** 规则版本；缺省最新 */
  rules?: RulesId;
}

const nextTask = () => new Promise<void>(r => setTimeout(r, 0));

/**
 * 在网页里不带画面地打完一整场，返回与 pnpm fight 同格式的对局记录（回放页直接能放）。
 * 输入顺序与 harness 的 runBrainMatch / 观战模式相同，所以同一个种子得到逐帧一致的结果。
 * 某一方的 AI 初始化失败时抛错（网页上应该告诉用户，而不是悄悄判负）。
 */
export async function runDuel(o: DuelOpts): Promise<MatchRecord> {
  const delay = o.delay ?? REACTION_DELAY;
  const rules = o.rules ?? LATEST_RULES;
  const max = o.maxFrames ?? 25000;
  const every = o.yieldEvery ?? 300;
  const yieldFn = o.yieldFn ?? nextTask;
  const players: BrainPlayer[] = [];
  try {
    const ctrls: Controller[] = [];
    const metas: SideMeta[] = [];
    for (const i of [0, 1] as const) {
      const s = o.sides[i];
      const c = chooseBrain(o.brains[i], { source: s.brainSource, strategy: s.strategy }, o.generic);
      const player = await BrainPlayer.create(c.source, { side: i, seed: o.seed });
      players.push(player);
      const r = player.init(s.def, o.sides[1 - i]!.def, delay, c.strategy, rules);
      if (!r.ok) throw new Error(t("P{0}（{1}）的 AI 初始化失败：{2}", i + 1, s.id, r.error));
      ctrls.push({ kind: 'brain', player });
      metas.push({ id: s.id, packHash: s.packHash, brain: c.name, brainHash: await sha256Hex(c.source), strategy: c.strategy, balance: s.def.balance ?? null });
    }
    const match = new LocalMatch(o.sides[0].def, o.sides[1].def, o.startX, rules, o.bestOf);
    const driver = new MatchDriver(match, ctrls as [Controller, Controller], delay);
    const none = new Set<string>();
    while (!match.over && match.inputs.length < max) {
      driver.step(none);
      if (match.inputs.length % every === 0) {
        o.onProgress?.(match.inputs.length);
        await yieldFn();
      }
    }
    o.onProgress?.(match.inputs.length);
    return buildRecord(match, { seed: o.seed, delay, sides: [metas[0]!, metas[1]!], stats: [players[0]!.stats, players[1]!.stats] });
  } finally {
    for (const p of players) p.dispose();
  }
}

export interface DuelState { p1: string; p2: string; p1brain: string; p2brain: string; seed: string }

/** 对战台的网址：选择同步进地址栏，可以分享、刷新。p1 / p2 是角色键（见 duel-roster） */
export function duelUrl(s: DuelState): string {
  const q = new URLSearchParams({ mode: 'duel', p1: s.p1, p2: s.p2 });
  if (s.p1brain && s.p1brain !== 'self') q.set('p1brain', s.p1brain);
  if (s.p2brain && s.p2brain !== 'self') q.set('p2brain', s.p2brain);
  if (s.seed.trim()) q.set('seed', s.seed.trim());
  return withLanguage(`?${q.toString()}`);
}

/** 种子输入框：空 = 随机一个 32 位整数 */
export function duelSeedFromQuery(text: string): number {
  const input = text.trim();
  if (!input) return crypto.getRandomValues(new Uint32Array(1))[0]!;
  const n = Number(input);
  if (!Number.isInteger(n) || n < 0) throw new Error(t("种子必须是非负整数，收到 \"{0}\"", input));
  return n >>> 0;
}
