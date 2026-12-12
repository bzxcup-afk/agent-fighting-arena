/**
 * 从已发布的 S5 v13 own 回放中筛选 v0.9 演出样本。
 *
 * 用法：
 *   pnpm exec tsx docs/balance/extract-v09-samples.ts
 *   pnpm exec tsx docs/balance/extract-v09-samples.ts <发布版本目录> <输出报告>
 *
 * 脚本会重新执行每一帧，收集事件窗口，并同时核对角色包哈希、每 60 帧检查点和终局哈希。
 * 它只读取已发布资源，输出一份 Markdown 报告，不修改比赛回放。
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPack, type FighterPack } from '../../packages/harness/src/index.ts';
import {
  CHECKPOINT_EVERY, createWorld, hashWorld, rulesOf, step, unpackInput, wallOf,
  type CompiledFighter, type Replay, type SimEvent, type World,
} from '../../packages/sim/src/index.ts';

interface Work { fighterId: string; entryId: string; key: string; kind: string }
interface Board { works: Work[]; snapshot?: { tournament?: { own?: { balance?: string } } } }
interface RecordFile { job?: { p1?: { key?: string }; p2?: { key?: string }; seed?: number }; record?: MatchRecord }
interface MatchRecord {
  rules: string; balance?: string; seed: number; startX: number; p1: FighterRecord; p2: FighterRecord;
  result: { frames: number; reason: string }; replay: Replay;
}
interface FighterRecord { id: string; packHash: string; balance?: string }
interface EventAtFrame { frame: number; event: SimEvent }
interface Candidate {
  theme: string; path: string; index: number; p1: string; p2: string; p1Id: string; p2Id: string;
  seed: number; rules: string; balance: string; round: number; frame: number; start: number; end: number;
  event: SimEvent; nearby: EventAtFrame[]; checkpoints: { expected: string; actual: string; index: number }[];
  finalExpected: string; finalActual: string; context: string; shortConfirm: boolean; hashVerified: boolean; packHashesVerified: boolean;
}

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const versionDir = resolve(process.argv[2] ?? join(repo, 'apps/arena/public/campaigns/s5-trial/v13'));
const output = resolve(process.argv[3] ?? join(repo, 'docs/specs/2026-12-12-v09-sample-report.md'));
const board = JSON.parse(readFileSync(join(versionDir, 'board.json'), 'utf8')) as Board;
const works = new Map(board.works.map(w => [w.fighterId, w]));
const packCache = new Map<string, FighterPack>();
const loadPublished = (id: string, balance: string | undefined): FighterPack => {
  const cached = packCache.get(id);
  if (cached) return cached;
  const work = works.get(id);
  if (!work) throw new Error(`发布版本中找不到角色 ${id}`);
  const pack = loadPack(join(versionDir, 'fighters', work.entryId), { published: true, legacy: true, balance });
  packCache.set(id, pack);
  return pack;
};

const eventText = (event: SimEvent): string => {
  if (event.type === 'hit') {
    const flags = [event.counter ? 'counter' : '', event.whiff ? 'whiff' : '', event.detail?.projectile ? 'projectile' : '']
      .filter(Boolean).join(',');
    return `hit ${event.slot} ${event.damage}d combo=${event.combo}${flags ? ` [${flags}]` : ''}`;
  }
  if (event.type === 'block') return `block ${event.slot} chip=${event.chip}`;
  if (event.type === 'round_end') return `round_end ${event.reason} winner=${event.winner ?? 'draw'}`;
  if (event.type === 'match_end') return `match_end winner=${event.winner ?? 'draw'}`;
  if (event.type === 'throw_tech') return 'throw_tech';
  if (event.type === 'counter_catch') return `counter_catch ${event.slot}`;
  if (event.type === 'pushblock') return `pushblock side=${event.side}`;
  if (event.type === 'danger') return `danger side=${event.side} ${event.slot}`;
  return event.type;
};

const inCorner = (w: World): boolean => w.fighters.some(f => Math.abs(f.x) >= wallOf(f) - 220);
const targetAfter = (w: World, event: Extract<SimEvent, { type: 'hit' }>) => w.fighters[1 - event.attacker]!;
const contextFor = (beforeAir: readonly AirState[], after: World, event: SimEvent): string => {
  if (event.type !== 'hit') return '';
  const target = targetAfter(after, event);
  const targetWall = Math.abs(target.x) >= wallOf(target) - 220;
  const attacker = after.fighters[event.attacker]!;
  const attackerWall = Math.abs(attacker.x) >= wallOf(attacker) - 220;
  const targetBefore = beforeAir[1 - event.attacker]!;
  return `target mode=${target.mode}, y=${target.y}, air=${target.air ? 'yes' : 'no'}, targetWall=${targetWall ? 'yes' : 'no'}, attackerWall=${attackerWall ? 'yes' : 'no'}, x=${target.x}, prevTarget mode=${targetBefore.mode}, y=${targetBefore.y}, air=${targetBefore.air ? 'yes' : 'no'}`;
};

interface AirState { air: boolean; y: number; mode: string }

function themeFor(event: SimEvent, beforeAir: readonly AirState[], after: World, sameFrame: SimEvent[]): string | null {
  if (event.type === 'hit') {
    const target = targetAfter(after, event);
    if (event.slot === 'super' && sameFrame.some(e => e.type === 'round_end' && e.reason === 'ko')) return '超杀终结';
    const targetBefore = beforeAir[1 - event.attacker]!;
    // 对空必须由事件前一帧的状态证明，命中后才进入 launched 不算。
    if (event.detail?.projectile && (targetBefore.mode === 'launched' || targetBefore.y > 0 || targetBefore.air)) return '飞弹对空';
    if (event.whiff) return '挥空反击';
    if (event.slot === 'throw' && inCorner(after)) return '墙角投';
    if (event.combo >= 5) return '长连';
    if (event.combo === 2 && event.slot !== 'throw') return '轻重短连';
  }
  return null;
}

function replayOne(path: string, index: number, raw: RecordFile): { candidates: Candidate[]; verified: boolean; checkpoints: number } {
  const rec = raw.record ?? (raw as unknown as MatchRecord);
  if (!rec.replay) throw new Error(`${path} 没有 replay`);
  const replay = rec.replay;
  const p1 = loadPublished(rec.p1.id, rec.p1.balance ?? rec.balance);
  const p2 = loadPublished(rec.p2.id, rec.p2.balance ?? rec.balance);
  const packHashesVerified = p1.packHash === rec.p1.packHash && p2.packHash === rec.p2.packHash;
  const w = createWorld(p1.fighter, p2.fighter, { startX: replay.startX, rules: rulesOf(replay.rules), bestOf: replay.bestOf });
  const actualCps: string[] = [];
  const events: EventAtFrame[] = [];
  const candidates: Candidate[] = [];
  for (const [a, b] of replay.inputs) {
    const beforeAir = w.fighters.map(f => ({ air: f.air, y: f.y, mode: f.mode })) as AirState[];
    step(w, [unpackInput(a), unpackInput(b)]);
    const frame = w.frame;
    const frameEvents = [...w.events];
    for (const event of frameEvents) {
      const prior = event.type === 'hit' && event.combo >= 2
        ? [...events].reverse().find(e => e.event.type === 'hit' && e.event.attacker === event.attacker && e.event.combo === event.combo - 1)
        : undefined;
      events.push({ frame, event });
      const theme = themeFor(event, beforeAir, w, frameEvents);
      if (!theme) continue;
      const start = Math.max(0, frame - 48);
      const end = Math.min(replay.inputs.length, frame + 48);
      candidates.push({
        theme, path: relative(repo, path).replaceAll('\\', '/'), index,
        p1: raw.job?.p1?.key ?? rec.p1.id, p2: raw.job?.p2?.key ?? rec.p2.id,
        p1Id: rec.p1.id, p2Id: rec.p2.id, seed: rec.seed, rules: rec.rules, balance: rec.balance ?? replay.rules,
        round: w.round, frame, start, end, event,
        nearby: [], checkpoints: [], finalExpected: replay.checkpoints.at(-1) ?? '', finalActual: '',
        context: `${contextFor(beforeAir, w, event)}${prior ? `, prior=${eventText(prior.event)}` : ''}`,
        shortConfirm: !!(prior && event.type === 'hit' && prior.event.type === 'hit' && prior.event.damage < 80 && event.damage >= 80),
        hashVerified: false, packHashesVerified,
      });
    }
    if (frame % CHECKPOINT_EVERY === 0) actualCps.push(hashWorld(w));
  }
  actualCps.push(hashWorld(w));
  const hashVerified = actualCps.length === replay.checkpoints.length && actualCps.every((hash, i) => hash === replay.checkpoints[i]);
  const finalExpected = replay.checkpoints.at(-1) ?? '';
  const finalActual = actualCps.at(-1) ?? '';
  for (const c of candidates) {
    c.hashVerified = hashVerified;
    c.finalActual = finalActual;
    c.checkpoints = replay.checkpoints.map((expected, i) => ({ expected, actual: actualCps[i] ?? '', index: i }))
      .filter(({ expected, actual }) => expected !== actual).slice(0, 3);
    c.nearby = events.filter(e => e.frame >= c.frame - 3 && e.frame <= c.frame + 3);
  }
  return { candidates, verified: hashVerified && packHashesVerified, checkpoints: actualCps.length };
}

const ownFiles = readdirSync(join(versionDir, 'own')).filter(name => /^\d+\.json$/.test(name)).sort((a, b) => Number(a.slice(0, -5)) - Number(b.slice(0, -5)));
const all: Candidate[] = [];
let verifiedMatches = 0;
let verifiedCheckpoints = 0;
for (const name of ownFiles) {
  const path = join(versionDir, 'own', name);
  const result = replayOne(path, Number(name.slice(0, -5)), JSON.parse(readFileSync(path, 'utf8')) as RecordFile);
  if (!result.verified) throw new Error(`回放校验失败：${path}`);
  verifiedMatches++;
  verifiedCheckpoints += result.checkpoints;
  all.push(...result.candidates);
}

const selected: Candidate[] = [];
const take = (theme: string, count: number, predicate: (c: Candidate) => boolean = () => true) => {
  const pool = all.filter(c => c.theme === theme && predicate(c));
  const used = new Set<string>();
  for (const c of selected) used.add(`${c.index}:${c.frame}`);
  for (const c of pool) {
    if (selected.filter(s => s.theme === theme).length >= count) break;
    if (used.has(`${c.index}:${c.frame}`)) continue;
    selected.push(c); used.add(`${c.index}:${c.frame}`);
  }
  if (selected.filter(s => s.theme === theme).length < count) throw new Error(`样本不足：${theme}，需要 ${count}，只有 ${pool.length}`);
};
const confirmedShort = all.filter(c => c.theme === '轻重短连' && c.shortConfirm);
if (confirmedShort.length >= 2) take('轻重短连', 2, c => c.shortConfirm);
else take('轻重短连', 2, c => c.event.type === 'hit' && c.event.combo === 2);
take('长连', 2);
take('飞弹对空', 2);
take('挥空反击', 2);
take('墙角投', 2);
take('超杀终结', 2);
selected.sort((a, b) => a.frame - b.frame || a.index - b.index);

const lines = [
  '# v0.9 战斗演出固定样本报告', '',
  `生成命令：\`pnpm exec tsx docs/balance/extract-v09-samples.ts ${relative(repo, versionDir).replaceAll('\\', '/')} ${relative(repo, output).replaceAll('\\', '/')}\``,
  `数据根目录：\`${relative(repo, versionDir).replaceAll('\\', '/')}\``,
  `规则：\`${selected[0]?.rules ?? 'unknown'}\`　平衡：\`${selected[0]?.balance ?? 'unknown'}\``,
  `回放校验：${verifiedMatches} 场、${verifiedCheckpoints} 组检查点全部一致；角色包哈希和终局哈希均已核对。`, '',
  '## 样本清单', '',
  '| 编号 | 主题 | 回放路径 | 对局 | 角色 | 种子 | 版本 | 起止帧 | 焦点帧 | 触发事件 | 哈希 |',
  '|---:|---|---|---:|---|---:|---|---:|---:|---|---|',
];
selected.forEach((c, i) => lines.push(`| ${i + 1} | ${c.theme} | \`${c.path}\` | ${c.index} | ${c.p1Id} vs ${c.p2Id} | ${c.seed} | ${c.rules} / ${c.balance} | ${c.start}–${c.end} | ${c.frame} | ${eventText(c.event)} | ${c.hashVerified && c.packHashesVerified ? '✓' : '✗'} |`));
lines.push('', '## 帧事件与哈希', '');
selected.forEach((c, i) => {
  lines.push(`### ${i + 1}. ${c.theme}`, '', `- 回放：\`${c.path}\``, `- 对局与角色：${c.p1} vs ${c.p2}，角色包 ${c.p1Id} / ${c.p2Id}`, `- 种子：${c.seed}　规则：${c.rules}　平衡：${c.balance}　回合：${c.round}`, `- 窗口：${c.start}–${c.end}，焦点帧：${c.frame}`, `- 焦点状态：${c.context || '无额外状态'}`, `- 终局哈希：\`${c.finalActual}\`（记录值 \`${c.finalExpected}\`）`, `- 检查点差异：${c.checkpoints.length ? c.checkpoints.map(x => `${x.index}:${x.expected}/${x.actual}`).join('、') : '无'}`, `- 角色包哈希：${c.packHashesVerified ? '一致' : '不一致'}`, '', '| 帧 | 事件 |', '|---:|---|');
  for (const e of c.nearby) lines.push(`| ${e.frame} | ${eventText(e.event)} |`);
  lines.push('');
});
writeFileSync(output, `${lines.join('\n')}\n`, 'utf8');
console.log(`✓ ${output}：${selected.length} 段样本，${verifiedMatches} 场回放校验一致`);
