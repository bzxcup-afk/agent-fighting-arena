import { availableParallelism } from 'node:os';
import { bodyProbe } from './body';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isGenericStyle, type GenericStyle } from '@arena/ai-runtime';
import { RULE_IDS, startXsOf, type RulesId } from '@arena/sim';
import { balanceById, type BalanceParams } from '@arena/spec';
import type { BatchEntrant } from '@arena/harness';
import { calibrate, protectedFightersValid } from './calibrate';
import { chooseDelay, delayStudy } from './delay';
import { pickOption } from './options';
import { probe } from './probe';
import { reactionStudy } from './reaction';
import { calibrationMarkdown, delayMarkdown, probeMarkdown, reactionMarkdown } from './report';

const SPARRING = ['fighters/spar-pressure', 'fighters/spar-zoner', 'fighters/spar-counter'];
const REAL = [...SPARRING, 'fighters/paper-crane', 'fighters/brass-ram'];
const STYLES = ['balanced', 'pressure', 'zoner', 'counter'];
const START_XS = [1500, 2500];
const [cmd, ...rest] = process.argv.slice(2);
const { values } = parseArgs({ args: rest, options: {
  count: { type: 'string' }, bal: { type: 'string' }, from: { type: 'string' }, version: { type: 'string' }, random: { type: 'string' }, seed: { type: 'string' },
  workers: { type: 'string' }, out: { type: 'string' }, delays: { type: 'string' }, repeats: { type: 'string' },
  rules: { type: 'string' }, style: { type: 'string' },
  'max-iter': { type: 'string' }, write: { type: 'string' }, matches: { type: 'string' }, mode: { type: 'string' }, criterion: { type: 'string' },
} });
const num = (v: string | undefined, d: number) => (v === undefined ? d : Number(v));
const workers = num(values.workers, 10);
const seed = num(values.seed, 1);
const sparring: BatchEntrant[] = SPARRING.map(d => ({ key: d.split('/').pop()!, dir: resolve(d) }));
const save = (dir: string, json: unknown, md: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'result.json'), JSON.stringify(json, null, 2));
  writeFileSync(join(dir, 'report.md'), md + '\n');
  console.log(md);
  console.log(`\n结果已写入 ${dir}`);
};
const runProbe = (bal: BalanceParams) => probe({
  bal, sparring, styles: STYLES, startXs: START_XS, screenRepeats: 2, confirmRepeats: 4, threshold: 0.8, confirmAbove: 0.7,
  randomCount: num(values.random, 24), seed, workers, outlierThreshold: 0.85, mode: pickOption(values.mode, ['single', 'per-pair'] as const, 'single', 'mode'),
});

async function main(): Promise<number> {
  if (cmd === 'body') {
    const bal = balanceById(values.bal ?? 'bal-2');
    const rules = values.rules === undefined ? undefined
      : (RULE_IDS as readonly string[]).includes(values.rules) ? (values.rules as RulesId)
        : (() => { throw new Error(`--rules 只能是 ${RULE_IDS.join('、')}，收到 ${values.rules}`); })();
    const style: GenericStyle | undefined = values.style === undefined ? undefined
      : isGenericStyle(values.style) ? values.style
        : (() => { throw new Error(`--style 只能是 ${STYLES.join('、')}，收到 ${values.style}`); })();
    const count = num(values.count, 40);
    const bodyWorkers = num(values.workers, Math.max(1, availableParallelism() - 1));
    const bodySeed = num(values.seed, 20261130);
    if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(bodyWorkers) || bodyWorkers < 0 || !Number.isSafeInteger(bodySeed)) {
      throw new Error('count 必须是正整数，workers 必须是非负整数，seed 必须是整数');
    }
    const startXs = rules === 'rules-0.8' || rules === 'rules-0.9' || rules === 'rules-0.9.1' ? startXsOf(rules) : START_XS;
    const rows = await bodyProbe({
      bal, count, seed: bodySeed, workers: bodyWorkers, startXs, repeats: 2,
      ...(rules ? { rules } : {}), ...(style ? { style } : {}),
      onProgress: (done, total) => { if (done % 200 === 0 || done === total) console.error(`体型对局 ${done}/${total}`); },
    });
    const passed = (row: typeof rows[number]) => row.eligible > 0 && row.games === row.planned && row.mean >= row.band[0] && row.mean <= row.band[1];
    const table = ['| 体型 | 类别 | 平均得分率 | 验收 | 有效基因 | 场数 | 达标 |', '|---|---|---:|---|---:|---:|---|', ...rows.map(row =>
      `| ${row.id} | ${row.kind === 'single' ? '单旋钮' : '角'} | ${(row.mean * 100).toFixed(2)}% | ${Math.round(row.band[0] * 100)}%–${Math.round(row.band[1] * 100)}% | ${row.eligible}/${count} | ${row.games}/${row.planned} | ${passed(row) ? '是' : '否'} |`)].join('\n');
    save(values.out ?? `runs/body-${bal.version}-${rules ?? 'default'}-${style ?? 'balanced'}`, { count, seed: bodySeed, rules: rules ?? 'default', style: style ?? 'balanced', coeffs: bal.cost.body, rows }, table);
    return rows.every(passed) ? 0 : 1;
  }
  if (cmd === 'probe') {
    const bal = balanceById(values.bal ?? 'bal-0');
    const r = await runProbe(bal);
    save(values.out ?? `runs/probe-${bal.version}`, r, probeMarkdown(r));
    return r.errors ? 1 : 0;
  }
  if (cmd === 'delay') {
    const rows = await delayStudy({ fighters: REAL.map(d => resolve(d)), delays: (values.delays ?? '8,10,12').split(',').map(Number), startXs: START_XS, repeats: num(values.repeats, 6), seed, workers });
    const chosen = chooseDelay(rows);
    save(values.out ?? 'runs/delay', { rows, chosen }, delayMarkdown(rows, chosen));
    return rows.some(r => r.errors) ? 1 : 0;
  }
  if (cmd === 'calibrate') {
    const base = balanceById(values.from ?? 'bal-0');
    const r = await calibrate({
      start: base, version: values.version ?? 'bal-1', maxIter: num(values['max-iter'], 3), criterion: pickOption(values.criterion, ['outlier', 'dominant'] as const, 'outlier', 'criterion'),
      probe: async b => { const p = await runProbe(b); console.log(`探测 ${b.version}：最高 ${(p.maxWinRate * 100).toFixed(1)}%，支配 ${p.dominant.length}，离群 ${p.outliers.length}（最高平均 ${(p.maxMean * 100).toFixed(1)}%）`); return p; },
      invalid: b => protectedFightersValid(b, REAL.map(d => resolve(d))),
    });
    save(values.out ?? 'runs/calibrate', r, calibrationMarkdown(r, base));
    if (values.write) { writeFileSync(values.write, JSON.stringify(r.params, null, 2) + '\n'); console.log(`参数已写入 ${values.write}`); }
    return r.passed ? 0 : 1;
  }
  if (cmd === 'reaction') {
    const rows = await reactionStudy({ delays: (values.delays ?? '6,8,10,12,14').split(',').map(Number), matches: num(values.matches, 40), seed });
    save(values.out ?? 'runs/reaction', rows, reactionMarkdown(rows));
    return rows.some(r => r.errors) ? 1 : 0;
  }
  console.error('用法: pnpm balance <probe | delay | calibrate | reaction | body> …');
  return 2;
}

process.exit(await main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); return 2; }));
