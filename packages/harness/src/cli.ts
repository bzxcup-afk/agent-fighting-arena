import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { playReplay } from '@arena/sim';
import { runBatch, type BatchEntrant } from './batch';
import { runBrainMatch, sideBalance, type MatchRecord } from './match';
import { loadPack, resolveBrain, resolveFighterDirs } from './pack';
import { parseRules } from './rules-arg';

const [cmd, ...rest] = process.argv.slice(2);
const num = (v: string | undefined, d: number) => (v === undefined ? d : Number(v));
const sumStats = (rs: { stats: MatchRecord['stats'] | null }[]) =>
  rs.reduce((a, r) => { for (const s of r.stats ?? []) { a.timeouts += s.timeouts; a.errors += s.errors; a.invalid += s.invalid; } return a; },
    { timeouts: 0, errors: 0, invalid: 0 });

async function match(): Promise<number> {
  const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
    brain1: { type: 'string' }, brain2: { type: 'string' }, seed: { type: 'string' }, startX: { type: 'string' }, delay: { type: 'string' }, out: { type: 'string' }, rules: { type: 'string' },
  } });
  if (positionals.length !== 2) { console.error('用法: pnpm fight match <角色目录A> <角色目录B> [--brain1 S] [--brain2 S] [--seed N] [--startX U] [--delay D] [--rules R] [--out 文件]'); return 2; }
  // 命令行对打可能用任何赛季的旧角色：按能通过的最新平衡版本编译
  const [a, b] = positionals.map(p => loadPack(p, { legacy: true }));
  const rec = await runBrainMatch({
    p1: { pack: a!, brain: resolveBrain(a!, values.brain1) }, p2: { pack: b!, brain: resolveBrain(b!, values.brain2) },
    seed: num(values.seed, 1), startX: values.startX ? Number(values.startX) : undefined, delay: values.delay ? Number(values.delay) : undefined,
    rules: parseRules(values.rules),
  });
  const r = rec.result;
  console.log(`${rec.p1.id}（${rec.p1.brain}） vs ${rec.p2.id}（${rec.p2.brain}）：${r.wins[0]} - ${r.wins[1]}，平 ${r.draws}，${r.frames} 帧，${r.reason}，胜者 ${r.winner === null ? '无' : `P${r.winner + 1}`}`);
  r.initErrors.forEach((e, i) => e && console.log(`  P${i + 1} init 失败：${e}`));
  rec.stats.forEach((s, i) => console.log(`  P${i + 1} AI：${s.frames} 帧，超时 ${s.timeouts}，异常 ${s.errors}，非法 ${s.invalid}${s.firstProblem ? `；首个问题：${s.firstProblem}` : ''}`));
  for (const t of rec.telemetry) console.log(`  第 ${t.round} 局（${t.reason}，胜者 ${t.winner === null ? '无' : `P${t.winner + 1}`}）：${t.facts.join('；') || '（无）'}`);
  if (values.out) {
    mkdirSync(dirname(values.out), { recursive: true });
    writeFileSync(values.out, JSON.stringify(rec));
    console.log(`记录已写入 ${values.out}`);
  }
  return 0;
}

async function batch(): Promise<number> {
  const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: {
    styles: { type: 'string' }, repeats: { type: 'string' }, startX: { type: 'string' }, seed: { type: 'string' },
    delay: { type: 'string' }, workers: { type: 'string' }, out: { type: 'string' }, rules: { type: 'string' },
  } });
  if (positionals.length < 1) { console.error('用法: pnpm fight batch <角色目录…> [--styles a,b] [--repeats N] [--startX U1,U2] [--seed N] [--delay D] [--rules R] [--workers K] [--out 目录]'); return 2; }
  const styles = values.styles?.split(',').filter(Boolean);
  const entrants: BatchEntrant[] = positionals.flatMap(d => {
    const id = loadPack(d, { legacy: true }).id;
    return styles ? styles.map(s => ({ key: `${id}@${s}`, dir: resolve(d), brain: `generic:${s}`, legacy: true })) : [{ key: id, dir: resolve(d), legacy: true }];
  });
  const plan = {
    entrants, repeats: num(values.repeats, 1), seed: num(values.seed, 1),
    startXs: (values.startX ?? '1500').split(',').map(Number), delay: values.delay ? Number(values.delay) : undefined,
    rules: parseRules(values.rules),
  };
  const t0 = performance.now();
  let lastPct = -1;
  const { results, standings } = await runBatch(plan, {
    workers: num(values.workers, 0), outDir: values.out,
    onProgress: (d, n) => { const p = Math.floor((d * 10) / n); if (p !== lastPct) { lastPct = p; console.log(`进度 ${d}/${n}`); } },
  });
  const secs = (performance.now() - t0) / 1000;
  console.log('\n排名（胜率 = (胜 + 平/2) / 场次）');
  for (const s of standings) console.log(`  ${s.key.padEnd(28)} ${(s.winRate * 100).toFixed(1).padStart(5)}%  胜 ${s.wins} 平 ${s.draws} 负 ${s.losses}${s.errors ? ` 出错 ${s.errors}` : ''}`);
  const errs = results.filter(r => r.error);
  const ai = sumStats(results);
  console.log(`\n共 ${results.length} 场，用时 ${secs.toFixed(1)} 秒（${(results.length / secs).toFixed(1)} 场/秒）`);
  console.log(`出错场次 ${errs.length}；AI 超时 ${ai.timeouts}、异常 ${ai.errors}、非法输出 ${ai.invalid}`);
  for (const e of errs.slice(0, 5)) console.log(`  #${e.index} ${e.p1} vs ${e.p2}：${e.error}`);
  if (values.out) {
    mkdirSync(values.out, { recursive: true });
    writeFileSync(join(values.out, 'summary.json'), JSON.stringify({ plan, results, standings }, null, 2));
    console.log(`汇总已写入 ${join(values.out, 'summary.json')}`);
  }
  return errs.length || ai.timeouts || ai.errors || ai.invalid ? 1 : 0;
}

function verify(): number {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: { 'fighter-dir': { type: 'string', multiple: true } },
  });
  const [file] = positionals;
  if (!file) { console.error('用法: pnpm fight verify <记录文件> [--fighter-dir <目录>]...'); return 2; }
  const raw = JSON.parse(readFileSync(file, 'utf8')) as { record?: MatchRecord; job?: { balance?: string; p1: { dir: string; balance?: string }; p2: { dir: string; balance?: string } } } & Partial<MatchRecord>;
  const rec = (raw.record ?? raw) as MatchRecord;
  if (!rec.replay) { console.log('这场是弃权局，没有回放'); return 0; }
  const dirs = raw.job ? [raw.job.p1.dir, raw.job.p2.dir] : resolveFighterDirs(rec, values['fighter-dir'] ?? []);
  // 按记录里每一方的平衡版本加载：rules-0.7 下是否补飞行道具帧取决于它
  const packs = dirs.map((d, i) => loadPack(d, { legacy: true, balance: sideBalance(raw, rec, i as 0 | 1) }));
  packs.forEach((p, i) => {
    const want = (i === 0 ? rec.p1 : rec.p2).packHash;
    if (p.packHash !== want) throw new Error(`角色 ${p.id} 的内容哈希与记录不一致（记录 ${want.slice(0, 12)}…，当前 ${p.packHash.slice(0, 12)}…）`);
  });
  const re = playReplay(packs[0]!.fighter, packs[1]!.fighter, rec.replay);
  const bad = re.checkpoints.findIndex((c, i) => c !== rec.replay!.checkpoints[i]);
  if (bad >= 0 || re.checkpoints.length !== rec.replay.checkpoints.length) {
    console.log(`✗ 第 ${bad} 个检查点不一致`);
    return 1;
  }
  console.log(`✓ 回放一致（${re.checkpoints.length} 个检查点，${rec.replay.inputs.length} 帧）`);
  return 0;
}

const run: Record<string, () => number | Promise<number>> = { match, batch, verify };
if (!cmd || !run[cmd]) {
  console.error('用法: pnpm fight <match | batch | verify> …');
  process.exit(2);
}
process.exit(await run[cmd]!());
