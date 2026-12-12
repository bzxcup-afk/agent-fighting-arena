/**
 * 重跑天梯官方对局，统计无敌招式的伤害占比与使用场景，以及龟缩相关指标。
 *
 * 用法（仓库根目录）：
 *   pnpm exec tsx docs/balance/ladder-move-stats.ts run [--limit N]   # 重跑并缓存逐场统计到 eval/ladder/.stats-cache.json
 *   pnpm exec tsx docs/balance/ladder-move-stats.ts report            # 读缓存，输出汇总
 *
 * 天梯记录只存种子和终局校验值，这里用 runBrainMatch 按原参数重跑，终局校验值与记录不一致的场次丢弃并报告。
 * 只读取已发布资源，不修改天梯状态。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runBrainMatch, type Entrant } from '../../packages/harness/src/index.ts';
import type { LadderGameSide, LadderState } from '../../packages/eval/src/ladder.ts';
import { BEST_OF, instrument, loadEntrant, newSide, ROOT, type MatchStats, type SideStats } from './match-instrument.ts';

const STATE = join(ROOT, 'eval/ladder/state.json');
const CACHE = join(ROOT, 'eval/ladder/.stats-cache.json');

async function run(limit: number) {
  const state = JSON.parse(readFileSync(STATE, 'utf8')) as LadderState;
  const cache: Record<string, MatchStats> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
  const entrants = new Map<string, Entrant>();
  const get = (side: LadderGameSide) => {
    const id = side.key + '@' + side.resource.packHash;
    if (!entrants.has(id)) entrants.set(id, loadEntrant(side));
    return entrants.get(id)!;
  };
  let done = 0, bad = 0;
  const t0 = Date.now();
  for (const m of state.matches) {
    if (cache[m.seq] || done >= limit) continue;
    if (m.bestOf !== BEST_OF) continue; // 第 1 轮是旧赛制（多次单局尝试），不纳入
    const g = m.games[0]!;
    const ch = { key: m.challengerKey, resource: m.challengerResource }, df = { key: m.defenderKey, resource: m.defenderResource };
    const [p1, p2] = g.p1 === 'challenger' ? [ch, df] : [df, ch];
    let e1: Entrant, e2: Entrant;
    try { e1 = get(p1); e2 = get(p2); } catch (err) { console.warn(`#${m.seq} 资源加载失败：${(err as Error).message}`); bad++; continue; }
    const record = await runBrainMatch({ p1: e1, p2: e2, seed: g.seed, rules: m.rules as never, delay: m.delay, startX: m.startX, maxFrames: m.maxFrames, bestOf: BEST_OF });
    const cp = record.replay?.checkpoints.at(-1);
    const ok = cp === g.checkpoint;
    if (!ok) { bad++; console.warn(`#${m.seq} 终局校验值不一致（记录 ${g.checkpoint}，重跑 ${cp}），丢弃`); cache[m.seq] = { seq: m.seq, ok: false } as MatchStats; continue; }
    const r = instrument([e1, e2], record.replay!.inputs, m.rules, m.startX, [p1.key, p2.key]);
    cache[m.seq] = { seq: m.seq, ok: true, sides: [r[0], r[1]], quiet: r.quiet };
    done++;
    if (done % 20 === 0) { writeFileSync(CACHE, JSON.stringify(cache)); console.log(`${done} 场，${((Date.now() - t0) / 1000).toFixed(0)} 秒`); }
  }
  writeFileSync(CACHE, JSON.stringify(cache));
  console.log(`完成 ${done} 场，校验失败或加载失败 ${bad} 场，用时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
}

function report() {
  const state = JSON.parse(readFileSync(STATE, 'utf8')) as LadderState;
  const cache: Record<string, MatchStats> = JSON.parse(readFileSync(CACHE, 'utf8'));
  const byKey = new Map<string, SideStats & { matches: number }>();
  let quiet = { segments: 0, frames: 0, far: 0 }, fightFrames = 0;
  for (const m of Object.values(cache)) {
    if (!m.ok) continue;
    quiet.segments += m.quiet.segments; quiet.frames += m.quiet.frames; quiet.far += m.quiet.far;
    fightFrames += m.sides[0].frames;
    for (const s of m.sides) {
      const a = byKey.get(s.key) ?? { ...newSide(s.key), matches: 0 };
      a.matches++;
      for (const k of ['frames', 'rounds', 'timeouts', 'dmg', 'dmgTaken', 'invDmg', 'superInvDmg', 'counterDmg', 'openers', 'invOpeners', 'attackStarts', 'back', 'guard', 'fwd', 'distSum'] as const) a[k] += s[k];
      for (const k of ['uses', 'hit', 'block', 'whiff', 'punished', 'punishDmg'] as const) a.inv[k] += s.inv[k];
      for (const [k, v] of Object.entries(s.inv.context)) a.inv.context[k] = (a.inv.context[k] ?? 0) + v;
      for (const [k, v] of Object.entries(s.inv.from)) a.inv.from[k] = (a.inv.from[k] ?? 0) + v;
      byKey.set(s.key, a);
    }
  }
  const pct = (a: number, b: number) => (b ? (100 * a / b).toFixed(1) + '%' : '—');
  const rows = state.entries.filter(e => byKey.has(e.key)).map(e => ({ e, a: byKey.get(e.key)! }));
  console.log(`有效场次 ${Object.values(cache).filter(m => m.ok).length}，无命中无格挡 ≥5 秒的片段 ${quiet.segments} 段，占对战时长 ${pct(quiet.frames, fightFrames)}，其中双方距离 >2000 的帧占 ${pct(quiet.far, quiet.frames)}\n`);
  console.log('## 无敌对空技（必杀技无敌）');
  console.log('名次 | 角色 | 场 | 无敌技伤害占比 | 超杀无敌占比 | 起手中无敌技占比 | 使用 | 命中/被防/落空 | 落空或被防后 90 帧内被反打 | 主要场景');
  for (const { e, a } of rows.slice(0, 30)) {
    const ctx = Object.entries(a.inv.context).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join('，');
    console.log(`${e.rank} | ${e.name} | ${a.matches} | ${pct(a.invDmg, a.dmg)} | ${pct(a.superInvDmg, a.dmg)} | ${pct(a.invOpeners, a.openers)} | ${a.inv.uses} | ${a.inv.hit}/${a.inv.block}/${a.inv.whiff} | ${a.inv.punished}（${a.inv.punishDmg} 伤） | ${ctx}`);
  }
  const top = rows.filter(r => r.e.rank <= 10);
  const sum = (f: (a: SideStats) => number, rs = top) => rs.reduce((t, r) => t + f(r.a), 0);
  console.log(`\n前 10 名合计：无敌技伤害占比 ${pct(sum(a => a.invDmg), sum(a => a.dmg))}，超杀无敌 ${pct(sum(a => a.superInvDmg), sum(a => a.dmg))}，打康伤害 ${pct(sum(a => a.counterDmg), sum(a => a.dmg))}`);
  console.log(`全榜合计：无敌技伤害占比 ${pct(sum(a => a.invDmg, rows), sum(a => a.dmg, rows))}`);
  console.log('\n## 龟缩指标（每 60 秒）');
  console.log('名次 | 角色 | 场 | 胜负 | 后退帧占比 | 防御帧占比 | 前进帧占比 | 出招/分 | 伤害/分 | 平均距离 | 判时回合占比');
  const per = (a: SideStats & { matches: number }) => ({
    back: a.back / a.frames, guard: a.guard / a.frames, fwd: a.fwd / a.frames,
    atk: a.attackStarts / (a.frames / 3600), dpm: a.dmg / (a.frames / 3600), dist: a.distSum / a.frames, to: a.timeouts / Math.max(1, a.rounds),
  });
  const fmt = (r: { e: LadderState['entries'][number]; a: SideStats & { matches: number } }) => {
    const p = per(r.a);
    return `${r.e.rank} | ${r.e.name} | ${r.a.matches} | ${r.e.wins}-${r.e.losses} | ${pct(p.back, 1)} | ${pct(p.guard, 1)} | ${pct(p.fwd, 1)} | ${p.atk.toFixed(1)} | ${p.dpm.toFixed(0)} | ${p.dist.toFixed(0)} | ${pct(p.to, 1)}`;
  };
  const scored = rows.filter(r => r.a.frames > 3600 * 3).map(r => ({ r, p: per(r.a) }));
  const med = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
  const mBack = med(scored.map(x => x.p.back)), mAtk = med(scored.map(x => x.p.atk)), mFwd = med(scored.map(x => x.p.fwd));
  console.log(`全榜中位数：后退 ${pct(mBack, 1)}，前进 ${pct(mFwd, 1)}，出招 ${mAtk.toFixed(1)}/分`);
  console.log('\n疑似龟缩（后退帧 ≥ 中位数 1.5 倍，出招 ≤ 中位数，按后退占比排序）：');
  for (const x of scored.filter(x => x.p.back >= 1.5 * mBack && x.p.atk <= mAtk).sort((a, b) => b.p.back - a.p.back)) console.log(fmt(x.r));
  console.log('\n前 10 名对照：');
  for (const x of scored.filter(x => x.r.e.rank <= 10)) console.log(fmt(x.r));
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'run') { const i = rest.indexOf('--limit'); await run(i >= 0 ? Number(rest[i + 1]) : Infinity); }
else if (cmd === 'report') report();
else console.log('用法：run [--limit N] | report');
